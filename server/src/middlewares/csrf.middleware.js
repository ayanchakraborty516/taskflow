import { isAllowedOrigin } from '../config/cors.config.js';
import { ForbiddenError } from '../utils/api-error.util.js';

// JSON-only writes reject HTML form submissions, including login CSRF.
export const protectMutation = (req, res, next) => {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  const origin = req.get('origin');
  if (origin && !isAllowedOrigin(origin)) return next(new ForbiddenError('This origin is not permitted.'));
  if (!origin && req.get('sec-fetch-site') === 'cross-site') return next(new ForbiddenError('Cross-site requests require an approved origin.'));
  const emptyRequest = !Number(req.headers['content-length']) && !req.headers['transfer-encoding'];
  const bearerRequest = req.headers.authorization?.startsWith('Bearer ');
  if (!req.is('application/json') && !(emptyRequest && (bearerRequest || req.method === 'DELETE'))) {
    return res.status(415).json({ success: false, message: 'Send requests as application/json.' });
  }
  next();
};
