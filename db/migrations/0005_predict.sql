-- Phase 3: Daily Predict results for signed-in students, graded by the server.
create table if not exists px_predict_result (
  user_id text not null references "user" ("id") on delete cascade,
  day date not null,
  q_index smallint not null check (q_index between 0 and 2),
  template_id text not null check (char_length(template_id) between 1 and 40),
  value real not null,
  guess real not null,
  truth real not null,
  band text not null check (band in ('green', 'yellow', 'red')),
  confidence text not null check (confidence in ('guess', 'fairly', 'very')),
  created_at timestamptz not null default now(),
  primary key (user_id, day, q_index)
);
create index if not exists px_predict_result_day_idx on px_predict_result (day);
