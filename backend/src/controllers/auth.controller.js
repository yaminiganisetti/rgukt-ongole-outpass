const { sendSuccess } = require('../utils/errors');
const { setRefreshCookie, clearRefreshCookie, readRefreshCookie } = require('../utils/cookies');
const { analyzeDocumentImage } = require('../services/geminiVision.service');

function createAuthController(authService) {
  return {
    async listPublicHostels(_req, res, next) {
      try {
        const hostels = await authService.listPublicHostels();
        return sendSuccess(res, { hostels }, 'Active hostel blocks loaded');
      } catch (err) {
        return next(err);
      }
    },
    async listPublicGates(_req, res, next) {
      try {
        const gates = await authService.listPublicGates();
        return sendSuccess(res, { gates }, 'Active gates loaded');
      } catch (err) {
        return next(err);
      }
    },
    async registerStaff(req, res, next) {
      try {
        const result = await authService.registerStaff({ payload: req.body, req });
        return sendSuccess(res, result, result.message, 201);
      } catch (err) {
        return next(err);
      }
    },
    async scanDocument(req, res, next) {
      try {
        const result = await analyzeDocumentImage({
          dataUrl: req.body.imageDataUrl,
          enhancedDataUrl: req.body.enhancedImageDataUrl || '',
          side: req.body.side,
          expectedRollNumber: req.body.expectedRollNumber || '',
          expectedFullName: req.body.expectedFullName || '',
        });
        return sendSuccess(res, result, result.available ? 'Document scanned' : 'Vision OCR unavailable');
      } catch (err) {
        return next(err);
      }
    },
    async register(req, res, next) {
      try {
        const result = await authService.registerStudent({ payload: req.body, req });
        setRefreshCookie(res, result.refreshToken);
        return sendSuccess(
          res,
          { accessToken: result.accessToken, sessionId: result.sessionId, user: result.user },
          'Account created successfully',
          201
        );
      } catch (err) {
        return next(err);
      }
    },
    async login(req, res, next) {
      try {
        const result = await authService.login({
          email: req.body.email,
          identifier: req.body.identifier,
          password: req.body.password,
          portalRole: req.body.portalRole,
          req,
        });
        setRefreshCookie(res, result.refreshToken);
        return sendSuccess(res, { accessToken: result.accessToken, sessionId: result.sessionId, user: result.user }, 'Signed in successfully');
      } catch (err) {
        return next(err);
      }
    },
    async googleConfig(_req, res, next) {
      try {
        const config = authService.getGoogleConfig();
        return sendSuccess(res, config, 'Google sign-in configuration');
      } catch (err) {
        return next(err);
      }
    },
    async googleLogin(req, res, next) {
      try {
        const result = await authService.loginWithGoogle({
          credential: req.body.credential,
          portalRole: req.body.portalRole,
          req,
        });
        setRefreshCookie(res, result.refreshToken);
        return sendSuccess(res, { accessToken: result.accessToken, sessionId: result.sessionId, user: result.user }, 'Signed in with Google');
      } catch (err) {
        return next(err);
      }
    },
    async googleRedirect(req, res) {
      // Google Identity Services sends g_csrf_token in both body and cookie for CSRF protection.
      const bodyCsrf = req.body?.g_csrf_token;
      const cookieCsrf = req.cookies?.g_csrf_token;
      if (cookieCsrf && bodyCsrf && bodyCsrf !== cookieCsrf) {
        const redirectUrl = await authService.handleGoogleRedirect({ credential: '', source: req.query?.source, req });
        return res.redirect(302, redirectUrl);
      }
      const redirectUrl = await authService.handleGoogleRedirect({
        credential: req.body?.credential || '',
        source: req.query?.source,
        req,
      });
      return res.redirect(302, redirectUrl);
    },
    async googleExchange(req, res, next) {
      try {
        const result = await authService.exchangeGoogleCode({
          code: req.body.code,
          portalRole: req.body.portalRole,
          req,
        });
        setRefreshCookie(res, result.refreshToken);
        return sendSuccess(res, { accessToken: result.accessToken, sessionId: result.sessionId, user: result.user }, 'Signed in with Google');
      } catch (err) {
        return next(err);
      }
    },
    async refresh(req, res, next) {
      try {
        const result = await authService.refresh({ refreshToken: readRefreshCookie(req), req });
        setRefreshCookie(res, result.refreshToken);
        return sendSuccess(res, { accessToken: result.accessToken, sessionId: result.sessionId, user: result.user }, 'Session refreshed');
      } catch (err) {
        clearRefreshCookie(res);
        return next(err);
      }
    },
    async logout(req, res, next) {
      try {
        await authService.logout({ refreshToken: readRefreshCookie(req), auth: req.auth || null, req });
        clearRefreshCookie(res);
        return sendSuccess(res, null, 'Signed out successfully');
      } catch (err) {
        return next(err);
      }
    },
    async forgotPassword(req, res, next) {
      try {
        const result = await authService.forgotPassword({
          email: req.body.email,
          identifier: req.body.identifier,
          req,
        });
        return sendSuccess(res, result, result.message);
      } catch (err) {
        return next(err);
      }
    },
    async verifyResetOtp(req, res, next) {
      try {
        const result = await authService.verifyResetOtp({
          email: req.body.email,
          identifier: req.body.identifier,
          otp: req.body.otp,
          req,
        });
        return sendSuccess(res, result, result.message);
      } catch (err) {
        return next(err);
      }
    },
    async resetPassword(req, res, next) {
      try {
        const result = await authService.resetPassword({
          token: req.body.token,
          email: req.body.email,
          identifier: req.body.identifier,
          otp: req.body.otp,
          newPassword: req.body.newPassword,
          req,
        });
        clearRefreshCookie(res);
        return sendSuccess(res, null, result.message);
      } catch (err) {
        return next(err);
      }
    },
    async me(req, res, next) {
      try {
        const profile = await authService.loadUserProfile(req.auth.userId);
        return sendSuccess(res, { user: profile, sessionId: req.auth.sessionId }, 'Profile loaded');
      } catch (err) {
        return next(err);
      }
    },
    async updateMe(req, res, next) {
      try {
        const profile = await authService.updateMyProfile({
          userId: req.auth.userId,
          role: req.auth.role,
          payload: req.body,
          req,
        });
        return sendSuccess(res, { user: profile }, 'Profile updated successfully');
      } catch (err) {
        return next(err);
      }
    },
    async changePassword(req, res, next) {
      try {
        const result = await authService.changePassword({
          userId: req.auth.userId,
          currentSessionId: req.auth.sessionId,
          currentPassword: req.body.currentPassword,
          newPassword: req.body.newPassword,
          req,
        });
        return sendSuccess(res, null, result.message);
      } catch (err) {
        return next(err);
      }
    },
    async listSessions(req, res, next) {
      try {
        const sessions = await authService.listSessions(req.auth.userId, req.auth.sessionId);
        return sendSuccess(res, { sessions }, 'Active sessions retrieved');
      } catch (err) {
        return next(err);
      }
    },
    async revokeSession(req, res, next) {
      try {
        const result = await authService.revokeSession({ userId: req.auth.userId, role: req.auth.role, sessionId: req.params.id, req });
        return sendSuccess(res, null, result.message);
      } catch (err) {
        return next(err);
      }
    },
  };
}

module.exports = { createAuthController };
