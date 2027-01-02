/** Everything ProcessX keeps about the signed-in person, as one JSON download. */
import { isPlaceholderEmail } from '@/lib/server/auth';
import { json, requireAccount } from '@/lib/server/accountRoute';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const ctx = await requireAccount(req);
  if (ctx instanceof Response) return ctx;
  const { db, user } = ctx;
  const [
    u,
    accounts,
    passkeys,
    sessions,
    progress,
    plants,
    days,
    living,
    shifts,
    predicts,
    played,
    weekGoals,
    weekSettings,
    pushDevices,
    pushSent,
    reports,
    feedback,
  ] = await Promise.all([
    db.query('select id, name, email, image, "createdAt" from "user" where id = $1', [user.id]),
    db.query('select "providerId", "createdAt" from account where "userId" = $1 order by "createdAt"', [user.id]),
    db.query(
      'select name, "deviceType", "backedUp", "createdAt" from passkey where "userId" = $1 order by "createdAt"',
      [user.id],
    ),
    db.query(
      'select "createdAt", "expiresAt", "userAgent" from session where "userId" = $1 order by "createdAt"',
      [user.id],
    ),
    db.query('select data, updated_at from px_progress where user_id = $1', [user.id]),
    db.query(
      'select id, name, input, created_at, updated_at from px_saved_plant where user_id = $1 order by created_at',
      [user.id],
    ),
    db.query(`select to_char(day, 'YYYY-MM-DD') as day from px_active_day where user_id = $1 order by day`, [
      user.id,
    ]),
    db.query('select data, updated_at from px_living_plant where user_id = $1', [user.id]),
    db.query(
      `select to_char(day, 'YYYY-MM-DD') as day, shift_id, score from px_shift_score where user_id = $1 order by day`,
      [user.id],
    ),
    db.query(
      `select to_char(day, 'YYYY-MM-DD') as day, q_index, template_id, value, guess, truth, band, confidence, created_at from px_predict_result where user_id = $1 order by day, q_index`,
      [user.id],
    ),
    db.query(
      `select to_char(day, 'YYYY-MM-DD') as day, source from px_played_day where user_id = $1 order by day, source`,
      [user.id],
    ),
    db.query(`select to_char(week, 'YYYY-MM-DD') as week, goal from px_week_goal where user_id = $1 order by week`, [
      user.id,
    ]),
    db.query(
      'select goal, goal_asked, email_report, push_streak, push_alarm, updated_at from px_week_settings where user_id = $1',
      [user.id],
    ),
    // The push address itself works like a key, so only when each device was added is exported.
    db.query('select created_at from px_push_sub where user_id = $1 order by created_at', [user.id]),
    db.query(
      `select to_char(day, 'YYYY-MM-DD') as day, kind, sent_at from px_push_log where user_id = $1 order by day`,
      [user.id],
    ),
    db.query(
      `select to_char(week, 'YYYY-MM-DD') as week, status, attempts, updated_at from px_report_send where user_id = $1 order by week`,
      [user.id],
    ),
    db.query('select kind, lab, unit, after, answer, rating, message, contact, device, at from px_feedback where user_id = $1 order by at', [
      user.id,
    ]),
  ]);
  const me = u.rows[0];
  if (!me) return json({ error: 'Please sign in.' }, 401);
  const out = {
    exportedAt: new Date().toISOString(),
    about:
      'Everything ProcessX stores about you. Voice recordings are never stored. Sign-in secrets (tokens, passkey keys) are left out on purpose.',
    user: {
      id: me.id,
      name: me.name,
      email: isPlaceholderEmail(me.email) ? null : me.email,
      image: me.image,
      createdAt: me.createdAt,
    },
    signInMethods: accounts.rows.map((a) => ({
      method: a.providerId === 'credential' ? 'email' : a.providerId,
      addedAt: a.createdAt,
    })),
    passkeys: passkeys.rows,
    sessions: sessions.rows,
    progress: progress.rows[0] ?? null,
    savedPlants: plants.rows,
    activeDays: days.rows.map((d) => d.day),
    livingPlant: living.rows[0] ?? null,
    feedback: feedback.rows,
    shiftScores: shifts.rows,
    dailyPredict: predicts.rows,
    weeklyLoop: {
      playedDays: played.rows,
      weekGoals: weekGoals.rows,
      settings: weekSettings.rows[0] ?? null,
      notificationDevices: pushDevices.rows,
      notificationsSent: pushSent.rows,
      mondayReports: reports.rows,
    },
  };
  const day = new Date().toISOString().slice(0, 10);
  return new Response(JSON.stringify(out, null, 2), {
    status: 200,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Disposition': `attachment; filename="processx-my-data-${day}.json"`,
      'Cache-Control': 'no-store',
    },
  });
}
