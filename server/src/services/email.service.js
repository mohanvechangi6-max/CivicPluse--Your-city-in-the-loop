import nodemailer from 'nodemailer';
import env from '../config/env.js';
import logger from '../config/logger.js';

let transporter = null;

const getTransporter = async () => {
  if (transporter) return transporter;

  if (env.SMTP_USER && env.SMTP_PASS) {
    transporter = nodemailer.createTransport({
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      secure: env.SMTP_PORT === 465,
      auth: {
        user: env.SMTP_USER,
        pass: env.SMTP_PASS,
      },
    });
  } else {
    // Development fallback: ethereal test account or simulated console transporter
    try {
      const testAccount = await nodemailer.createTestAccount();
      transporter = nodemailer.createTransport({
        host: 'smtp.ethereal.email',
        port: 587,
        secure: false,
        auth: {
          user: testAccount.user,
          pass: testAccount.pass,
        },
      });
      logger.info(`Initialized Ethereal test email account: ${testAccount.user}`);
    } catch (err) {
      logger.warn(`Could not create Ethereal account: ${err.message}. Emailing will run in simulation mode.`);
      transporter = {
        sendMail: async (options) => {
          logger.info(`[SIMULATED EMAIL] To: ${options.to} | Subject: ${options.subject}`);
          return { messageId: 'simulated-id', response: 'Simulated dispatch' };
        },
      };
    }
  }

  return transporter;
};

export const sendEmail = async ({ to, subject, html, text }) => {
  try {
    const mailer = await getTransporter();
    const info = await mailer.sendMail({
      from: env.EMAIL_FROM,
      to,
      subject,
      html,
      text: text || html.replace(/<[^>]*>/g, ''),
    });

    logger.info(`Email sent to ${to}: ${info.messageId}`);
    if (nodemailer.getTestMessageUrl && info) {
      const previewUrl = nodemailer.getTestMessageUrl(info);
      if (previewUrl) {
        logger.info(`📧 Email preview available at: ${previewUrl}`);
      }
    }
    return info;
  } catch (error) {
    logger.error(`Failed to send email to ${to}: ${error.message}`);
    // Do not throw fatal error on email failure in dev so workflow continues
    return null;
  }
};

export const sendVerificationEmail = async (user, token) => {
  const verificationUrl = `${env.CLIENT_URL}/verify-email?token=${token}`;
  const html = `
    <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #e2e8f0; border-radius: 8px;">
      <h2 style="color: #0f172a;">CivicPulse - Email Verification</h2>
      <p>Hello <strong>${user.name}</strong>,</p>
      <p>Thank you for registering on CivicPulse. Please verify your email address to activate all citizen features:</p>
      <div style="text-align: center; margin: 30px 0;">
        <a href="${verificationUrl}" style="background-color: #0284c7; color: white; padding: 12px 24px; text-decoration: none; border-radius: 6px; font-weight: bold; display: inline-block;">
          Verify My Email
        </a>
      </div>
      <p style="color: #64748b; font-size: 14px;">Or copy and paste this link in your browser:</p>
      <p style="color: #0284c7; font-size: 12px; word-break: break-all;">${verificationUrl}</p>
      <p style="color: #64748b; font-size: 12px; margin-top: 30px;">This link will expire in 24 hours.</p>
    </div>
  `;
  return sendEmail({
    to: user.email,
    subject: 'Verify your CivicPulse Account',
    html,
  });
};

export const sendPasswordResetEmail = async (user, token) => {
  const resetUrl = `${env.CLIENT_URL}/reset-password?token=${token}`;
  const html = `
    <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #e2e8f0; border-radius: 8px;">
      <h2 style="color: #0f172a;">CivicPulse - Password Reset Request</h2>
      <p>Hello <strong>${user.name}</strong>,</p>
      <p>We received a request to reset your password. Click the button below to choose a new password:</p>
      <div style="text-align: center; margin: 30px 0;">
        <a href="${resetUrl}" style="background-color: #0284c7; color: white; padding: 12px 24px; text-decoration: none; border-radius: 6px; font-weight: bold; display: inline-block;">
          Reset My Password
        </a>
      </div>
      <p style="color: #64748b; font-size: 14px;">Or copy and paste this link in your browser:</p>
      <p style="color: #0284c7; font-size: 12px; word-break: break-all;">${resetUrl}</p>
      <p style="color: #64748b; font-size: 12px; margin-top: 30px;">This password reset link will expire in 1 hour. If you did not request this, please ignore this email.</p>
    </div>
  `;
  return sendEmail({
    to: user.email,
    subject: 'Reset your CivicPulse Password',
    html,
  });
};

export default {
  sendEmail,
  sendVerificationEmail,
  sendPasswordResetEmail,
};
