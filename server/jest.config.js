export default {
  testEnvironment: 'node',
  transform: {},
  testMatch: ['<rootDir>/tests/**/*.spec.js'],
  setupFiles: ['<rootDir>/tests/setup-env.js'],
  testTimeout: 300000,
  maxWorkers: 1,
  clearMocks: true,
};
