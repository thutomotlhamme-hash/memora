-- Email codes: the only time Memora emails a code is to prove an address is
-- yours when you create an account, and when you've forgotten your password.
-- Everyday sign-in is your email and your own password (Supabase Auth).
-- Only a hash of each code is kept. Codes expire after 10 minutes, allow 5
-- tries and work once. Server-only table.

create table if not exists public.memora_email_codes (
  id uuid primary key default gen_random_uuid(),
  email text not null check (email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  purpose text not null check (purpose in ('signup', 'reset')),
  code_hash text not null,
  attempts int not null default 0,
  ip_hash text,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  used_at timestamptz
);
create index if not exists memora_email_codes_email_idx on public.memora_email_codes(email, created_at desc);
create index if not exists memora_email_codes_ip_idx on public.memora_email_codes(ip_hash, created_at desc);
alter table public.memora_email_codes enable row level security;
revoke all privileges on public.memora_email_codes from anon, authenticated;
