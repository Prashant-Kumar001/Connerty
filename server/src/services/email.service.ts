import nodemailer from "nodemailer";
import { env } from "../config/env";
import { logger } from "../config/logger";

const transporter = env.smtpEnabled
  ? nodemailer.createTransport({
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      secure: env.SMTP_SECURE,
      ...(env.SMTP_USER
        ? { auth: { user: env.SMTP_USER, pass: env.SMTP_PASS ?? "" } }
        : {}),
    })
  : null;

const escapeHtml = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ] ?? c,
  );

async function send(
  to: string,
  subject: string,
  text: string,
  html: string,
): Promise<void> {
  if (!transporter) {
    if (env.isProd) {
      logger.warn(
        { to, subject },
        "SMTP is not configured - email was NOT sent",
      );
    } else {
      // Development convenience: the link is printed so you can click it.
      logger.info(
        `\n[dev email] to: ${to}\n[dev email] subject: ${subject}\n${text}\n`,
      );
    }
    return;
  }
  try {
    await transporter.sendMail({
      from: env.EMAIL_FROM,
      to,
      subject,
      text,
      html,
    });
  } catch (err) {
    // Never fail the request because the mail server is down.
    logger.error({ err, to, subject }, "Failed to send email");
  }
}

const button = (url: string, label: string) =>
  `<p><a href="${escapeHtml(url)}" style="display:inline-block;padding:10px 18px;background:#111;color:#fff;border-radius:8px;text-decoration:none">${escapeHtml(label)}</a></p>`;

export function sendVerificationEmail(
  user: { email: string; name: string },
  token: string,
): Promise<void> {
  const url = `${env.CLIENT_URL}/verify-email?token=${encodeURIComponent(token)}`;
  return send(
    user.email,
    "Verify your email address",
    `Hi ${user.name},\n\nConfirm your email to finish setting up Connectly:\n${url}\n\nThis link expires in 24 hours. If you didn't sign up, ignore this email.`,
    `<p>Hi ${escapeHtml(user.name)},</p><p>Confirm your email to finish setting up Connectly.</p>${button(url, "Verify email")}<p>This link expires in 24 hours. If you didn't sign up, you can ignore this email.</p>`,
  );
}

export function sendPasswordResetEmail(
  user: { email: string; name: string },
  token: string,
): Promise<void> {
  const url = `${env.CLIENT_URL}/reset-password?token=${encodeURIComponent(token)}`;
  return send(
    user.email,
    "Reset your password",
    `Hi ${user.name},\n\nUse this link to choose a new password:\n${url}\n\nIt expires in 30 minutes. If you didn't ask for this, ignore this email - your password is unchanged.`,
    `<p>Hi ${escapeHtml(user.name)},</p><p>Use the button below to choose a new password.</p>${button(url, "Reset password")}<p>It expires in 30 minutes. If you didn't ask for this, ignore this email - your password is unchanged.</p>`,
  );
}

export function sendSecurityAlertEmail(
  user: { email: string; name: string },
  what: string,
): Promise<void> {
  return send(
    user.email,
    "Security alert for your Connectly account",
    `Hi ${user.name},\n\n${what}\n\nIf this wasn't you, reset your password immediately.`,
    `<p>Hi ${escapeHtml(user.name)},</p><p>${escapeHtml(what)}</p><p>If this wasn't you, reset your password immediately.</p>`,
  );
}
