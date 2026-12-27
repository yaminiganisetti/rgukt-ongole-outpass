const express = require('express');
const { validate } = require('../middleware/validate');
const { loginSchema, googleLoginSchema, googleExchangeSchema, registerStudentSchema, registerStaffSchema, scanDocumentSchema, forgotPasswordSchema, verifyResetOtpSchema, resetPasswordSchema, changePasswordSchema, updateMyProfileSchema, uuidParamSchema } = require('../validators/auth.validators');

function createAuthRouter({ controller, authenticate, limiters }) {
  const router = express.Router();
  router.get('/hostels', controller.listPublicHostels);
  router.get('/gates', controller.listPublicGates);
  router.post('/register', limiters.loginLimiter, validate(registerStudentSchema), controller.register);
  router.post('/register-staff', limiters.loginLimiter, validate(registerStaffSchema), controller.registerStaff);
  router.post('/scan-document', limiters.scanLimiter, validate(scanDocumentSchema), controller.scanDocument);
  router.post('/login', limiters.loginLimiter, validate(loginSchema), controller.login);
  router.get('/google-config', controller.googleConfig);
  router.post('/google', limiters.loginLimiter, validate(googleLoginSchema), controller.googleLogin);
  router.post('/google-redirect', limiters.loginLimiter, controller.googleRedirect);
  router.post('/google-exchange', limiters.loginLimiter, validate(googleExchangeSchema), controller.googleExchange);
  router.post('/refresh', controller.refresh);
  router.post('/logout', controller.logout);
  router.post('/forgot-password', limiters.passwordResetLimiter, validate(forgotPasswordSchema), controller.forgotPassword);
  router.post('/verify-reset-otp', limiters.passwordResetLimiter, validate(verifyResetOtpSchema), controller.verifyResetOtp);
  router.post('/reset-password', limiters.passwordResetLimiter, validate(resetPasswordSchema), controller.resetPassword);
  router.get('/me', authenticate, controller.me);
  router.patch('/me', authenticate, validate(updateMyProfileSchema), controller.updateMe);
  router.post('/change-password', authenticate, validate(changePasswordSchema), controller.changePassword);
  router.get('/sessions', authenticate, controller.listSessions);
  router.delete('/sessions/:id', authenticate, validate(uuidParamSchema, 'params'), controller.revokeSession);
  return router;
}

module.exports = { createAuthRouter };
