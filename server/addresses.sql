-- Keep the original display text for old entries and existing clients.
alter table addresses
  add column if not exists city text,
  add column if not exists street text,
  add column if not exists house text,
  add column if not exists entrance text not null default '',
  add column if not exists floor text not null default '',
  add column if not exists intercom text not null default '',
  add column if not exists apartment text,
  add column if not exists is_primary boolean not null default false;

update addresses set is_primary = true
where id in (
  select min(id) from addresses group by user_id having not bool_or(is_primary)
);
create unique index if not exists addresses_one_primary
  on addresses(user_id) where is_primary;
