create table public.milk_entries (
  id uuid primary key default gen_random_uuid(),
  entry_date date not null,
  quantity numeric(10, 2) not null check (quantity > 0),
  entry_type text not null check (entry_type in ('Purchase', 'Usage', 'Opening stock')),
  note text not null default '',
  created_at timestamptz not null default now()
);

alter table public.milk_entries enable row level security;

-- Temporary MVP policies. Replace these with authenticated-user policies
-- before deploying or sharing the application publicly.
create policy "Allow anonymous read of milk entries"
  on public.milk_entries
  for select
  to anon
  using (true);

create policy "Allow anonymous insert of milk entries"
  on public.milk_entries
  for insert
  to anon
  with check (true);
