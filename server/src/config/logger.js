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
      'req.headers["x-forwarded-for"]',
      'res.headers["set-cookie"]',
      'res.headers.set-cookie',
      'password',
      'token',
      'passwordHash',
      'refreshToken',
      'rawRefreshToken',
      'email',
      'to',
      'recipient',
      'resetLink',
      'inviteLink',
      'sessionIp',
      'incomingIp',
      'ipAddress',
      'sessionUa',
      'incomingUa',
      '*.email',
      '*.sessionIp',
      '*.incomingIp',
      '*.ipAddress',
      '*.sessionUa',
      '*.incomingUa',
      '*.rawRefreshToken',
    ],
    censor: '[REDACTED]',
  },
});

export default logger;
