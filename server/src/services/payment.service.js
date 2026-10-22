import crypto from 'node:crypto';
import mongoose from 'mongoose';
import { Payment } from '../models/Payment.js';
import { PaymentWebhookEvent } from '../models/PaymentWebhookEvent.js';
import { Issue } from '../models/Issue.js';
import { AuditLog } from '../models/AuditLog.js';
import { ISSUE_STATUS, PAYMENT_STATUS, ROLES, HTTP_STATUS } from '../constants/index.js';
import { ApiError } from '../utils/ApiError.js';
import env from '../config/env.js';

const configured = () => {
  if (!env.RAZORPAY_KEY_ID || !env.RAZORPAY_KEY_SECRET) {
    throw new ApiError(HTTP_STATUS.SERVICE_UNAVAILABLE, 'Payment processing is not configured.');
  }
};

const digest = (secret, value) => crypto.createHmac('sha256', secret).update(value).digest('hex');
const safeEqualHex = (a, b) => {
  if (typeof a !== 'string' || typeof b !== 'string' || !/^[\da-f]+$/i.test(a) || !/^[\da-f]+$/i.test(b)) return false;
  const left = Buffer.from(a, 'hex');
  const right = Buffer.from(b, 'hex');
  return left.length === right.length && left.length > 0 && crypto.timingSafeEqual(left, right);
};

const razorpayRequest = async (path, { method = 'GET', body } = {}) => {
  configured();
  const authorization = Buffer.from(`${env.RAZORPAY_KEY_ID}:${env.RAZORPAY_KEY_SECRET}`).toString('base64');
  const response = await fetch(`https://api.razorpay.com/v1${path}`, {
    method,
    headers: { Authorization: `Basic ${authorization}`, 'Content-Type': 'application/json' },
    ...(body ? { body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(15000),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new ApiError(HTTP_STATUS.BAD_GATEWAY, result.error?.description || 'Payment provider request failed.');
  }
  return result;
};

const assertActiveIssue = (issue, { rejectPaid = true } = {}) => {
  if (!issue) throw new ApiError(HTTP_STATUS.NOT_FOUND, 'Issue not found.');
  if ([ISSUE_STATUS.RESOLVED, ISSUE_STATUS.REJECTED, ISSUE_STATUS.MERGED].includes(issue.status)) {
    throw new ApiError(HTTP_STATUS.BAD_REQUEST, 'A closed issue cannot receive priority payment.');
  }
  if (rejectPaid && issue.isPaidPriority) throw new ApiError(HTTP_STATUS.CONFLICT, 'This issue already has paid priority.');
};

export const createPriorityOrder = async (issueId, user) => {
  configured();
  if (!mongoose.Types.ObjectId.isValid(issueId)) throw new ApiError(HTTP_STATUS.BAD_REQUEST, 'Invalid issue ID.');
  const issue = await Issue.findById(issueId);
  assertActiveIssue(issue);
  if (user.role !== ROLES.ADMIN && issue.reporterId.toString() !== user._id.toString()) {
    throw new ApiError(HTTP_STATUS.FORBIDDEN, 'You can only pay to prioritize your own issue.');
  }

  const existing = await Payment.findOne({ issueId, userId: user._id, status: PAYMENT_STATUS.CREATED });
  if (existing) return { payment: existing, keyId: env.RAZORPAY_KEY_ID };

  const amount = env.PRIORITY_FEE_AMOUNT;
  const receipt = `p-${issue._id}-${Math.floor(Date.now() / 1000)}`;
  const order = await razorpayRequest('/orders', { method: 'POST', body: { amount, currency: 'INR', receipt, notes: { issueId: issue._id.toString(), userId: user._id.toString(), purpose: 'priority_fee' } } });
  const payment = await Payment.create({
    userId: user._id,
    issueId: issue._id,
    razorpayOrderId: order.id,
    amount,
    currency: order.currency || 'INR',
    receipt,
    originalSlaDueAt: issue.slaDueAt,
  });
  return { payment, keyId: env.RAZORPAY_KEY_ID };
};

const activatePriority = async (payment) => {
  const issue = await Issue.findById(payment.issueId);
  assertActiveIssue(issue, { rejectPaid: false });
  if (issue.isPaidPriority) return issue;
  const now = new Date();
  const originalDueAt = payment.originalSlaDueAt || issue.slaDueAt;
  const newDueAt = originalDueAt && originalDueAt > now
    ? new Date(now.getTime() + (originalDueAt.getTime() - now.getTime()) * (1 - env.PRIORITY_SLA_REDUCTION_PERCENT / 100))
    : originalDueAt;
  issue.isPaidPriority = true;
  if (newDueAt) issue.slaDueAt = newDueAt;
  await issue.save();
  return issue;
};

const verifyCapturedPayment = (providerPayment, payment) => {
  if (providerPayment.status !== 'captured' || providerPayment.order_id !== payment.razorpayOrderId || providerPayment.amount !== payment.amount || providerPayment.currency !== payment.currency) {
    throw new ApiError(HTTP_STATUS.BAD_REQUEST, 'Provider payment is not captured or does not match the order.');
  }
};

const recordCapturedPayment = async (payment, providerPayment, signature = null) => {
  verifyCapturedPayment(providerPayment, payment);
  if (payment.status === PAYMENT_STATUS.REFUNDED) throw new ApiError(HTTP_STATUS.CONFLICT, 'This order has already been refunded.');
  await activatePriority(payment);
  payment.status = PAYMENT_STATUS.CAPTURED;
  payment.razorpayPaymentId = providerPayment.id;
  if (signature) payment.razorpaySignature = signature;
  await payment.save();
  return payment;
};

export const verifyCheckoutPayment = async ({ orderId, paymentId, signature }, user) => {
  configured();
  if (!safeEqualHex(digest(env.RAZORPAY_KEY_SECRET, `${orderId}|${paymentId}`), signature)) {
    throw new ApiError(HTTP_STATUS.BAD_REQUEST, 'Payment signature is invalid.');
  }
  const payment = await Payment.findOne({ razorpayOrderId: orderId });
  if (!payment) throw new ApiError(HTTP_STATUS.NOT_FOUND, 'Payment order not found.');
  if (user.role !== ROLES.ADMIN && !payment.userId.equals(user._id)) throw new ApiError(HTTP_STATUS.FORBIDDEN, 'This payment order belongs to another user.');
  if (payment.razorpayPaymentId && payment.razorpayPaymentId !== paymentId) throw new ApiError(HTTP_STATUS.CONFLICT, 'Payment ID does not match this order.');
  const providerPayment = await razorpayRequest(`/payments/${encodeURIComponent(paymentId)}`);
  return recordCapturedPayment(payment, providerPayment, signature);
};

const markRefundProcessed = async (payment, refundEntity, initiatedBy = null) => {
  if (payment.refunds.some((refund) => refund.razorpayRefundId === refundEntity.id && refund.status === 'processed')) return payment;
  let refund = payment.refunds.find((item) => item.razorpayRefundId === refundEntity.id);
  if (!refund) {
    refund = { razorpayRefundId: refundEntity.id, amount: refundEntity.amount, status: 'pending', initiatedBy, reason: '' };
    payment.refunds.push(refund);
    refund = payment.refunds[payment.refunds.length - 1];
  }
  if (refund.status !== 'processed') {
    refund.status = 'processed';
    refund.processedAt = new Date();
    payment.refundedAmount += refundEntity.amount;
  }
  if (payment.refundedAmount >= payment.amount) payment.status = PAYMENT_STATUS.REFUNDED;
  await payment.save();
  if (payment.status === PAYMENT_STATUS.REFUNDED) {
    const issue = await Issue.findById(payment.issueId);
    if (issue) {
      issue.isPaidPriority = false;
      if (payment.originalSlaDueAt) issue.slaDueAt = payment.originalSlaDueAt;
      await issue.save();
    }
  }
  return payment;
};

export const refundPayment = async (paymentId, { amount, reason = '' } = {}, admin) => {
  configured();
  if (!mongoose.Types.ObjectId.isValid(paymentId)) throw new ApiError(HTTP_STATUS.BAD_REQUEST, 'Invalid payment ID.');
  const payment = await Payment.findById(paymentId);
  if (!payment) throw new ApiError(HTTP_STATUS.NOT_FOUND, 'Payment not found.');
  if (payment.status !== PAYMENT_STATUS.CAPTURED) throw new ApiError(HTTP_STATUS.BAD_REQUEST, 'Only captured payments can be refunded.');
  const reservedAmount = payment.refunds.filter((refund) => refund.status !== 'failed').reduce((sum, refund) => sum + refund.amount, 0);
  const refundAmount = amount || payment.amount - reservedAmount;
  if (!Number.isInteger(refundAmount) || refundAmount < 1 || refundAmount > payment.amount - reservedAmount) throw new ApiError(HTTP_STATUS.BAD_REQUEST, 'Refund amount exceeds the refundable balance.');
  const refundEntity = await razorpayRequest(`/payments/${encodeURIComponent(payment.razorpayPaymentId)}/refund`, { method: 'POST', body: { amount: refundAmount, notes: { reason: reason.slice(0, 256), adminId: admin._id.toString() } } });
  payment.refunds.push({ razorpayRefundId: refundEntity.id, amount: refundEntity.amount, status: refundEntity.status === 'processed' ? 'processed' : 'pending', initiatedBy: admin._id, reason });
  if (refundEntity.status === 'processed') payment.refundedAmount += refundEntity.amount;
  if (payment.refundedAmount >= payment.amount) payment.status = PAYMENT_STATUS.REFUNDED;
  await payment.save();
  if (payment.status === PAYMENT_STATUS.REFUNDED) {
    const issue = await Issue.findById(payment.issueId);
    if (issue) {
      issue.isPaidPriority = false;
      if (payment.originalSlaDueAt) issue.slaDueAt = payment.originalSlaDueAt;
      await issue.save();
    }
  }
  await AuditLog.create({ userId: admin._id, action: 'ADMIN_PAYMENT_REFUND', resource: 'Payment', resourceId: payment._id, changes: { before: { status: PAYMENT_STATUS.CAPTURED }, after: { status: payment.status, refundId: refundEntity.id, amount: refundEntity.amount, reason } } });
  return payment;
};

const processWebhookEvent = async (event, payload) => {
  if (event === 'payment.captured') {
    const providerPayment = payload.payment?.entity;
    if (!providerPayment?.order_id) throw new ApiError(HTTP_STATUS.BAD_REQUEST, 'Captured payment event has no order ID.');
    const payment = await Payment.findOne({ razorpayOrderId: providerPayment.order_id });
    if (!payment) throw new ApiError(HTTP_STATUS.NOT_FOUND, 'Payment order not found.');
    await recordCapturedPayment(payment, providerPayment);
  } else if (event === 'payment.failed') {
    const providerPayment = payload.payment?.entity;
    if (providerPayment?.order_id) await Payment.updateOne({ razorpayOrderId: providerPayment.order_id, status: PAYMENT_STATUS.CREATED }, { $set: { status: PAYMENT_STATUS.FAILED, razorpayPaymentId: providerPayment.id } });
  } else if (event === 'refund.processed') {
    const refundEntity = payload.refund?.entity;
    if (!refundEntity?.payment_id) throw new ApiError(HTTP_STATUS.BAD_REQUEST, 'Refund event has no payment ID.');
    const payment = await Payment.findOne({ razorpayPaymentId: refundEntity.payment_id });
    if (!payment) throw new ApiError(HTTP_STATUS.NOT_FOUND, 'Refund payment not found.');
    await markRefundProcessed(payment, refundEntity);
  } else if (event === 'refund.failed') {
    const refundEntity = payload.refund?.entity;
    if (refundEntity?.id) {
      await Payment.updateOne({ 'refunds.razorpayRefundId': refundEntity.id }, { $set: { 'refunds.$.status': 'failed' } });
    }
  }
};

export const handleWebhook = async ({ rawBody, signature, eventId }) => {
  if (!env.RAZORPAY_WEBHOOK_SECRET) throw new ApiError(HTTP_STATUS.SERVICE_UNAVAILABLE, 'Payment webhook is not configured.');
  if (!Buffer.isBuffer(rawBody) || !eventId || !safeEqualHex(digest(env.RAZORPAY_WEBHOOK_SECRET, rawBody), signature)) {
    throw new ApiError(HTTP_STATUS.BAD_REQUEST, 'Webhook signature or event ID is invalid.');
  }
  let body;
  try { body = JSON.parse(rawBody.toString('utf8')); }
  catch { throw new ApiError(HTTP_STATUS.BAD_REQUEST, 'Webhook body is invalid JSON.'); }

  let record;
  try {
    record = await PaymentWebhookEvent.create({ eventId, event: body.event || 'unknown', status: 'processing', payloadHash: crypto.createHash('sha256').update(rawBody).digest('hex') });
  } catch (error) {
    if (error.code !== 11000) throw error;
    record = await PaymentWebhookEvent.findOne({ eventId });
    if (record?.status === 'processed') return { duplicate: true };
    if (record?.status === 'processing' && Date.now() - record.updatedAt.getTime() < 120000) return { duplicate: true, processing: true };
    record = await PaymentWebhookEvent.findOneAndUpdate({
      eventId,
      $or: [
        { status: 'failed' },
        { status: 'processing', updatedAt: { $lt: new Date(Date.now() - 120000) } },
      ],
    }, { $set: { status: 'processing', event: body.event || 'unknown', payloadHash: crypto.createHash('sha256').update(rawBody).digest('hex') } }, { new: true });
    if (!record) return { duplicate: true, processing: true };
  }

  try {
    await processWebhookEvent(body.event, body.payload || {});
    record.status = 'processed';
    record.processedAt = new Date();
    await record.save();
    return { received: true, event: record.event };
  } catch (error) {
    record.status = 'failed';
    await record.save();
    throw error;
  }
};

export const listPayments = async ({ page = 1, limit = 50 } = {}) => {
  const pageNum = Math.max(1, Number.parseInt(page, 10) || 1);
  const limitNum = Math.min(100, Math.max(1, Number.parseInt(limit, 10) || 50));
  const [payments, total] = await Promise.all([
    Payment.find({}).select('-razorpaySignature').sort({ createdAt: -1 }).skip((pageNum - 1) * limitNum).limit(limitNum).populate('issueId', 'title status').populate('userId', 'name email').populate('refunds.initiatedBy', 'name email'),
    Payment.countDocuments({}),
  ]);
  return { payments, meta: { total, page: pageNum, limit: limitNum, totalPages: Math.ceil(total / limitNum) } };
};

export default { createPriorityOrder, verifyCheckoutPayment, handleWebhook, refundPayment, listPayments };
