import logger from '../utils/logger.util.js';
import authRepository from '../repositories/auth.repository.js';

export const initJobs = () => {
  const cleanup = () => authRepository.deleteExpiredTokens().catch((err) => logger.error({ err }, 'Session cleanup failed'));
  cleanup();
  const timer = setInterval(cleanup, 6 * 60 * 60 * 1000);
  timer.unref();
  return () => clearInterval(timer);
};

export default { initJobs };

