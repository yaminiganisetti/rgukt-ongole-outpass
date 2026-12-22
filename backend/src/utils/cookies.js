const { env } = require('../config/env');

function getRefreshCookieOptions() {
  const opts = {
    httpOnly: true,
    secure: env.cookieSecure,
    sameSite: env.COOKIE_SAME_SITE,
    path: '/api/auth',
    maxAge: env.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000,
  };
  if (env.COOKIE_DOMAIN) opts.domain = env.COOKIE_DOMAIN;
  return opts;
}

function setRefreshCookie(res, token) {
  res.cookie(env.REFRESH_COOKIE_NAME, token, getRefreshCookieOptions());
}

function clearRefreshCookie(res) {
  const opts = getRefreshCookieOptions();
  delete opts.maxAge;
  res.clearCookie(env.REFRESH_COOKIE_NAME, opts);
}

function readRefreshCookie(req) {
  return req.cookies?.[env.REFRESH_COOKIE_NAME] || null;
}

module.exports = { getRefreshCookieOptions, setRefreshCookie, clearRefreshCookie, readRefreshCookie };
