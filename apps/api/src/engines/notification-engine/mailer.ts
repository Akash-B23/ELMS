import nodemailer from 'nodemailer';
import { env } from '../../config/env.js';
import type { OrgSmtpConfig } from './types.js';

export interface SendMailInput {
  to: string;
  subject: string;
  text: string;
  html: string;
  smtpOverride?: OrgSmtpConfig | null;
}

export interface SendMailResult {
  messageId: string;
}

export async function sendMailMessage(input: SendMailInput): Promise<SendMailResult> {
  const cfg = input.smtpOverride;
  const host = cfg?.host?.trim() || env.SMTP_HOST;
  const port = cfg?.port ?? env.SMTP_PORT;
  const secure = cfg?.secure ?? env.SMTP_SECURE;
  const user = cfg?.user?.trim() || env.SMTP_USER;
  const pass = cfg?.pass?.trim() || env.SMTP_PASS;
  const fromName = cfg?.fromName?.trim() || env.SMTP_FROM_NAME;
  const fromEmail = cfg?.fromEmail?.trim() || env.SMTP_FROM_EMAIL;

  const transporter = nodemailer.createTransport({
    host,
    port,
    secure,
    ...(user ? { auth: { user, pass } } : {}),
    connectionTimeout: 8000,
    greetingTimeout: 8000,
    socketTimeout: 10000,
  });

  const info = await transporter.sendMail({
    from: `"${fromName.replace(/"/g, '')}" <${fromEmail}>`,
    to: input.to,
    subject: input.subject,
    text: input.text,
    html: input.html,
  });

  return {
    messageId: info.messageId || `msg_${Date.now()}`,
  };
}
