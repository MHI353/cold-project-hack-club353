alter table public.milk_entries
  add column if not exists removal_time timestamptz;
