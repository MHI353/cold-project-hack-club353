alter table public.milk_entries
  add column if not exists entry_time time not null default '09:00';

alter table public.milk_entries
  add column if not exists entry_code text;

with numbered_entries as (
  select
    id,
    row_number() over (order by created_at, id) as sequence_number
  from public.milk_entries
  where entry_code is null
)
update public.milk_entries as entries
set entry_code =
  'MILK ' || entries.quantity::text || ' ltr ' ||
  lpad(numbered_entries.sequence_number::text, 4, '0')
from numbered_entries
where entries.id = numbered_entries.id;
