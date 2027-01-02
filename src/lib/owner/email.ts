/** The owner's Monday email: last week against the week before, and what people said. */
import { escapeHtml as e, type OutgoingEmail } from '@/lib/server/mailer';
import { feedbackTitle, weekName, weekRows, type FeedbackItem, type Span, type Totals } from './rules';

export const EMAIL_FEEDBACK_MAX = 5;
const LINE = 220;
const short = (s: string) => (s.length > LINE ? `${s.slice(0, LINE - 1).trimEnd()}…` : s);

export function ownerWeekEmail(o: { to: string; week: Span; now: Totals; before: Totals; feedback: readonly FeedbackItem[]; openUrl: string }): OutgoingEmail {
  const rows = weekRows(o.now, o.before);
  const said = o.feedback.slice(0, EMAIL_FEEDBACK_MAX);
  const text = [
    `ProcessX, ${weekName(o.week)}`,
    '',
    ...rows.map((r) => `${r.label}: ${r.now} (${r.change}, was ${r.before})`),
    '',
    said.length > 0 ? 'What people said' : 'Nobody wrote anything last week.',
    ...said.map((f) => `· ${feedbackTitle(f)}${f.message ? `: ${short(f.message)}` : ''}${f.contact ? ' (wants a reply)' : ''}`),
    '',
    `See everything: ${o.openUrl}`,
  ].join('\n');
  const numbers = rows
    .map(
      (r) =>
        `<tr><td style="font-size:14px;line-height:1.4;color:#3a4250;padding:5px 0">${e(r.label)}</td><td align="right" style="font-size:16px;font-weight:600;padding:5px 0 5px 12px;white-space:nowrap">${r.now}</td><td align="right" style="font-size:12.5px;color:#6b7280;padding:5px 0 5px 12px;white-space:nowrap">${e(r.change)}</td></tr>`,
    )
    .join('\n');
  const quotes = said
    .map(
      (f) =>
        `<tr><td style="padding:8px 0;border-top:1px solid #e5e7eb"><div style="font-size:12.5px;color:#6b7280">${e(feedbackTitle(f))}${f.contact ? ' · wants a reply' : ''}</div>${f.message ? `<div style="font-size:14.5px;line-height:1.45;padding-top:2px">${e(short(f.message))}</div>` : ''}</td></tr>`,
    )
    .join('\n');
  const html = `<!doctype html>
<html><body style="margin:0;padding:16px;background:#f4f5f7;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#14181f">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:440px;background:#ffffff;border-radius:16px;padding:22px">
<tr><td style="font-size:20px;font-weight:600">Your week on ProcessX</td></tr>
<tr><td style="font-size:13px;color:#6b7280;padding:2px 0 12px">${e(weekName(o.week))}, against the week before</td></tr>
<tr><td><table role="presentation" width="100%" cellpadding="0" cellspacing="0">
${numbers}
</table></td></tr>
<tr><td style="font-size:15px;font-weight:600;padding:18px 0 8px">${said.length > 0 ? 'What people said' : 'Nobody wrote anything last week.'}</td></tr>
<tr><td><table role="presentation" width="100%" cellpadding="0" cellspacing="0">
${quotes}
</table></td></tr>
<tr><td style="padding-top:18px"><a href="${e(o.openUrl)}" style="display:inline-block;background:#b45309;color:#ffffff;text-decoration:none;font-weight:600;font-size:15px;padding:11px 20px;border-radius:999px">See everything</a></td></tr>
</table></td></tr></table></body></html>`;
  return { to: o.to, subject: `ProcessX last week: ${o.now.people} ${o.now.people === 1 ? 'person' : 'people'}, ${o.now.cameBack} came back`, text, html };
}
