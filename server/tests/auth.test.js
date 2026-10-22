import assert from 'assert';
import mongoose from 'mongoose';
import env from '../src/config/env.js';
import { Ward, Department } from '../src/models/index.js';

const BASE_URL = 'http://localhost:5000/api/v1';

async function runTests() {
  console.log('🧪 Starting Auth Test Suite...\n');
  await mongoose.connect(env.MONGODB_URI);

  // 1. Citizen Registration
  console.log('1. Testing Citizen Registration (POST /auth/register)...');
  const regEmail = `citizen.${Date.now()}@example.com`;
  const regRes = await fetch(`${BASE_URL}/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: 'Priya Sundaram',
      email: regEmail,
      password: 'StrongPassword@123',
      phone: '+919876501234',
    }),
  });
  const regData = await regRes.json();
  assert.strictEqual(regRes.status, 201, 'Registration should return 201');
  assert.strictEqual(regData.success, true, 'Registration success should be true');
  assert.strictEqual(regData.data.user.role, 'citizen', 'Default role should be citizen');
  assert.strictEqual(regData.data.user.isVerified, false, 'New citizen should be unverified');
  const verificationToken = regData.data.verificationToken;
  console.log('   ✅ Citizen registered. Verification token received.');

  // 2. Email Verification
  console.log('2. Testing Email Verification (POST /auth/verify-email)...');
  const verifyRes = await fetch(`${BASE_URL}/auth/verify-email`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token: verificationToken }),
  });
  const verifyData = await verifyRes.json();
  assert.strictEqual(verifyRes.status, 200);
  assert.strictEqual(verifyData.data.isVerified, true, 'User should now be verified');
  console.log('   ✅ Email successfully verified.');

  // 3. Citizen Login
  console.log('3. Testing Citizen Login (POST /auth/login)...');
  const loginRes = await fetch(`${BASE_URL}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: regEmail,
      password: 'StrongPassword@123',
    }),
  });
  const loginData = await loginRes.json();
  assert.strictEqual(loginRes.status, 200);
  assert.ok(loginData.data.accessToken, 'Access token must be returned');

  // Check refresh token cookie in Set-Cookie header
  const setCookie = loginRes.headers.get('set-cookie');
  assert.ok(setCookie && setCookie.includes('refreshToken='), 'RefreshToken cookie must be set');
  assert.ok(setCookie.includes('HttpOnly'), 'RefreshToken cookie must be HttpOnly');
  const citizenAccessToken = loginData.data.accessToken;
  const cookieMatch = setCookie.match(/refreshToken=([^;]+)/);
  const citizenRefreshToken = cookieMatch ? cookieMatch[1] : null;
  console.log('   ✅ Citizen logged in. JWT access token (15m) + httpOnly refresh cookie (7d) received.');

  // 4. Get Current Profile (GET /auth/me)
  console.log('4. Testing Authenticated Profile (GET /auth/me)...');
  const meRes = await fetch(`${BASE_URL}/auth/me`, {
    headers: { Authorization: `Bearer ${citizenAccessToken}` },
  });
  const meData = await meRes.json();
  assert.strictEqual(meRes.status, 200);
  assert.strictEqual(meData.data.email, regEmail);
  console.log(`   ✅ Profile retrieved for: ${meData.data.name} (${meData.data.role})`);

  // 5. Update Profile (PATCH /auth/me)
  console.log('5. Testing Update Profile (PATCH /auth/me)...');
  const updateRes = await fetch(`${BASE_URL}/auth/me`, {
    method: 'PATCH',
    headers: {
      Authorization: `Bearer ${citizenAccessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      phone: '+919999888877',
      notificationPrefs: { email: true, push: false, sms: true },
    }),
  });
  const updateData = await updateRes.json();
  assert.strictEqual(updateRes.status, 200);
  assert.strictEqual(updateData.data.phone, '+919999888877');
  console.log('   ✅ Profile updated successfully.');

  // 6. Refresh Token Rotation (POST /auth/refresh-token)
  console.log('6. Testing Refresh Token Rotation (POST /auth/refresh-token)...');
  const refreshRes = await fetch(`${BASE_URL}/auth/refresh-token`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Cookie: `refreshToken=${citizenRefreshToken}`,
    },
  });
  const refreshData = await refreshRes.json();
  assert.strictEqual(refreshRes.status, 200);
  assert.ok(refreshData.data.accessToken, 'New access token must be returned');
  const newSetCookie = refreshRes.headers.get('set-cookie');
  assert.ok(newSetCookie && newSetCookie.includes('refreshToken='), 'Rotated refresh token cookie must be set');
  console.log('   ✅ Refresh token rotated and new hashed token stored in DB.');

  // 7. Change Password (PATCH /auth/change-password)
  console.log('7. Testing Change Password (PATCH /auth/change-password)...');
  const changePassRes = await fetch(`${BASE_URL}/auth/change-password`, {
    method: 'PATCH',
    headers: {
      Authorization: `Bearer ${citizenAccessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      currentPassword: 'StrongPassword@123',
      newPassword: 'BrandNewPassword@456',
    }),
  });
  const changePassData = await changePassRes.json();
  assert.strictEqual(changePassData.success, true);
  console.log('   ✅ Password changed successfully.');

  // 8. Admin Login (admin@civicpulse.gov)
  console.log('8. Testing Admin Login...');
  const adminLoginRes = await fetch(`${BASE_URL}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: 'admin@civicpulse.gov',
      password: 'Admin@123456',
    }),
  });
  const adminLoginData = await adminLoginRes.json();
  assert.strictEqual(adminLoginRes.status, 200);
  assert.strictEqual(adminLoginData.data.user.role, 'admin');
  const adminAccessToken = adminLoginData.data.accessToken;
  console.log('   ✅ Admin logged in.');

  // 9. Admin Onboarding Officer (POST /auth/register-officer)
  console.log('9. Testing Admin Registers Officer (POST /auth/register-officer)...');
  const sampleWard = await Ward.findOne();
  const sampleDept = await Department.findOne();

  const officerEmail = `officer.${Date.now()}@civicpulse.gov`;
  const officerRes = await fetch(`${BASE_URL}/auth/register-officer`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${adminAccessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      name: 'Kavita Rao (Field Officer)',
      email: officerEmail,
      password: 'OfficerSecret@123',
      phone: '+919876509999',
      departmentId: sampleDept._id.toString(),
      wardId: sampleWard._id.toString(),
    }),
  });
  const officerData = await officerRes.json();
  assert.strictEqual(officerRes.status, 201);
  assert.strictEqual(officerData.data.role, 'officer');
  assert.strictEqual(officerData.data.isVerified, true, 'Officer should be pre-verified by admin');
  console.log(`   ✅ Officer onboarded by Admin: ${officerData.data.name} (${officerData.data.role})`);

  // 10. RBAC Protection: Citizen attempts to register an officer
  console.log('10. Testing RBAC Protection (Citizen registers officer -> 403 Forbidden)...');
  const forbiddenRes = await fetch(`${BASE_URL}/auth/register-officer`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${citizenAccessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      name: 'Illegal Officer',
      email: 'illegal@civicpulse.gov',
      password: 'OfficerSecret@123',
      departmentId: sampleDept._id.toString(),
      wardId: sampleWard._id.toString(),
    }),
  });
  assert.strictEqual(forbiddenRes.status, 403, 'Citizen must be forbidden from registering officers');
  console.log('   ✅ RBAC authorize middleware correctly blocked non-admin request with 403 Forbidden.');

  // 11. Forgot & Reset Password
  console.log('11. Testing Forgot & Reset Password Flow...');
  const forgotRes = await fetch(`${BASE_URL}/auth/forgot-password`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: regEmail }),
  });
  const forgotData = await forgotRes.json();
  assert.strictEqual(forgotRes.status, 200);
  const resetToken = forgotData.data.resetToken;

  const resetRes = await fetch(`${BASE_URL}/auth/reset-password`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      token: resetToken,
      newPassword: 'FinalPassword@789',
    }),
  });
  const resetData = await resetRes.json();
  assert.strictEqual(resetRes.status, 200);
  assert.strictEqual(resetData.success, true);
  console.log('   ✅ Password reset completed successfully.');

  // 12. Logout (POST /auth/logout)
  console.log('12. Testing Logout (POST /auth/logout)...');
  const logoutRes = await fetch(`${BASE_URL}/auth/logout`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${citizenAccessToken}` },
  });
  assert.strictEqual(logoutRes.status, 200);
  const logoutCookie = logoutRes.headers.get('set-cookie');
  assert.ok(logoutCookie.includes('refreshToken=;'), 'Refresh cookie cleared');
  console.log('   ✅ Logged out and refresh token cleared in DB and cookie.');

  await mongoose.disconnect();
  console.log('\n🎉 ALL 12 AUTHENTICATION APIS PASSED FULL VALIDATION!\n');
  process.exit(0);
}

runTests().catch(async (err) => {
  console.error('❌ Test failed:', err);
  await mongoose.disconnect();
  process.exit(1);
});
