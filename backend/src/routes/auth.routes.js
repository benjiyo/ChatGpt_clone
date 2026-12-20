import { Router } from 'express';
import {
  getAuthConfig,
  googleLogin,
  getMe,
} from '../controllers/auth.controller.js';
import { optionalAuth, requireAuth } from '../middleware/auth.js';

const router = Router();

router.get('/config', getAuthConfig);
router.post('/google', googleLogin);
router.get('/me', optionalAuth, requireAuth, getMe);

export default router;
