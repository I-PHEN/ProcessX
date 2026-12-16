-- Phase 3: our own visit counting, for the day-7 return gate. No addresses, no browser details.
create table if not exists px_event (
  id bigserial primary key,
  vid uuid not null,
  user_id text references "user" ("id") on delete set null,
  name text not null check (char_length(name) between 1 and 40),
  props jsonb,
  at timestamptz not null default now()
);
create index if not exists px_event_vid_at_idx on px_event (vid, at);
create index if not exists px_event_name_at_idx on px_event (name, at);
