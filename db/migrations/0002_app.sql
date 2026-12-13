-- ProcessX's own data. Every row belongs to one user and goes when the user is deleted.

-- Missions finished, tours seen and what Gibbs remembers, merged across every device.
create table if not exists px_progress (
  user_id text primary key references "user" ("id") on delete cascade,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

-- Named plant setups someone saved to come back to.
create table if not exists px_saved_plant (
  id text primary key,
  user_id text not null references "user" ("id") on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  input jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists px_saved_plant_user_idx on px_saved_plant (user_id, updated_at desc);

-- One row per day someone used ProcessX while signed in: the basis for weekly streaks.
create table if not exists px_active_day (
  user_id text not null references "user" ("id") on delete cascade,
  day date not null,
  primary key (user_id, day)
);
