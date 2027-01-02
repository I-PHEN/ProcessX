# Feedback to a Google Sheet

> Feedback is now kept in our own database and read on the private `/owner` page (see `OWNER_EMAILS`
> in `.env.example`). The sheet is optional: while `FEEDBACK_SHEET_URL` is set, each "Send feedback"
> message goes there too, under "Confusing / stuck". Answers to "Did that make sense?" do not.

The in-app feedback form posts to `/api/feedback`, which can also append one row per
message to a Google Sheet through a small Apps Script web app. The same
secret-protected Apps Script and API route also let coding assistants and
scripts read responses back in Markdown or JSON.

## Set-up (about 5 minutes)

1. Create a new Google Sheet, for example "ProcessX feedback".
2. In the Sheet, open **Extensions → Apps Script**, delete what is there, paste the
   script below, and change `SECRET` to a long random phrase of your own.
3. Click **Deploy → New deployment**, choose type **Web app**, set
   *Execute as* to **Me** and *Who has access* to **Anyone**, then **Deploy**.
   Approve the permissions Google asks for, and copy the **Web app URL**
   (it ends in `/exec`).
4. In Vercel, open the project → **Settings → Environment Variables** and add:
   - `FEEDBACK_SHEET_URL` = the Web app URL
   - `FEEDBACK_SHEET_SECRET` = the same secret phrase as in the script
5. Redeploy (Deployments → ⋯ → Redeploy). Send a test from the site; a row appears.

> **Important when updating `Code.gs`:** Always use
> **Deploy → Manage deployments → Edit (pencil icon) → Version: New version → Deploy**
> so your Web app URL (`/exec`) stays the same. Do not create a new deployment URL
> unless you also update `FEEDBACK_SHEET_URL` in Vercel.

## Script (`Code.gs`)

```js
const SECRET = 'change-me-to-a-long-random-phrase';
const HEADERS = ['Time', 'Rating', 'Performance', 'Confusing / stuck', 'Add next',
  'Contact', 'Unit', 'Page', 'Device', 'Screen', 'User agent'];

function jsonOut(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function doPost(e) {
  try {
    const d = JSON.parse(e.postData.contents);
    if (d.secret !== SECRET) return jsonOut({ ok: false, error: 'bad secret' });
    const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheets()[0];
    if (sheet.getLastRow() === 0) {
      sheet.appendRow(HEADERS);
      sheet.setFrozenRows(1);
      sheet.getRange(1, 1, 1, HEADERS.length).setFontWeight('bold');
    }
    sheet.appendRow([new Date(d.time), d.rating, d.performance, d.confused, d.wish,
      d.contact, d.unit, d.page, d.device, d.screen, d.userAgent]);
    return jsonOut({ ok: true });
  } catch (err) {
    return jsonOut({ ok: false, error: String(err) });
  }
}

function doGet(e) {
  try {
    const p = (e && e.parameter) || {};
    if (p.secret !== SECRET) return jsonOut({ ok: false, error: 'bad secret' });
    const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheets()[0];
    const lastRow = sheet.getLastRow();
    if (lastRow <= 1) {
      return jsonOut({ ok: true, total: 0, returned: 0, headers: HEADERS, rows: [] });
    }
    const limit = Math.min(500, Math.max(1, Number(p.limit) || 50));
    const sinceMs = p.since ? Date.parse(p.since) : NaN;
    const values = sheet.getRange(2, 1, lastRow - 1, HEADERS.length).getValues();
    const rows = [];
    for (let i = values.length - 1; i >= 0; i--) {
      const r = values[i];
      const timeIso = r[0] instanceof Date ? r[0].toISOString() : String(r[0] || '');
      if (!Number.isNaN(sinceMs)) {
        const rowMs = Date.parse(timeIso);
        if (!Number.isNaN(rowMs) && rowMs < sinceMs) continue;
      }
      rows.push({
        row: i + 2,
        time: timeIso,
        rating: r[1] === '' || r[1] === null ? null : Number(r[1]),
        performance: String(r[2] || ''),
        confused: String(r[3] || ''),
        wish: String(r[4] || ''),
        contact: String(r[5] || ''),
        unit: String(r[6] || ''),
        page: String(r[7] || ''),
        device: String(r[8] || ''),
        screen: String(r[9] || ''),
        userAgent: String(r[10] || ''),
      });
      if (rows.length >= limit) break;
    }
    return jsonOut({ ok: true, total: values.length, returned: rows.length, headers: HEADERS, rows });
  } catch (err) {
    return jsonOut({ ok: false, error: String(err) });
  }
}
```

## Reading feedback with AI

### 1. Local CLI (for Antigravity, Claude Code, or terminal scripts)

Pull your Vercel Development environment variables once (into gitignored `.env.local`):

```bash
bunx vercel env pull .env.local --environment=development
```

Then read the latest responses as clean Markdown or structured JSON:

```bash
npm run feedback:read
npm run feedback:read -- --json
npm run feedback:read -- --limit=20 --since=2026-12-01
npm run feedback:read -- --via=api
```

By default, `feedback:read` calls your Apps Script `doGet` web app URL directly
(`--via=sheet`). Passing `--via=api` reads through `GET /api/feedback` on your
deployed ProcessX app (`--api-url=https://...` to target a preview or local dev server).

### 2. HTTP endpoint (`GET /api/feedback`)

`GET /api/feedback` requires `FEEDBACK_SHEET_SECRET` in the request header
(`Authorization: Bearer <FEEDBACK_SHEET_SECRET>` or `x-feedback-secret`; query-string
secrets are not accepted):

```bash
# Clean Markdown summary + responses
curl -H "Authorization: Bearer $FEEDBACK_SHEET_SECRET" \
  "https://processx-six.vercel.app/api/feedback?format=markdown&limit=25"

# Structured JSON (default)
curl -H "Authorization: Bearer $FEEDBACK_SHEET_SECRET" \
  "https://processx-six.vercel.app/api/feedback?limit=25&since=2026-12-01"
```

Until `FEEDBACK_SHEET_URL` is set, the in-app form shows a short error with a
"Send it on WhatsApp instead" link, so no feedback is lost.
