/**
 * The Monday report as an email: one button to today's prediction, and a way out in one click
 * (RFC 8058 List-Unsubscribe headers for mail apps, and a plain link in the footer).
 */
import { escapeHtml as e, type OutgoingEmail } from '@/lib/server/mailer';
import { reportLines, type WeekReport } from './report';

export function weekReportEmail(o: {
  to: string;
  firstName: string;
  report: WeekReport;
  openUrl: string;
  /** The page with the "Stop the Monday emails" button. */
  unsubscribeUrl: string;
  /** The address mail apps POST to for one-click unsubscribe. */
  oneClickUrl: string;
}): OutgoingEmail {
  const { heading, title, lines } = reportLines(o.report);
  const name = o.firstName.trim();
  const hi = name ? `Hi ${name},` : 'Hi,';
  const text = [
    hi,
    '',
    `${heading}: ${title}`,
    ...lines.map((l) => `· ${l}`),
    '',
    `Open today's prediction: ${o.openUrl}`,
    '',
    `You get this because you played ProcessX last week. Stop these emails: ${o.unsubscribeUrl}`,
  ].join('\n');
  const items = lines
    .map((l) => `<tr><td style="font-size:15px;line-height:1.5;color:#3a4250;padding:2px 0">${e(l)}</td></tr>`)
    .join('\n');
  const html = `<!doctype html>
<html><body style="margin:0;padding:24px;background:#f4f5f7;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#14181f">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:440px;background:#ffffff;border-radius:16px;padding:28px">
<tr><td style="font-size:14px;color:#6b7280;padding-bottom:6px">${e(hi)}</td></tr>
<tr><td style="font-size:12px;font-weight:600;letter-spacing:.08em;text-transform:uppercase;color:#1f6feb;padding-bottom:4px">${e(heading)}</td></tr>
<tr><td style="font-size:22px;font-weight:600;padding-bottom:12px">${e(title)}</td></tr>
${items}
<tr><td style="padding:20px 0"><a href="${e(o.openUrl)}" style="display:inline-block;background:#1f6feb;color:#ffffff;text-decoration:none;font-weight:600;font-size:15px;padding:12px 22px;border-radius:999px">Open today&#39;s prediction</a></td></tr>
<tr><td style="font-size:12px;line-height:1.5;color:#6b7280">You get this because you played ProcessX last week. <a href="${e(o.unsubscribeUrl)}" style="color:#6b7280">Stop these emails</a>, or switch them off on the Me page.</td></tr>
</table></td></tr></table></body></html>`;
  return {
    to: o.to,
    subject: `Your ProcessX week: ${title}`,
    text,
    html,
    headers: {
      'List-Unsubscribe': `<${o.oneClickUrl}>`,
      'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
    },
  };
}
