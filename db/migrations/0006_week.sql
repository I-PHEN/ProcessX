-- Phase 3 piece 4: the weekly loop. Every row belongs to one user and goes when the user is deleted.

-- A day that counts toward the weekly goal: Daily Predict saved, a shift of the day scored, or a
-- walkthrough finished, while signed in.
create table if not exists px_played_day (
  user_id text not null references "user" ("id") on delete cascade,
  day date not null,
  source text not null check (source in ('predict', 'shift', 'walkthrough')),
  primary key (user_id, day, source)
);
create index if not exists px_played_day_day_idx on px_played_day (day);

-- The goal each week was played against: fixed when the week's first day is played, and when the
-- student changes it during that week, so a new goal never rewrites past weeks.
create table if not exists px_week_goal (
  user_id text not null references "user" ("id") on delete cascade,
  week date not null,
  goal smallint not null check (goal in (1, 3, 5)),
  primary key (user_id, week)
);

-- The student's choices. No row means the defaults.
create table if not exists px_week_settings (
  user_id text primary key references "user" ("id") on delete cascade,
  goal smallint not null default 3 check (goal in (1, 3, 5)),
  goal_asked boolean not null default false,
  email_report boolean not null default true,
  push_streak boolean not null default true,
  push_alarm boolean not null default true,
  -- Plant clock ms of the last alarm a notification was sent for.
  alarm_seen_ms bigint not null default 0,
  updated_at timestamptz not null default now()
);

-- Devices with notifications switched on. An endpoint belongs to whoever subscribed it last.
create table if not exists px_push_sub (
  endpoint text primary key check (char_length(endpoint) <= 1000),
  user_id text not null references "user" ("id") on delete cascade,
  p256dh text not null check (char_length(p256dh) <= 200),
  auth text not null check (char_length(auth) <= 100),
  created_at timestamptz not null default now()
);
create index if not exists px_push_sub_user_idx on px_push_sub (user_id);

-- Notifications sent. The primary key is the cap: one a day per person.
create table if not exists px_push_log (
  user_id text not null references "user" ("id") on delete cascade,
  day date not null,
  kind text not null check (kind in ('streak', 'alarm')),
  sent_at timestamptz not null default now(),
  primary key (user_id, day)
);

-- The Monday report send log: claimed before sending, so a report never goes twice.
create table if not exists px_report_send (
  user_id text not null references "user" ("id") on delete cascade,
  week date not null,
  status text not null check (status in ('sending', 'sent', 'failed', 'skipped')),
  attempts smallint not null default 1,
  updated_at timestamptz not null default now(),
  primary key (user_id, week)
);
