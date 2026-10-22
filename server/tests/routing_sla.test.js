import assert from 'assert';
import mongoose from 'mongoose';
import env from '../src/config/env.js';
import { Category, Ward, Department, User, Issue, Escalation, StatusHistory } from '../src/models/index.js';
import routingService from '../src/services/routing.service.js';
import slaService from '../src/services/sla.service.js';
import { ISSUE_STATUS, ISSUE_PRIORITY, ROLES } from '../src/constants/index.js';

const BASE_URL = 'http://localhost:5000/api/v1';

async function runRoutingAndSlaTests() {
  console.log('🧪 Starting Routing, SLA & Escalation Test Suite...\n');
  await mongoose.connect(env.MONGODB_URI);

  // 1. Fetch Reference Data
  const [potholeCat, garbageCat, indiranagarWard, whitefieldWard, pwdDept] = await Promise.all([
    Category.findOne({ code: 'POTHOLE' }),
    Category.findOne({ code: 'GARBAGE_OVERFLOW' }),
    Ward.findOne({ wardNumber: 101 }),
    Ward.findOne({ wardNumber: 104 }),
    Department.findOne({ code: 'PWD' }),
  ]);

  assert.ok(potholeCat, 'Pothole category must exist');
  assert.ok(indiranagarWard, 'Indiranagar ward must exist');
  assert.ok(pwdDept, 'PWD department must exist');

  // 2. Test Routing Service: Category + Ward match -> Least loaded officer
  console.log('1. Testing Routing Service (Category + Ward match)...');
  const routingMatch1 = await routingService.resolveRoutingAndOfficer(
    potholeCat._id,
    indiranagarWard._id
  );
  assert.strictEqual(
    routingMatch1.departmentId.toString(),
    pwdDept._id.toString(),
    'Must resolve to PWD department'
  );
  assert.ok(routingMatch1.officer, 'Must auto-assign to an officer in PWD');
  assert.strictEqual(routingMatch1.officer.role, ROLES.OFFICER);
  console.log(`   ✅ Matched Indiranagar rule -> PWD Dept -> Assigned to officer: ${routingMatch1.officer.name}`);

  // 3. Test Routing Service Fallback: Unmapped Ward falls back to Category department
  console.log('2. Testing Routing Fallback (Category only when Ward unmapped)...');
  const routingMatch2 = await routingService.resolveRoutingAndOfficer(
    garbageCat._id,
    whitefieldWard._id // No specific rule for Whitefield + Garbage
  );
  assert.ok(routingMatch2.departmentId, 'Must resolve department from category fallback');
  assert.ok(routingMatch2.officer, 'Must auto-assign least loaded sanitation officer');
  console.log(`   ✅ Fallback to Category dept -> Assigned to officer: ${routingMatch2.officer.name}`);

  // 4. Test Least-Loaded Officer Selection Logic
  console.log('3. Testing Least-Loaded Officer Selection Logic...');
  // Create two temporary officers in PWD
  const officerA = await User.create({
    name: 'Officer Heavy Load',
    email: `officer.heavy.${Date.now()}@civicpulse.gov`,
    passwordHash: 'Officer@123456',
    role: ROLES.OFFICER,
    departmentId: pwdDept._id,
    wardId: indiranagarWard._id,
    isVerified: true,
  });

  const officerB = await User.create({
    name: 'Officer Zero Load',
    email: `officer.zero.${Date.now()}@civicpulse.gov`,
    passwordHash: 'Officer@123456',
    role: ROLES.OFFICER,
    departmentId: pwdDept._id,
    wardId: indiranagarWard._id,
    isVerified: true,
  });

  // Assign 2 active issues to Officer A
  const sampleCitizen = await User.findOne({ role: ROLES.CITIZEN });
  await Issue.create([
    {
      title: 'Active Load Ticket 1',
      description: 'Pothole work in progress',
      categoryId: potholeCat._id,
      wardId: indiranagarWard._id,
      departmentId: pwdDept._id,
      location: { type: 'Point', coordinates: [77.64, 12.978] },
      status: ISSUE_STATUS.IN_PROGRESS,
      reporterId: sampleCitizen._id,
      assignedOfficerId: officerA._id,
    },
    {
      title: 'Active Load Ticket 2',
      description: 'Another active task',
      categoryId: potholeCat._id,
      wardId: indiranagarWard._id,
      departmentId: pwdDept._id,
      location: { type: 'Point', coordinates: [77.64, 12.978] },
      status: ISSUE_STATUS.ASSIGNED,
      reporterId: sampleCitizen._id,
      assignedOfficerId: officerA._id,
    },
  ]);

  // Test least loaded selection
  const selectedOfficer = await routingService.findLeastLoadedOfficer(pwdDept._id);
  assert.ok(selectedOfficer);
  assert.notStrictEqual(
    selectedOfficer._id.toString(),
    officerA._id.toString(),
    'Officer A has 2 active issues, should not be chosen over zero load officer'
  );
  console.log(`   ✅ Correctly picked least loaded officer: ${selectedOfficer.name}`);

  // 5. Test SLA Service: Compute SLA due date from SLAPolicy
  console.log('4. Testing SLA Computation from SLAPolicy...');
  const criticalSla = await slaService.computeSlaDueAt(potholeCat._id, ISSUE_PRIORITY.CRITICAL);
  assert.strictEqual(criticalSla.resolutionTimeHours, 12, 'Critical policy must resolve to 12 hours');

  const highSla = await slaService.computeSlaDueAt(potholeCat._id, ISSUE_PRIORITY.HIGH);
  assert.strictEqual(highSla.resolutionTimeHours, 24, 'High policy must resolve to 24 hours');

  const mediumSla = await slaService.computeSlaDueAt(potholeCat._id, ISSUE_PRIORITY.MEDIUM);
  assert.strictEqual(mediumSla.resolutionTimeHours, 48, 'Medium policy must resolve to 48 hours');
  console.log('   ✅ SLA policies correctly computed for Critical (12h), High (24h), and Medium (48h).');

  // 6. Test GET /issues/:id/sla endpoint
  console.log('5. Testing GET /api/v1/issues/:id/sla Endpoint...');
  const testIssue = await Issue.create({
    title: 'SLA Monitoring Active Issue',
    description: 'Fresh issue with 24 hours SLA window remaining.',
    categoryId: potholeCat._id,
    wardId: indiranagarWard._id,
    departmentId: pwdDept._id,
    location: { type: 'Point', coordinates: [77.64, 12.978] },
    status: ISSUE_STATUS.REPORTED,
    priority: ISSUE_PRIORITY.HIGH,
    reporterId: sampleCitizen._id,
    slaDueAt: new Date(Date.now() + 24 * 3600 * 1000), // 24 hours from now
  });

  const slaRes = await fetch(`${BASE_URL}/issues/${testIssue._id}/sla`);
  const slaData = await slaRes.json();
  assert.strictEqual(slaRes.status, 200);
  assert.strictEqual(slaData.success, true);
  assert.strictEqual(slaData.data.isBreached, false, 'Fresh issue must not be breached');
  assert.strictEqual(slaData.data.isClosed, false);
  assert.ok(slaData.data.remainingMilliseconds > 0, 'Remaining time must be positive');
  assert.ok(slaData.data.remainingFormatted.includes('h'), 'Must return formatted duration string');
  console.log(`   ✅ SLA status retrieved: Remaining ${slaData.data.remainingFormatted} (Breached: ${slaData.data.isBreached}).`);

  // 7. Test node-cron SLA Breach Detection & Automated Escalation
  console.log('6. Testing Cron Job SLA Breach Scanner & Auto-Escalation (Step 8 trigger)...');
  // Create an overdue issue (slaDueAt in the past)
  const overdueIssue = await Issue.create({
    title: 'Overdue Hazard Left Unattended',
    description: 'SLA expired 3 hours ago.',
    categoryId: potholeCat._id,
    wardId: indiranagarWard._id,
    departmentId: pwdDept._id,
    location: { type: 'Point', coordinates: [77.64, 12.978] },
    status: ISSUE_STATUS.REPORTED,
    priority: ISSUE_PRIORITY.CRITICAL,
    reporterId: sampleCitizen._id,
    slaDueAt: new Date(Date.now() - 3 * 3600 * 1000), // 3 hours ago
  });

  // Execute breach detection cron function directly
  const cronResult = await slaService.checkAndEscalateBreachedIssues();
  assert.ok(cronResult.scannedCount >= 1, 'Cron must detect overdue issues');
  assert.ok(cronResult.escalatedCount >= 1, 'Cron must escalate overdue issues');

  // Verify issue status updated to Escalated
  const updatedOverdueIssue = await Issue.findById(overdueIssue._id);
  assert.strictEqual(
    updatedOverdueIssue.status,
    ISSUE_STATUS.ESCALATED,
    'Breached issue must be transitioned to Escalated status'
  );

  // Verify Escalation record created
  const escalationRecord = await Escalation.findOne({ issueId: overdueIssue._id });
  assert.ok(escalationRecord, 'Escalation record must be created');
  assert.strictEqual(escalationRecord.status, 'overdue');
  assert.ok(escalationRecord.reason.includes('SLA breach'));

  // Verify StatusHistory trail entry created
  const escalationHistory = await StatusHistory.findOne({
    issueId: overdueIssue._id,
    toStatus: ISSUE_STATUS.ESCALATED,
  });
  assert.ok(escalationHistory, 'StatusHistory record for escalation must exist');
  assert.ok(escalationHistory.remarks.includes('Automated escalation'));

  // Verify GET /issues/:id/sla now returns isBreached: true
  const breachedSlaRes = await fetch(`${BASE_URL}/issues/${overdueIssue._id}/sla`);
  const breachedSlaData = await breachedSlaRes.json();
  assert.strictEqual(breachedSlaRes.status, 200);
  assert.strictEqual(breachedSlaData.data.isBreached, true, 'SLA status must flag isBreached: true');
  assert.ok(breachedSlaData.data.remainingFormatted.startsWith('-'), 'Breached remainingFormatted must be negative');
  console.log(`   ✅ Automated escalation verified! Overdue issue marked ESCALATED with audit trail (isBreached: ${breachedSlaData.data.isBreached}, Remaining: ${breachedSlaData.data.remainingFormatted}).`);

  // Cleanup temporary test officers
  await User.deleteMany({ _id: { $in: [officerA._id, officerB._id] } });

  await mongoose.disconnect();
  console.log('\n🎉 ALL ROUTING, SLA & CRON ESCALATION TESTS PASSED SUCCESSFULLY!\n');
  process.exit(0);
}

runRoutingAndSlaTests().catch(async (err) => {
  console.error('❌ Routing & SLA test failed:', err);
  await mongoose.disconnect();
  process.exit(1);
});
