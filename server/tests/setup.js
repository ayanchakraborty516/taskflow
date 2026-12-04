import { getTestDatabaseUrl } from '../src/config/test-database.config.js';

process.env.NODE_ENV = 'test';
process.env.PORT = '5001';
process.env.JWT_SECRET = 'test-jwt-secret-key-at-least-32-characters-long';
process.env.JWT_EXPIRES_IN = '15m';

// Ensure test executions target the isolated taskflow_test database
process.env.DATABASE_URL = getTestDatabaseUrl();
process.env.DIRECT_URL = process.env.DATABASE_URL;
process.env.CLIENT_URL = 'http://localhost:5173';
