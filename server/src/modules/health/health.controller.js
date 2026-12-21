import { checkDatabaseReadiness } from '../../database/connection.js';
import env from '../../config/env.js';

export const getHealth = (_req, res) => {
  return res.status(200).json({
    success: true,
    data: {
      status: 'ok',
      service: 'taskflow-api',
      version: '2.0.0',
      timestamp: new Date().toISOString(),
      uptimeSeconds: Math.floor(process.uptime()),
    },
  });
};

export const getReadiness = async (_req, res) => {
  const dbStatus = await checkDatabaseReadiness();

  if (dbStatus.isReady) {
    return res.status(200).json({
      success: true,
      data: {
        status: 'ready',
        timestamp: new Date().toISOString(),
        checks: {
          database: {
            status: 'connected',
            latencyMs: dbStatus.latencyMs,
          },
        },
      },
    });
  }

  return res.status(503).json({
    success: false,
    error: {
      code: 'DEPENDENCY_NOT_READY',
      message: 'One or more critical dependencies are unavailable.',
    },
    data: {
      status: 'degraded',
      timestamp: new Date().toISOString(),
      checks: {
        database: {
          status: 'unreachable',
          error:
            env.NODE_ENV === 'production'
              ? 'Database unavailable'
              : dbStatus.error || 'Connection refused',
        },
      },
    },
  });
};

export default {
  getHealth,
  getReadiness,
};
