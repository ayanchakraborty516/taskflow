import { ApiResponse } from '../utils/api-response.util.js';
import { asyncHandler } from '../utils/async-handler.util.js';
import { checkDatabaseHealth } from '../database/prisma.client.js';

export class HealthController {
  live = (req, res) => res.json({ success: true, status: 'alive' });
  check = asyncHandler(async (req, res) => {
    const dbHealth = await checkDatabaseHealth();
    const isHealthy = dbHealth.status === 'healthy';

    return ApiResponse.success(
      res,
      {
        status: isHealthy ? 'healthy' : 'degraded',
        app: 'TaskFlow API Server',
        timestamp: new Date().toISOString(),
        uptime: process.uptime(),
        database: { status: dbHealth.status, latencyMs: dbHealth.latencyMs },
      },
      isHealthy ? 'TaskFlow API and database are healthy' : 'Database connectivity issue',
      isHealthy ? 200 : 503
    );
  });
}

export const healthController = new HealthController();
export default healthController;
