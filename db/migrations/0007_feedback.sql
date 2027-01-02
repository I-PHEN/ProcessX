-- ProcessX's own feedback, and the log that keeps the owner's weekly email to one a week.

-- 'moment' is the small question after a story or a Fix case; 'form' is "Send feedback". The id comes
-- from the browser, so sending twice never saves twice. A signed-in person's rows go with their account.
create table if not exists px_feedback (
  id uuid primary key,
  kind text not null check (kind in ('moment', 'form')),
  vid uuid not null,
  user_id text references "user" ("id") on delete cascade,
  lab text check (char_length(lab) <= 40),
  -- The tag of the page a form was sent from: "P-100", "Cover", "HOME".
  unit text check (char_length(unit) <= 40),
  page text check (char_length(page) <= 200),
  after text check (after in ('story', 'fix')),
  item text check (char_length(item) <= 60),
  answer text check (answer in ('yes', 'no')),
  rating smallint check (rating between 1 and 5),
  message text check (char_length(message) <= 2000),
  contact text check (char_length(contact) <= 120),
  device text check (device in ('phone', 'tablet', 'laptop')),
  at timestamptz not null default now()
);
create index if not exists px_feedback_at_idx on px_feedback (at desc);
create index if not exists px_feedback_user_idx on px_feedback (user_id) where user_id is not null;

-- Finds the owner's own visits, which the numbers leave out.
create index if not exists px_event_user_idx on px_event (user_id) where user_id is not null;

-- Claimed before sending, so the email never goes twice. The address is kept only as a hash.
create table if not exists px_owner_report (
  owner_hash text not null check (char_length(owner_hash) = 64),
  week date not null,
  status text not null check (status in ('sending', 'sent', 'failed')),
  attempts smallint not null default 1,
  updated_at timestamptz not null default now(),
  primary key (owner_hash, week)
);
