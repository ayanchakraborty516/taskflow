import express from 'express';
import { healthController } from '../controllers/health.controller.js';

export const healthRouter = express.Router();

healthRouter.get('/', healthController.check);
healthRouter.get('/live', healthController.live);

export default healthRouter;

