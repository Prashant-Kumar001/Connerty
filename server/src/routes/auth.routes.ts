import { Router } from 'express';
import * as c from '../controllers/auth.controller';
import { authenticate } from '../middleware/auth';
import { authLimiter, loginLimiter } from '../middleware/rateLimit';
import { validate } from '../middleware/validate';
import {
  changePasswordBody,
  deactivateBody,
  forgotPasswordBody,
  loginBody,
  registerBody,
  resetPasswordBody,
  twoFactorDisableBody,
  twoFactorEnableBody,
  verifyEmailBody,
} from '../validators/auth';
import { idParam } from '../validators/common';

const router = Router();

router.post('/register', authLimiter, validate({ body: registerBody }), c.register);
router.post('/login', loginLimiter, validate({ body: loginBody }), c.login);
router.post('/refresh', c.refresh);
router.post('/logout', c.logout);
router.post('/logout-all', authenticate, c.logoutAll);
router.get('/me', authenticate, c.me);

router.post('/verify-email', authLimiter, validate({ body: verifyEmailBody }), c.verifyEmail);
router.post('/resend-verification', authenticate, authLimiter, c.resendVerification);
router.post('/forgot-password', authLimiter, validate({ body: forgotPasswordBody }), c.forgotPassword);
router.post('/reset-password', authLimiter, validate({ body: resetPasswordBody }), c.resetPassword);
router.post('/change-password', authenticate, authLimiter, validate({ body: changePasswordBody }), c.changePassword);

router.get('/sessions', authenticate, c.getSessions);
router.delete('/sessions/:id', authenticate, validate({ params: idParam }), c.revokeSession);

router.post('/2fa/setup', authenticate, authLimiter, c.twoFactorSetup);
router.post('/2fa/enable', authenticate, authLimiter, validate({ body: twoFactorEnableBody }), c.twoFactorEnable);
router.post('/2fa/disable', authenticate, authLimiter, validate({ body: twoFactorDisableBody }), c.twoFactorDisable);

router.post('/deactivate', authenticate, authLimiter, validate({ body: deactivateBody }), c.deactivate);

export default router;
