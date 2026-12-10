import crypto from 'node:crypto';
import mongoose from 'mongoose';
import request from 'supertest';
import { jest, beforeAll, afterAll, beforeEach, afterEach, describe, expect, test } from '@jest/globals';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Category, Department, Issue, Payment, User, Ward } from '../src/models/index.js';

let mongo;
let app;
let env;
let department;
let ward;

const clearCollections = async () => {
  await Promise.all(Object.values(mongoose.connection.collections).map((collection) => collection.deleteMany({})));
};

const createCitizen = async (overrides = {}) => User.create({
  name: 'Test Citizen',
  email: `citizen-${crypto.randomUUID()}@example.test`,
  passwordHash: 'TestingPass@123',
  role: 'citizen',
  isVerified: true,
  isActive: true,
  wardId: ward?._id,
  ...overrides,
});

const authHeader = (token) => ({ Authorization: `Bearer ${token}` });

const createIssueFor = async (user, token, category) => {
  const response = await request(app)
    .post('/api/v1/issues')
    .set(authHeader(token))
    .send({
      title: 'Broken street light near park',
      description: 'The street light has been broken and the area is dark at night.',
      categoryId: category._id.toString(),
      latitude: 12.978,
      longitude: 77.64,
      address: { city: 'Test City' },
    });
  expect(response.status).toBe(201);
  expect(response.body.data.issue.reporterId._id).toBe(user._id.toString());
  return response.body.data.issue;
};

beforeAll(async () => {
  mongo = await MongoMemoryServer.create();
  process.env.MONGODB_URI = mongo.getUri('civicpulse_jest');
  const { connectDB } = await import('../src/config/db.js');
  await connectDB();
  const models = await import('../src/models/index.js');
  await Promise.all(Object.values(models).map((model) => model.init()));
  env = (await import('../src/config/env.js')).default;
  env.RAZORPAY_KEY_ID = 'rzp_test_key';
  env.RAZORPAY_KEY_SECRET = 'jest-razorpay-secret';
  env.RAZORPAY_WEBHOOK_SECRET = 'jest-webhook-secret';
  await jest.unstable_mockModule('../src/services/email.service.js', () => ({
    sendEmail: jest.fn().mockResolvedValue({ messageId: 'test-email' }),
    default: {
      sendVerificationEmail: jest.fn().mockResolvedValue({ messageId: 'test-email' }),
      sendPasswordResetEmail: jest.fn().mockResolvedValue({ messageId: 'test-email' }),
    },
  }));
  app = (await import('../src/app.js')).default;
});

afterAll(async () => {
  if (mongoose.connection.readyState) await mongoose.disconnect();
  if (mongo) await mongo.stop();
});

beforeEach(async () => {
  await clearCollections();
  department = await Department.create({ name: 'Public Works', code: 'PWD' });
  ward = await Ward.create({
    name: 'Central Ward',
    wardNumber: 1,
    zone: 'Central',
    boundary: {
      type: 'Polygon',
      coordinates: [[[77.5, 12.9], [77.7, 12.9], [77.7, 13.1], [77.5, 13.1], [77.5, 12.9]]],
    },
  });
});

afterEach(() => jest.restoreAllMocks());

describe('authentication endpoints', () => {
  test('registers, verifies, logs in, and returns the authenticated profile', async () => {
    const email = `new-${crypto.randomUUID()}@example.test`;
    const registration = await request(app).post('/api/v1/auth/register').send({
      name: 'New Citizen',
      email,
      password: 'SecurePassword@123',
      phone: '+919876543210',
    });
    expect(registration.status).toBe(201);
    expect(registration.body.data.verificationToken).toBeTruthy();

    const verified = await request(app).post('/api/v1/auth/verify-email').send({ token: registration.body.data.verificationToken });
    expect(verified.status).toBe(200);
    expect(verified.body.data.isVerified).toBe(true);

    const login = await request(app).post('/api/v1/auth/login').send({ email, password: 'SecurePassword@123' });
    expect(login.status).toBe(200);
    expect(login.body.data.accessToken).toBeTruthy();
    expect(login.headers['set-cookie'].join(';')).toContain('HttpOnly');

    const profile = await request(app).get('/api/v1/auth/me').set(authHeader(login.body.data.accessToken));
    expect(profile.status).toBe(200);
    expect(profile.body.data.email).toBe(email);
  });

  test('rejects profile access without a bearer token', async () => {
    const response = await request(app).get('/api/v1/auth/me');
    expect(response.status).toBe(401);
  });
});

describe('issue and SLA flow', () => {
  test('exposes privacy-safe recent status activity on the public analytics endpoint', async () => {
    const user = await createCitizen();
    const category = await Category.create({ name: 'Streetlight', code: 'LIGHT', departmentId: department._id, slaHours: 24 });
    const { generateAccessToken } = await import('../src/utils/token.util.js');
    const issue = await createIssueFor(user, generateAccessToken(user), category);

    const response = await request(app).get('/api/v1/analytics/activity');
    expect(response.status).toBe(200);
    expect(response.body.data[0]).toMatchObject({
      issueRef: issue._id.slice(-6).toUpperCase(),
      category: 'Streetlight',
      wardName: 'Central Ward',
      toStatus: 'Reported',
    });
    expect(response.body.data[0]).not.toHaveProperty('title');
    expect(response.body.data[0]).not.toHaveProperty('remarks');
    expect(response.body.data[0]).not.toHaveProperty('reporter');
  });

  test('refreshes cached public leaderboard metrics when a new issue is reported', async () => {
    const initial = await request(app).get('/api/v1/analytics/leaderboard');
    expect(initial.status).toBe(200);
    expect(initial.body.data).toHaveLength(0);

    const user = await createCitizen();
    const category = await Category.create({ name: 'Streetlight', code: 'LIGHT', departmentId: department._id, slaHours: 24 });
    const { generateAccessToken } = await import('../src/utils/token.util.js');
    await createIssueFor(user, generateAccessToken(user), category);

    const refreshed = await request(app).get('/api/v1/analytics/leaderboard');
    expect(refreshed.status).toBe(200);
    expect(refreshed.body.data).toHaveLength(1);
    expect(refreshed.body.data[0].issueCount).toBe(1);
  });

  test('creates an issue, returns its SLA, and denies another citizen access', async () => {
    const user = await createCitizen();
    const category = await Category.create({ name: 'Streetlight', code: 'LIGHT', departmentId: department._id, slaHours: 24 });
    const { generateAccessToken } = await import('../src/utils/token.util.js');
    const token = generateAccessToken(user);
    const issue = await createIssueFor(user, token, category);

    expect(issue.slaDueAt).toBeTruthy();
    const sla = await request(app).get(`/api/v1/issues/${issue._id}/sla`).set(authHeader(token));
    expect(sla.status).toBe(200);
    expect(sla.body.data.isBreached).toBe(false);
    expect(sla.body.data.slaDueAt).toBeTruthy();

    await Issue.updateOne({ _id: issue._id }, { $set: { slaDueAt: new Date(Date.now() - 60_000) } });
    const breached = await request(app).get(`/api/v1/issues/${issue._id}/sla`).set(authHeader(token));
    expect(breached.status).toBe(200);
    expect(breached.body.data.isBreached).toBe(true);

    const stranger = await createCitizen();
    const strangerToken = generateAccessToken(stranger);
    const denied = await request(app).get(`/api/v1/issues/${issue._id}/sla`).set(authHeader(strangerToken));
    expect(denied.status).toBe(403);
  });

  test('requires authentication before creating an issue', async () => {
    const response = await request(app).post('/api/v1/issues').send({ title: 'No auth' });
    expect(response.status).toBe(401);
  });
});

describe('payment verification and webhook', () => {
  test('creates a provider order for the reporter’s issue', async () => {
    const user = await createCitizen();
    const category = await Category.create({ name: 'Road repair', code: 'ROAD', departmentId: department._id, slaHours: 24 });
    const { generateAccessToken } = await import('../src/utils/token.util.js');
    const token = generateAccessToken(user);
    const issue = await createIssueFor(user, token, category);
    const provider = jest.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ({ id: 'order_test_123', amount: 10000, currency: 'INR' }),
    });

    const response = await request(app).post(`/api/v1/issues/${issue._id}/priority-payment`).set(authHeader(token));
    expect(response.status).toBe(201);
    expect(response.body.data.orderId).toBe('order_test_123');
    expect(await Payment.findOne({ razorpayOrderId: 'order_test_123' })).toBeTruthy();
    provider.mockRestore();
  });

  test('accepts a valid checkout signature only after provider confirms capture', async () => {
    const user = await createCitizen();
    const category = await Category.create({ name: 'Pavement', code: 'PAVE', departmentId: department._id, slaHours: 24 });
    const { generateAccessToken } = await import('../src/utils/token.util.js');
    const token = generateAccessToken(user);
    const issueResponse = await createIssueFor(user, token, category);
    const issue = await Issue.findById(issueResponse._id);
    const orderId = 'order_capture_test';
    const paymentId = 'pay_capture_test';
    await Payment.create({ userId: user._id, issueId: issue._id, razorpayOrderId: orderId, amount: 10000, originalSlaDueAt: issue.slaDueAt });
    const signature = crypto.createHmac('sha256', env.RAZORPAY_KEY_SECRET).update(`${orderId}|${paymentId}`).digest('hex');
    const provider = jest.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ({ id: paymentId, order_id: orderId, status: 'captured', amount: 10000, currency: 'INR' }),
    });

    const response = await request(app).post('/api/v1/payments/verify').set(authHeader(token)).send({ orderId, paymentId, signature });
    expect(response.status).toBe(200);
    expect((await Payment.findOne({ razorpayOrderId: orderId })).status).toBe('captured');
    expect((await Issue.findById(issue._id)).isPaidPriority).toBe(true);
    expect(provider).toHaveBeenCalledTimes(1);
    provider.mockRestore();
  });

  test('rejects an invalid checkout signature without calling Razorpay', async () => {
    const user = await createCitizen();
    const { generateAccessToken } = await import('../src/utils/token.util.js');
    const provider = jest.spyOn(globalThis, 'fetch');
    const response = await request(app).post('/api/v1/payments/verify')
      .set(authHeader(generateAccessToken(user)))
      .send({ orderId: 'order_missing', paymentId: 'pay_missing', signature: 'a'.repeat(64) });
    expect(response.status).toBe(400);
    expect(provider).not.toHaveBeenCalled();
    provider.mockRestore();
  });

  test('validates the webhook raw-body HMAC and makes duplicate delivery idempotent', async () => {
    const user = await createCitizen();
    const category = await Category.create({ name: 'Drainage', code: 'DRAIN', departmentId: department._id, slaHours: 24 });
    const { generateAccessToken } = await import('../src/utils/token.util.js');
    const token = generateAccessToken(user);
    const issueResponse = await createIssueFor(user, token, category);
    const issue = await Issue.findById(issueResponse._id);
    const orderId = 'order_webhook_test';
    await Payment.create({ userId: user._id, issueId: issue._id, razorpayOrderId: orderId, amount: 10000, originalSlaDueAt: issue.slaDueAt });
    const raw = Buffer.from(JSON.stringify({
      event: 'payment.captured',
      payload: { payment: { entity: { id: 'pay_webhook_test', order_id: orderId, status: 'captured', amount: 10000, currency: 'INR' } } },
    }));
    const signature = crypto.createHmac('sha256', env.RAZORPAY_WEBHOOK_SECRET).update(raw).digest('hex');
    const delivery = () => request(app).post('/api/v1/payments/webhook')
      .set('Content-Type', 'application/json')
      .set('x-razorpay-signature', signature)
      .set('x-razorpay-event-id', 'evt_test_once')
      .send(raw.toString('utf8'));

    const first = await delivery();
    expect(first.status).toBe(200);
    const duplicate = await delivery();
    expect(duplicate.status).toBe(200);
    expect(duplicate.body.duplicate).toBe(true);
    expect((await Payment.findOne({ razorpayOrderId: orderId })).status).toBe('captured');
  });
});

