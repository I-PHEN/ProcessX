/**
 * ProcessX's outgoing email: sign-in links now, the weekly report later.
 *
 * Two senders, chosen by the deployment's settings:
 * - Resend, when RESEND_API_KEY and EMAIL_FROM are set. Needs a domain of our own.
 * - Gmail, when GMAIL_USER and GMAIL_APP_PASSWORD are set. Free, about 500 emails a day, and sent
 *   by Google itself, so it lands in inboxes rather than spam. The stopgap until we own a domain.
 *
 * - On a developer's machine only, EMAIL_DEV_LOG=1 prints each email to the server log instead, so
 *   sign-in can be tried without any account. Ignored in production.
 *
 * With none of these, email is off: `emailConfigured()` is false and the sign-in panel hides the option.
 * nodemailer is imported only when a Gmail email is actually sent, so it never slows a cold start.
 */

export interface OutgoingEmail {
  to: string;
  subject: string;
  text: string;
  html: string;
  /** Extra headers, e.g. List-Unsubscribe on the Monday report. */
  headers?: Record<string, string>;
}

type Sender = 'resend' | 'gmail' | 'log' | null;

export function emailSender(): Sender {
  if (process.env.RESEND_API_KEY?.trim() && process.env.EMAIL_FROM?.trim()) return 'resend';
  if (process.env.GMAIL_USER?.trim() && process.env.GMAIL_APP_PASSWORD?.trim()) return 'gmail';
  if (process.env.EMAIL_DEV_LOG === '1' && process.env.NODE_ENV !== 'production') return 'log';
  return null;
}

export function emailConfigured(): boolean {
  return emailSender() !== null;
}

/** For tests: every email goes here instead of out, when set. */
let testOutbox: OutgoingEmail[] | null = null;
export function captureEmailsForTests(outbox: OutgoingEmail[] | null): void {
  testOutbox = outbox;
}

export async function sendEmail(mail: OutgoingEmail): Promise<void> {
  if (testOutbox) {
    testOutbox.push(mail);
    return;
  }
  const sender = emailSender();
  if (sender === 'resend') {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${process.env.RESEND_API_KEY!.trim()}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: process.env.EMAIL_FROM!.trim(),
        to: [mail.to],
        subject: mail.subject,
        text: mail.text,
        html: mail.html,
        ...(mail.headers ? { headers: mail.headers } : {}),
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) throw new Error(`Resend refused the email (HTTP ${res.status})`);
    return;
  }
  if (sender === 'log') {
    console.info(`[email to ${mail.to}] ${mail.subject}\n${mail.text}`);
    return;
  }
  if (sender === 'gmail') {
    const user = process.env.GMAIL_USER!.trim();
    const nodemailer = await import('nodemailer');
    const transport = nodemailer.createTransport({
      host: 'smtp.gmail.com',
      port: 465,
      secure: true,
      // Google shows app passwords in groups of four; the spaces are not part of it.
      auth: { user, pass: process.env.GMAIL_APP_PASSWORD!.replace(/\s+/g, '') },
      connectionTimeout: 10_000,
      socketTimeout: 15_000,
    });
    await transport.sendMail({
      from: { name: 'ProcessX', address: user },
      to: mail.to,
      subject: mail.subject,
      text: mail.text,
      html: mail.html,
      headers: mail.headers,
    });
    return;
  }
  throw new Error('Email is not set up on this deployment');
}

export function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

/** The sign-in email: one button, the plain link under it, and what to do if it was not them. */
export function signInEmail(to: string, url: string, minutes: number): OutgoingEmail {
  const safeUrl = escapeHtml(url);
  const text = [
    'Sign in to ProcessX',
    '',
    `Open this link to sign in. It works once, for ${minutes} minutes:`,
    url,
    '',
    'If you did not ask for this, ignore this email. Nobody can sign in without the link.',
  ].join('\n');
  const html = `<!doctype html>
<html><body style="margin:0;padding:24px;background:#f4f5f7;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#14181f">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:440px;background:#ffffff;border-radius:16px;padding:28px">
<tr><td style="font-size:20px;font-weight:600;padding-bottom:8px">Sign in to ProcessX</td></tr>
<tr><td style="font-size:15px;line-height:1.5;color:#3a4250;padding-bottom:20px">Tap the button to sign in. The link works once, for ${minutes} minutes.</td></tr>
<tr><td style="padding-bottom:20px"><a href="${safeUrl}" style="display:inline-block;background:#1f6feb;color:#ffffff;text-decoration:none;font-weight:600;font-size:15px;padding:12px 22px;border-radius:999px">Open my plant</a></td></tr>
<tr><td style="font-size:12.5px;line-height:1.5;color:#6b7280;padding-bottom:12px">Or paste this into your browser:<br><a href="${safeUrl}" style="color:#1f6feb;word-break:break-all">${safeUrl}</a></td></tr>
<tr><td style="font-size:12.5px;line-height:1.5;color:#6b7280">If you did not ask for this, ignore this email. Nobody can sign in without the link.</td></tr>
</table></td></tr></table></body></html>`;
  return { to, subject: 'Your ProcessX sign-in link', text, html };
}
