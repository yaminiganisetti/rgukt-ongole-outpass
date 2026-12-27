const logger = require('../config/logger');
const { env } = require('../config/env');

let cachedSmtpTransporter = null;
let cachedSmtpKey = '';

function getSmtpTransporter() {
  const host = String(env.SMTP_HOST || process.env.SMTP_HOST || 'smtp.gmail.com').trim();
  const port = Number(env.SMTP_PORT || process.env.SMTP_PORT || 465);
  const user = String(env.SMTP_USER || process.env.SMTP_USER || '').trim();
  // Strip accidental spaces from Google's 16-char App Password display format
  const pass = String(env.SMTP_PASS || process.env.SMTP_PASS || '').replace(/\s+/g, '');
  if (!user || !pass) return null;

  const key = `${host}:${port}:${user}:${pass.slice(-4)}`;
  if (!cachedSmtpTransporter || cachedSmtpKey !== key) {
    const nodemailer = require('nodemailer');
    cachedSmtpTransporter = nodemailer.createTransport({
      host,
      port,
      secure: port === 465,
      connectionTimeout: 10000,
      greetingTimeout: 10000,
      socketTimeout: 15000,
      auth: { user, pass },
    });
    cachedSmtpKey = key;
  }
  return { transporter: cachedSmtpTransporter, user };
}

/**
 * Sends a 6-digit password reset OTP email via Brevo HTTPS API, Resend HTTPS API, or Gmail/SMTP.
 * Honestly reports delivery status - never claims an email was sent unless the provider confirms it.
 */
async function sendPasswordResetOtpEmail({ to, fullName, otp, expiresMinutes = 15 }) {
  const provider = String(env.EMAIL_PROVIDER || process.env.EMAIL_PROVIDER || 'console').toLowerCase();
  const apiKey = env.RESEND_API_KEY || process.env.RESEND_API_KEY || '';
  const brevoApiKey = env.BREVO_API_KEY || process.env.BREVO_API_KEY || '';
  const from = env.EMAIL_FROM || process.env.EMAIL_FROM || 'CampusPass <onboarding@resend.dev>';
  const subject = `${otp} is your CampusPass password reset OTP`;
  const text = `Hello ${fullName || 'User'},\n\nYour CampusPass password reset OTP is: ${otp}\n\nThis code expires in ${expiresMinutes} minutes. If you did not request a password reset, please ignore this email.\n\n- RGUKT Ongole CampusPass`;
  const html = `
            <div style="font-family:Arial,sans-serif;max-width:480px;margin:0 auto;padding:24px;border:1px solid #e2e8f0;border-radius:12px;">
              <h2 style="color:#7F1111;margin:0 0 8px;">RGUKT Ongole - CampusPass</h2>
              <p style="color:#334155;font-size:14px;">Hello ${fullName || 'User'},</p>
              <p style="color:#334155;font-size:14px;">Use the 6-digit OTP below to reset your CampusPass password:</p>
              <div style="margin:20px 0;padding:14px;background:#FAF8F8;border:1px solid #E5CACA;border-radius:8px;text-align:center;font-size:28px;font-weight:800;letter-spacing:8px;color:#5A0D0D;">
                ${otp}
              </div>
              <p style="color:#64748b;font-size:12px;">This OTP expires in ${expiresMinutes} minutes. If you did not request this, you can safely ignore this email.</p>
            </div>
          `;

  if (provider === 'brevo') {
    const senderEmail = (
      from.includes('<') ? from.split('<')[1].replace('>', '') : from
    ).trim();
    const senderName = from.includes('<') ? from.split('<')[0].trim() || 'CampusPass' : 'CampusPass';
    if (!brevoApiKey || !senderEmail || senderEmail.includes('onboarding@resend.dev')) {
      return { delivered: false, emailConfigured: false };
    }
    try {
      const response = await fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: {
          'api-key': brevoApiKey,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          sender: { name: senderName, email: senderEmail },
          to: [{ email: to, name: fullName || undefined }],
          subject,
          textContent: text,
          htmlContent: html,
        }),
      });

      if (!response.ok) {
        const body = await response.text().catch(() => '');
        logger.error('Brevo email provider rejected OTP email', {
          status: response.status,
          body: body.slice(0, 300),
        });
        return { delivered: false, emailConfigured: true, error: `Email provider error (HTTP ${response.status})` };
      }

      return { delivered: true, emailConfigured: true };
    } catch (err) {
      logger.error('Failed to send OTP email via Brevo', { err: err.message });
      return { delivered: false, emailConfigured: true, error: err.message };
    }
  }

  if (provider === 'smtp') {
    const smtp = getSmtpTransporter();
    if (!smtp) {
      return { delivered: false, emailConfigured: false };
    }
    try {
      const sender =
        env.EMAIL_FROM && !env.EMAIL_FROM.includes('onboarding@resend.dev')
          ? env.EMAIL_FROM
          : `CampusPass <${smtp.user}>`;
      await smtp.transporter.sendMail({
        from: sender,
        to,
        subject,
        text,
        html,
      });
      return { delivered: true, emailConfigured: true };
    } catch (err) {
      logger.error('Failed to send OTP email via SMTP', { err: err.message });
      return { delivered: false, emailConfigured: true, error: err.message };
    }
  }

  if (provider === 'resend' && apiKey) {
    try {
      const response = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from,
          to: [to],
          subject,
          text,
          html,
        }),
      });

      if (!response.ok) {
        const body = await response.text().catch(() => '');
        logger.error('Resend email provider rejected OTP email', {
          status: response.status,
          body: body.slice(0, 300),
        });
        return { delivered: false, emailConfigured: true, error: `Email provider error (HTTP ${response.status})` };
      }

      return { delivered: true, emailConfigured: true };
    } catch (err) {
      logger.error('Failed to send OTP email via Resend', { err: err.message });
      return { delivered: false, emailConfigured: true, error: err.message };
    }
  }

  // Console/unconfigured fallback: never claim real delivery succeeded
  if (env.NODE_ENV !== 'production') {
    logger.info('Password reset OTP generated (email provider not configured)', {
      email: to,
      otp,
      expiresMinutes,
    });
  } else {
    logger.warn('Password reset OTP requested but EMAIL_PROVIDER=resend / RESEND_API_KEY not configured', {
      email: to,
    });
  }
  return { delivered: false, emailConfigured: false };
}

module.exports = { sendPasswordResetOtpEmail };
