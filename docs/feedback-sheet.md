# Feedback to a Google Sheet

The in-app feedback form posts to `/api/feedback`, which appends one row per
response to a Google Sheet through a small Apps Script web app.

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

If you edit the script later, use **Deploy → Manage deployments → Edit → New version**
so the URL stays the same.

## Script

```js
const SECRET = 'change-me-to-a-long-random-phrase';
const HEADERS = ['Time', 'Rating', 'Performance', 'Confusing / stuck', 'Add next',
  'Contact', 'Unit', 'Page', 'Device', 'Screen', 'User agent'];

function doPost(e) {
  const out = (obj) => ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
  try {
    const d = JSON.parse(e.postData.contents);
    if (d.secret !== SECRET) return out({ ok: false, error: 'bad secret' });
    const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheets()[0];
    if (sheet.getLastRow() === 0) {
      sheet.appendRow(HEADERS);
      sheet.setFrozenRows(1);
      sheet.getRange(1, 1, 1, HEADERS.length).setFontWeight('bold');
    }
    sheet.appendRow([new Date(d.time), d.rating, d.performance, d.confused, d.wish,
      d.contact, d.unit, d.page, d.device, d.screen, d.userAgent]);
    return out({ ok: true });
  } catch (err) {
    return out({ ok: false, error: String(err) });
  }
}
```

Until both variables are set, the form shows a short error with a
"Send it on WhatsApp instead" link, so no feedback is lost.
