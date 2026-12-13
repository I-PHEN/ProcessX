-- Phase 2: the living plant and the shift of the day.

-- The one plant each person keeps running: tank farm state, plant inputs and its clock. The copy
-- written last (saved_at_ms, from the device) wins across devices.
create table if not exists px_living_plant (
  user_id text primary key references "user" ("id") on delete cascade,
  data jsonb not null,
  saved_at_ms bigint not null,
  updated_at timestamptz not null default now()
);

-- Best score per person per day on the shift of the day. Everyone gets the same shift on the same
-- UTC day, so these rows are what "how did I do against everyone" is counted from.
create table if not exists px_shift_score (
  user_id text not null references "user" ("id") on delete cascade,
  day date not null,
  shift_id text not null check (char_length(shift_id) between 1 and 40),
  score smallint not null check (score between 0 and 100),
  updated_at timestamptz not null default now(),
  primary key (user_id, day)
);
create index if not exists px_shift_score_day_idx on px_shift_score (day, score);
