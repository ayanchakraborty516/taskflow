import pino from 'pino';
import env from './env.js';

const isTest = env.NODE_ENV === 'test';

export const logger = pino({
  level: isTest ? 'silent' : env.LOG_LEVEL,
  timestamp: pino.stdTimeFunctions.isoTime,
  formatters: {
    level: label => ({ level: label }),
  },
  redact: {
    paths: [
      'req.headers.authorization',
      'req.headers.cookie',
      'password',
      'token',
      'passwordHash',
      'refreshToken',
      'rawRefreshToken',
      'sessionIp',
      'incomingIp',
      'ipAddress',
      '*.sessionIp',
      '*.incomingIp',
      '*.ipAddress',
    ],
    censor: '[REDACTED]',
  },
});

export default logger;
