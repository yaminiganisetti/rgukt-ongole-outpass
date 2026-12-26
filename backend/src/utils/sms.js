const logger = require('../config/logger');
const { env } = require('../config/env');

/**
 * Sends a 6-digit password reset OTP SMS using either Fast2SMS (India) or Twilio HTTPS API.
 * No extra npm dependencies required. Honestly reports delivery status — never claims
 * an SMS was delivered unless the configured provider returns HTTP 2xx.
 */
async function sendPasswordResetOtpSms({ to, otp, expiresMinutes = 15 }) {
  const provider = String(env.SMS_PROVIDER || process.env.SMS_PROVIDER || 'console').toLowerCase();
  const digits = String(to || '').replace(/\D/g, '');
  const indian10 = digits.length > 10 ? digits.slice(-10) : digits;
  const e164 = digits.startsWith('91') && digits.length === 12
    ? `+${digits}`
    : digits.length === 10
      ? `+91${digits}`
      : String(to || '').startsWith('+')
        ? String(to)
        : `+${digits}`;

  const message = `${otp} is your CampusPass password reset OTP. It expires in ${expiresMinutes} minutes.`;

  if (provider === 'fast2sms') {
    const apiKey = env.FAST2SMS_API_KEY || process.env.FAST2SMS_API_KEY || '';
    if (!apiKey) {
      return { delivered: false, smsConfigured: false, provider };
    }
    try {
      const response = await fetch('https://www.fast2sms.com/dev/bulkV2', {
        method: 'POST',
        headers: {
          authorization: apiKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          route: 'q',
          message,
          language: 'english',
          flash: 0,
          numbers: indian10,
        }),
      });
      if (!response.ok) {
        const body = await response.text().catch(() => '');
        logger.error('Fast2SMS rejected OTP SMS', { status: response.status, body: body.slice(0, 300) });
        return { delivered: false, smsConfigured: true, provider, error: `SMS provider error (HTTP ${response.status})` };
      }
      return { delivered: true, smsConfigured: true, provider };
    } catch (err) {
      logger.error('Failed to send OTP SMS via Fast2SMS', { err: err.message });
      return { delivered: false, smsConfigured: true, provider, error: err.message };
    }
  }

  if (provider === 'twilio') {
    const sid = env.TWILIO_ACCOUNT_SID || process.env.TWILIO_ACCOUNT_SID || '';
    const token = env.TWILIO_AUTH_TOKEN || process.env.TWILIO_AUTH_TOKEN || '';
    const from = env.TWILIO_FROM_NUMBER || process.env.TWILIO_FROM_NUMBER || '';
    if (!sid || !token || !from) {
      return { delivered: false, smsConfigured: false, provider };
    }
    try {
      const auth = Buffer.from(`${sid}:${token}`).toString('base64');
      const form = new URLSearchParams({ To: e164, From: from, Body: message });
      const response = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}/Messages.json`, {
        method: 'POST',
        headers: {
          Authorization: `Basic ${auth}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: form.toString(),
      });
      if (!response.ok) {
        const body = await response.text().catch(() => '');
        logger.error('Twilio rejected OTP SMS', { status: response.status, body: body.slice(0, 300) });
        return { delivered: false, smsConfigured: true, provider, error: `SMS provider error (HTTP ${response.status})` };
      }
      return { delivered: true, smsConfigured: true, provider };
    } catch (err) {
      logger.error('Failed to send OTP SMS via Twilio', { err: err.message });
      return { delivered: false, smsConfigured: true, provider, error: err.message };
    }
  }

  if (env.NODE_ENV !== 'production') {
    logger.info('Password reset OTP SMS generated (SMS provider not configured)', {
      phone: e164,
      otp,
      expiresMinutes,
    });
  } else {
    logger.warn('Password reset OTP SMS requested but SMS_PROVIDER is not configured', {
      phone: e164,
    });
  }
  return { delivered: false, smsConfigured: false, provider };
}

module.exports = { sendPasswordResetOtpSms };
