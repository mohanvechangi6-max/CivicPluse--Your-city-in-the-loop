import asyncHandler from '../utils/asyncHandler.js';
import ApiResponse from '../utils/ApiResponse.js';
import { HTTP_STATUS } from '../constants/index.js';
import paymentService from '../services/payment.service.js';

export const createPriorityOrder = asyncHandler(async (req, res) => {
  const { payment, keyId } = await paymentService.createPriorityOrder(req.params.id, req.user);
  return new ApiResponse(HTTP_STATUS.CREATED, {
    keyId,
    orderId: payment.razorpayOrderId,
    amount: payment.amount,
    currency: payment.currency,
    issueId: payment.issueId,
  }, 'Priority payment order created.').send(res);
});

export const verifyCheckout = asyncHandler(async (req, res) => {
  const payment = await paymentService.verifyCheckoutPayment(req.body, req.user);
  return new ApiResponse(HTTP_STATUS.OK, { paymentId: payment._id, status: payment.status }, 'Payment verified by the server.').send(res);
});

export const webhook = asyncHandler(async (req, res) => {
  const result = await paymentService.handleWebhook({
    rawBody: req.rawBody,
    signature: req.get('x-razorpay-signature'),
    eventId: req.get('x-razorpay-event-id'),
  });
  return res.status(HTTP_STATUS.OK).json({ success: true, ...result });
});

export const listPayments = asyncHandler(async (req, res) => {
  const result = await paymentService.listPayments(req.query);
  return new ApiResponse(HTTP_STATUS.OK, result.payments, 'Payments retrieved.', result.meta).send(res);
});

export const refund = asyncHandler(async (req, res) => {
  const payment = await paymentService.refundPayment(req.params.id, req.body, req.user);
  const result = payment.toObject();
  delete result.razorpaySignature;
  return new ApiResponse(HTTP_STATUS.OK, result, 'Refund request submitted.').send(res);
});

export default { createPriorityOrder, verifyCheckout, webhook, listPayments, refund };
