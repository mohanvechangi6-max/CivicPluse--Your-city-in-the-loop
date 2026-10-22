import assert from 'assert';
import mongoose from 'mongoose';
import env from '../src/config/env.js';
import { Category, Ward, StatusHistory } from '../src/models/index.js';

const BASE_URL = 'http://localhost:5000/api/v1';

async function runIssueTests() {
  console.log('🧪 Starting Issue CRUD & $geoNear Test Suite...\n');
  await mongoose.connect(env.MONGODB_URI);

  // 1. Authenticate Citizen
  console.log('1. Authenticating test citizen...');
  const loginRes = await fetch(`${BASE_URL}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: 'citizen@civicpulse.gov',
      password: 'Citizen@123456',
    }),
  });
  const loginData = await loginRes.json();
  assert.strictEqual(loginRes.status, 200);
  const citizenToken = loginData.data.accessToken;
  const citizenId = loginData.data.user._id;
  console.log('   ✅ Citizen authenticated.');

  // Fetch sample category and ward
  const potholeCategory = await Category.findOne({ code: 'POTHOLE' });
  const indiranagarWard = await Ward.findOne({ wardNumber: 101 });
  assert.ok(potholeCategory, 'Category POTHOLE must exist in DB');
  assert.ok(indiranagarWard, 'Ward 101 must exist in DB');

  // Coordinates inside Ward 101 (Indiranagar: lng 77.640, lat 12.978)
  const indiranagarCoords = { lng: 77.64, lat: 12.978 };

  // 2. Create Issue with Multer & Coordinates
  console.log('2. Testing Create Issue (POST /api/v1/issues)...');
  const boundary = '----WebKitFormBoundaryTest123456';
  const formDataBody = [
    `--${boundary}`,
    'Content-Disposition: form-data; name="title"',
    '',
    'Massive Crater Pothole on 100ft Road',
    `--${boundary}`,
    'Content-Disposition: form-data; name="description"',
    '',
    'Large and deep crater pothole causing serious vehicular damage near junction.',
    `--${boundary}`,
    'Content-Disposition: form-data; name="categoryId"',
    '',
    potholeCategory._id.toString(),
    `--${boundary}`,
    'Content-Disposition: form-data; name="longitude"',
    '',
    indiranagarCoords.lng.toString(),
    `--${boundary}`,
    'Content-Disposition: form-data; name="latitude"',
    '',
    indiranagarCoords.lat.toString(),
    `--${boundary}`,
    'Content-Disposition: form-data; name="address"',
    '',
    JSON.stringify({ street: '100 Feet Rd', landmark: 'Near Metro Pillar 42', city: 'Bengaluru' }),
    `--${boundary}--`,
    '',
  ].join('\r\n');

  const createRes = await fetch(`${BASE_URL}/issues`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${citizenToken}`,
      'Content-Type': `multipart/form-data; boundary=${boundary}`,
    },
    body: formDataBody,
  });
  const createData = await createRes.json();
  assert.strictEqual(createRes.status, 201, `Create issue failed: ${JSON.stringify(createData)}`);
  assert.strictEqual(createData.success, true);
  const createdIssue = createData.data.issue;
  assert.ok(createdIssue._id);
  assert.strictEqual(createdIssue.reporterId._id.toString(), citizenId.toString());

  // Verify auto-detected Ward from polygon containment
  assert.strictEqual(
    createdIssue.wardId._id.toString(),
    indiranagarWard._id.toString(),
    'Ward must be auto-detected via $geoIntersects polygon containment'
  );

  // Verify auto-derived Department and SLA due date
  assert.strictEqual(
    createdIssue.departmentId._id.toString(),
    potholeCategory.departmentId.toString(),
    'Department must match Category departmentId'
  );
  assert.ok(createdIssue.slaDueAt, 'SLA due date must be calculated');

  // Verify StatusHistory was created
  const history = await StatusHistory.findOne({ issueId: createdIssue._id });
  assert.ok(history, 'StatusHistory record must be created on issue creation');
  assert.strictEqual(history.remarks, 'Civic issue initially reported by citizen');
  console.log('   ✅ Issue created with auto-ward polygon detection, SLA calculation & StatusHistory entry.');

  // 3. Testing Duplicate Check Hook (Step 7 hook)
  console.log('3. Testing Duplicate Detection Hook (Reporting near existing issue)...');
  const duplicateFormData = [
    `--${boundary}`,
    'Content-Disposition: form-data; name="title"',
    '',
    'Another report of the same pothole crater',
    `--${boundary}`,
    'Content-Disposition: form-data; name="description"',
    '',
    'Duplicate reporting of the big hole in the road.',
    `--${boundary}`,
    'Content-Disposition: form-data; name="categoryId"',
    '',
    potholeCategory._id.toString(),
    `--${boundary}`,
    'Content-Disposition: form-data; name="longitude"',
    '',
    (indiranagarCoords.lng + 0.0001).toString(), // ~11 meters away
    `--${boundary}`,
    'Content-Disposition: form-data; name="latitude"',
    '',
    (indiranagarCoords.lat + 0.0001).toString(),
    `--${boundary}--`,
    '',
  ].join('\r\n');

  const dupRes = await fetch(`${BASE_URL}/issues`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${citizenToken}`,
      'Content-Type': `multipart/form-data; boundary=${boundary}`,
    },
    body: duplicateFormData,
  });
  const dupData = await dupRes.json();
  assert.strictEqual(dupRes.status, 201);
  assert.ok(
    dupData.data.potentialDuplicates.length > 0,
    'Potential duplicates hook must identify the nearby issue'
  );
  console.log(`   ✅ Duplicate check hook successfully detected ${dupData.data.potentialDuplicates.length} nearby candidate(s).`);

  // 4. Testing $geoNear Nearby Issues (GET /api/v1/issues/nearby)
  console.log('4. Testing Geospatial $geoNear Query (GET /api/v1/issues/nearby)...');
  const nearbyUrl = `${BASE_URL}/issues/nearby?longitude=${indiranagarCoords.lng}&latitude=${indiranagarCoords.lat}&maxDistance=5000&page=1&limit=5`;
  const nearbyRes = await fetch(nearbyUrl);
  const nearbyData = await nearbyRes.json();
  assert.strictEqual(nearbyRes.status, 200);
  assert.ok(nearbyData.data.length >= 2, 'Should return at least 2 nearby issues');
  assert.ok(
    nearbyData.data[0].distanceMeters !== undefined,
    'Each result must include distanceMeters from $geoNear'
  );
  assert.ok(
    nearbyData.data[0].distanceMeters <= nearbyData.data[1].distanceMeters,
    '$geoNear results must be ordered by distance ascending'
  );
  console.log(`   ✅ $geoNear returned ${nearbyData.data.length} issues sorted by distance (Nearest: ${Math.round(nearbyData.data[0].distanceMeters)}m).`);

  // 5. Testing List Issues with Pagination & Filters (GET /api/v1/issues)
  console.log('5. Testing List Issues with Pagination (GET /api/v1/issues)...');
  const listRes = await fetch(`${BASE_URL}/issues?page=1&limit=5&status=Reported`);
  const listData = await listRes.json();
  assert.strictEqual(listRes.status, 200);
  assert.ok(listData.meta.total >= 1);
  assert.strictEqual(listData.meta.page, 1);
  assert.strictEqual(listData.meta.limit, 5);
  console.log(`   ✅ Paginated issues retrieved (Total: ${listData.meta.total}).`);

  // 6. Testing Get Single Issue Details (GET /api/v1/issues/:id)
  console.log('6. Testing Get Issue by ID (GET /api/v1/issues/:id)...');
  const detailRes = await fetch(`${BASE_URL}/issues/${createdIssue._id}`);
  const detailData = await detailRes.json();
  assert.strictEqual(detailRes.status, 200);
  assert.strictEqual(detailData.data.issue.title, 'Massive Crater Pothole on 100ft Road');
  assert.ok(detailData.data.history.length >= 1, 'Status history trail must be populated');
  console.log('   ✅ Issue details and history trail retrieved.');

  // 7. Testing Citizen Edit while status = Reported (PATCH /api/v1/issues/:id)
  console.log('7. Testing Citizen Edit while status = Reported...');
  const editRes = await fetch(`${BASE_URL}/issues/${createdIssue._id}`, {
    method: 'PATCH',
    headers: {
      Authorization: `Bearer ${citizenToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      title: 'UPDATED: Massive Crater Pothole on 100ft Road (Hazardous)',
      description: 'Updated description: multiple two-wheelers have skid and fallen.',
    }),
  });
  const editData = await editRes.json();
  assert.strictEqual(editRes.status, 200);
  assert.strictEqual(
    editData.data.title,
    'UPDATED: Massive Crater Pothole on 100ft Road (Hazardous)'
  );
  console.log('   ✅ Citizen successfully edited issue while status was Reported.');

  // 8. Testing Citizen Withdraw while status = Reported (POST /api/v1/issues/:id/withdraw)
  console.log('8. Testing Citizen Withdraw while status = Reported...');
  const withdrawRes = await fetch(`${BASE_URL}/issues/${createdIssue._id}/withdraw`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${citizenToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      remarks: 'Resolved by local community volunteers, withdrawing ticket.',
    }),
  });
  const withdrawData = await withdrawRes.json();
  assert.strictEqual(withdrawRes.status, 200);
  assert.strictEqual(withdrawData.data.status, 'Rejected');

  // Verify StatusHistory entry for withdrawal
  const withdrawHistory = await StatusHistory.findOne({
    issueId: createdIssue._id,
    toStatus: 'Rejected',
  });
  assert.ok(withdrawHistory, 'StatusHistory record for withdrawal must exist');
  assert.strictEqual(
    withdrawHistory.remarks,
    'Resolved by local community volunteers, withdrawing ticket.'
  );
  console.log('   ✅ Citizen successfully withdrew issue. Status set to Rejected and audit trail logged.');

  // 9. Testing Enforced Rule: Citizen CANNOT edit or withdraw a non-Reported issue
  console.log('9. Testing Citizen Edit Rejection on non-Reported issue...');
  const rejectedEditRes = await fetch(`${BASE_URL}/issues/${createdIssue._id}`, {
    method: 'PATCH',
    headers: {
      Authorization: `Bearer ${citizenToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      title: 'Illegal Update to Withdrawn Issue',
    }),
  });
  assert.strictEqual(
    rejectedEditRes.status,
    400,
    'Should return 400 Bad Request when editing non-Reported issue'
  );
  console.log('   ✅ Business rule strictly enforced: Citizen cannot edit non-Reported issue (400 Bad Request).');

  await mongoose.disconnect();
  console.log('\n🎉 ALL ISSUE CRUD & $geoNear TESTS PASSED SUCCESSFULLY!\n');
  process.exit(0);
}

runIssueTests().catch(async (err) => {
  console.error('❌ Issue test failed:', err);
  await mongoose.disconnect();
  process.exit(1);
});
