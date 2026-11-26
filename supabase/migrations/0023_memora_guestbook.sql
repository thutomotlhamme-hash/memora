-- Guests take part: messages of condolence for the family, and "I'll be there"
-- so the family knows roughly how many people to cater for.
--
-- Written and read only by the server (service role), which checks that the
-- memorial is public and that the family has the guestbook switched on. The
-- family can hide a message (it stays in their own list) or delete it.

create table if not exists public.memora_guestbook (
  id uuid primary key default gen_random_uuid(),
  case_id uuid not null references public.memora_cases(id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 80),
  message text not null default '' check (length(message) <= 800),
  attending boolean not null default false,
  party_size smallint not null default 1 check (party_size between 1 and 20),
  hidden boolean not null default false,
  created_at timestamptz not null default now(),
  check (attending or length(btrim(message)) > 0)
);
create index if not exists memora_guestbook_case_idx on public.memora_guestbook(case_id, created_at desc);
alter table public.memora_guestbook enable row level security;
revoke all privileges on public.memora_guestbook from anon, authenticated;

-- The family can switch each part off. Both start on.
alter table public.memora_cases
  add column if not exists guest_messages boolean not null default true,
  add column if not exists guest_rsvp boolean not null default true;
