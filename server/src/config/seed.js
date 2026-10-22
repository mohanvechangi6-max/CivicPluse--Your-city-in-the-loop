import mongoose from 'mongoose';
import env from './env.js';
import logger from './logger.js';
import {
  User,
  Department,
  Ward,
  Category,
  SLAPolicy,
  RoutingRule,
} from '../models/index.js';
import { ROLES, ISSUE_PRIORITY } from '../constants/index.js';

export const seedDatabase = async () => {
  if (env.NODE_ENV === 'production') {
    throw new Error('Demo seed data is disabled in production because it contains known sample credentials.');
  }

  logger.info('Connecting to MongoDB for seeding...');
  await mongoose.connect(env.MONGODB_URI);

  logger.info('Clearing existing reference collections...');
  await Promise.all([
    User.deleteMany({}),
    Department.deleteMany({}),
    Ward.deleteMany({}),
    Category.deleteMany({}),
    SLAPolicy.deleteMany({}),
    RoutingRule.deleteMany({}),
  ]);

  logger.info('1. Seeding Departments...');
  const departments = await Department.create([
    {
      name: 'Public Works & Roads',
      code: 'PWD',
      description: 'Responsible for municipal road networks, potholes, footpaths, and bridges.',
      contactEmail: 'roads@civicpulse.gov',
      contactPhone: '+91-80-22211001',
    },
    {
      name: 'Solid Waste & Sanitation',
      code: 'SWM',
      description: 'Management of municipal solid waste, garbage collection, and sweeping.',
      contactEmail: 'sanitation@civicpulse.gov',
      contactPhone: '+91-80-22211002',
    },
    {
      name: 'Water Supply & Sewerage',
      code: 'BWSSB',
      description: 'Potable water distribution, pipeline leakages, and underground drainage.',
      contactEmail: 'water@civicpulse.gov',
      contactPhone: '+91-80-22211003',
    },
    {
      name: 'Electricity & Streetlights',
      code: 'BESCOM',
      description: 'Public illumination, streetlight maintenance, and open wire hazard resolution.',
      contactEmail: 'lighting@civicpulse.gov',
      contactPhone: '+91-80-22211004',
    },
    {
      name: 'Health & Public Safety',
      code: 'HPS',
      description: 'Stray animal control, vector disease prevention, and public health inspections.',
      contactEmail: 'health@civicpulse.gov',
      contactPhone: '+91-80-22211005',
    },
  ]);

  const deptMap = {};
  departments.forEach((d) => {
    deptMap[d.code] = d._id;
  });

  logger.info('2. Seeding Wards (with GeoJSON Polygon boundaries)...');
  // Closed polygon coordinates: first point equals last point
  const wards = await Ward.create([
    {
      name: 'Indiranagar Central',
      wardNumber: 101,
      zone: 'East Zone',
      boundary: {
        type: 'Polygon',
        coordinates: [
          [
            [77.635, 12.975],
            [77.650, 12.975],
            [77.650, 12.985],
            [77.635, 12.985],
            [77.635, 12.975],
          ],
        ],
      },
    },
    {
      name: 'Koramangala Tech Hub',
      wardNumber: 102,
      zone: 'South Zone',
      boundary: {
        type: 'Polygon',
        coordinates: [
          [
            [77.615, 12.925],
            [77.635, 12.925],
            [77.635, 12.940],
            [77.615, 12.940],
            [77.615, 12.925],
          ],
        ],
      },
    },
    {
      name: 'Malleshwaram Heritage',
      wardNumber: 103,
      zone: 'West Zone',
      boundary: {
        type: 'Polygon',
        coordinates: [
          [
            [77.560, 13.000],
            [77.575, 13.000],
            [77.575, 13.015],
            [77.560, 13.015],
            [77.560, 13.000],
          ],
        ],
      },
    },
    {
      name: 'Whitefield Urban',
      wardNumber: 104,
      zone: 'East Zone',
      boundary: {
        type: 'Polygon',
        coordinates: [
          [
            [77.730, 12.960],
            [77.755, 12.960],
            [77.755, 12.980],
            [77.730, 12.980],
            [77.730, 12.960],
          ],
        ],
      },
    },
  ]);

  logger.info('3. Seeding Categories...');
  const categories = await Category.create([
    {
      name: 'Pothole & Broken Asphalt',
      code: 'POTHOLE',
      description: 'Damaged road surface, cratering, and hazardous asphalt fissures.',
      icon: 'cone',
      departmentId: deptMap.PWD,
      defaultPriority: ISSUE_PRIORITY.HIGH,
      slaHours: 48,
    },
    {
      name: 'Non-Functional Streetlight',
      code: 'STREETLIGHT_OUT',
      description: 'Streetlamps flickering, dark corridors, or timer malformations.',
      icon: 'lightbulb-off',
      departmentId: deptMap.BESCOM,
      defaultPriority: ISSUE_PRIORITY.MEDIUM,
      slaHours: 24,
    },
    {
      name: 'Uncollected Garbage Dump',
      code: 'GARBAGE_OVERFLOW',
      description: 'Black spot waste, uncollected public bins, or illegal debris piles.',
      icon: 'trash-2',
      departmentId: deptMap.SWM,
      defaultPriority: ISSUE_PRIORITY.HIGH,
      slaHours: 24,
    },
    {
      name: 'Underground Sewer Overflow',
      code: 'SEWAGE_LEAK',
      description: 'Manhole overflow, backflow issues, contaminated water risk.',
      icon: 'droplets',
      departmentId: deptMap.BWSSB,
      defaultPriority: ISSUE_PRIORITY.CRITICAL,
      slaHours: 12,
    },
    {
      name: 'Fallen Tree / Road Obstruction',
      code: 'FALLEN_TREE',
      description: 'Uprooted arbor blocks, hazardous dangling branches, or storm rubble.',
      icon: 'tree-pine',
      departmentId: deptMap.PWD,
      defaultPriority: ISSUE_PRIORITY.HIGH,
      slaHours: 18,
    },
  ]);

  logger.info('4. Seeding Users (Admin, Officers, Citizen)...');
  // Pass cleartext password - User pre-save hook will hash it with bcrypt
  const [adminUser, officerPwd, officerSwm, citizenUser] = await Promise.all([
    User.create({
      name: 'System Administrator',
      email: 'admin@civicpulse.gov',
      phone: '+919876543210',
      passwordHash: 'Admin@123456',
      role: ROLES.ADMIN,
      isVerified: true,
      isActive: true,
    }),
    User.create({
      name: 'Vikram Joshi (PWD Lead)',
      email: 'officer.pwd@civicpulse.gov',
      phone: '+919876543211',
      passwordHash: 'Officer@123456',
      role: ROLES.OFFICER,
      departmentId: deptMap.PWD,
      wardId: wards[0]._id,
      isVerified: true,
      isActive: true,
    }),
    User.create({
      name: 'Anita Desai (Sanitation Lead)',
      email: 'officer.swm@civicpulse.gov',
      phone: '+919876543212',
      passwordHash: 'Officer@123456',
      role: ROLES.OFFICER,
      departmentId: deptMap.SWM,
      wardId: wards[1]._id,
      isVerified: true,
      isActive: true,
    }),
    User.create({
      name: 'Aarav Mehta',
      email: 'citizen@civicpulse.gov',
      phone: '+919876543213',
      passwordHash: 'Citizen@123456',
      role: ROLES.CITIZEN,
      wardId: wards[0]._id,
      isVerified: true,
      isActive: true,
    }),
  ]);

  // Update department head officers
  await Department.findByIdAndUpdate(deptMap.PWD, { headOfficerId: officerPwd._id });
  await Department.findByIdAndUpdate(deptMap.SWM, { headOfficerId: officerSwm._id });

  logger.info('5. Seeding SLA Policies...');
  await SLAPolicy.create([
    {
      name: 'Critical Incident Policy',
      priority: ISSUE_PRIORITY.CRITICAL,
      resolutionTimeHours: 12,
      responseTimeHours: 1,
      escalationLevels: [
        { level: 1, afterHours: 3, notifyRole: ROLES.OFFICER },
        { level: 2, afterHours: 6, notifyRole: ROLES.ADMIN },
        { level: 3, afterHours: 12, notifyRole: ROLES.ADMIN },
      ],
    },
    {
      name: 'High Priority Sanitation & Infrastructure Policy',
      priority: ISSUE_PRIORITY.HIGH,
      resolutionTimeHours: 24,
      responseTimeHours: 4,
      escalationLevels: [
        { level: 1, afterHours: 12, notifyRole: ROLES.OFFICER },
        { level: 2, afterHours: 24, notifyRole: ROLES.ADMIN },
      ],
    },
    {
      name: 'Medium Priority Policy',
      priority: ISSUE_PRIORITY.MEDIUM,
      resolutionTimeHours: 48,
      responseTimeHours: 8,
      escalationLevels: [
        { level: 1, afterHours: 24, notifyRole: ROLES.OFFICER },
        { level: 2, afterHours: 48, notifyRole: ROLES.ADMIN },
      ],
    },
    {
      name: 'Low Priority Policy',
      priority: ISSUE_PRIORITY.LOW,
      resolutionTimeHours: 96,
      responseTimeHours: 24,
      escalationLevels: [
        { level: 1, afterHours: 72, notifyRole: ROLES.OFFICER },
        { level: 2, afterHours: 96, notifyRole: ROLES.ADMIN },
      ],
    },
  ]);

  logger.info('6. Seeding Routing Rules...');
  await RoutingRule.create([
    {
      name: 'Indiranagar PWD Auto-Route',
      categoryId: categories[0]._id,
      wardId: wards[0]._id,
      departmentId: deptMap.PWD,
      assignedOfficerId: officerPwd._id,
      priorityLevel: 10,
    },
    {
      name: 'Koramangala Sanitation Auto-Route',
      categoryId: categories[2]._id,
      wardId: wards[1]._id,
      departmentId: deptMap.SWM,
      assignedOfficerId: officerSwm._id,
      priorityLevel: 10,
    },
  ]);

  logger.info('🎉 Database seeding completed successfully!');
  logger.info('----------------------------------------------');
  logger.info(`Admin:     ${adminUser.email} / Admin@123456`);
  logger.info(`Officer:   ${officerPwd.email} / Officer@123456`);
  logger.info(`Citizen:   ${citizenUser.email} / Citizen@123456`);
  logger.info('----------------------------------------------');

  await mongoose.disconnect();
};

// Execute if run directly
if (process.argv[1]?.endsWith('seed.js')) {
  seedDatabase()
    .then(() => process.exit(0))
    .catch((err) => {
      logger.error('Seeding failed:', err);
      process.exit(1);
    });
}

export default seedDatabase;
