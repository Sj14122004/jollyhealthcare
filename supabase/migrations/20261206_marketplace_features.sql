-- JollyRx marketplace features
-- Run once in Supabase > SQL Editor (safe to re-run).

-- ===== RFQ: extra buyer fields, timestamps, rate-limit fingerprint =====
alter table public.rfqs
  add column if not exists company text check (company is null or length(company) <= 120),
  add column if not exists message text check (message is null or length(message) <= 1000),
  add column if not exists ip_hash text,
  add column if not exists updated_at timestamptz not null default now();
create index if not exists rfqs_email_created_idx on public.rfqs (lower(email), created_at desc);
create index if not exists rfqs_ip_created_idx on public.rfqs (ip_hash, created_at desc);
create index if not exists rfqs_node_idx on public.rfqs (node);

-- Admin: read everything except the IP fingerprint; may only change status
revoke all on public.rfqs from authenticated;
grant select (id, node, buyer, company, email, qty, message, status, created_at, updated_at) on public.rfqs to authenticated;
grant update (status) on public.rfqs to authenticated;
grant delete on public.rfqs to authenticated;

-- Public may no longer insert directly: every RFQ goes through the submit-rfq Edge Function
-- (Turnstile check, MOQ check, rate limiting).
drop policy if exists "public submits rfq" on public.rfqs;
revoke all on public.rfqs from anon;

-- ===== RFQ history: created / status changes / admin notes =====
create table if not exists public.rfq_events (
  id bigint generated always as identity primary key,
  rfq_id bigint not null references public.rfqs(id) on delete cascade,
  kind text not null check (kind in ('created', 'status', 'note')),
  from_status text,
  to_status text,
  note text check (note is null or length(note) between 1 and 2000),
  actor text not null default coalesce(auth.jwt() ->> 'email', 'system'),
  created_at timestamptz not null default now()
);
create index if not exists rfq_events_rfq_idx on public.rfq_events (rfq_id, created_at);
alter table public.rfq_events enable row level security;
revoke all on public.rfq_events from anon, authenticated;
grant select on public.rfq_events to authenticated;
grant insert (rfq_id, kind, note) on public.rfq_events to authenticated;
drop policy if exists "admin reads rfq events" on public.rfq_events;
drop policy if exists "admin adds notes" on public.rfq_events;
create policy "admin reads rfq events" on public.rfq_events
  for select to authenticated using ((select public.is_admin()));
create policy "admin adds notes" on public.rfq_events
  for insert to authenticated with check ((select public.is_admin()) and kind = 'note');

create or replace function public.log_rfq_event()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    insert into public.rfq_events (rfq_id, kind, to_status, actor)
    values (new.id, 'created', new.status, 'storefront');
  elsif new.status is distinct from old.status then
    new.updated_at := now();
    insert into public.rfq_events (rfq_id, kind, from_status, to_status, actor)
    values (new.id, 'status', old.status, new.status, coalesce(auth.jwt() ->> 'email', 'system'));
  end if;
  return new;
end $$;
revoke execute on function public.log_rfq_event() from public, anon, authenticated;

drop trigger if exists rfqs_log_insert on public.rfqs;
drop trigger if exists rfqs_log_update on public.rfqs;
create trigger rfqs_log_insert after insert on public.rfqs for each row execute function public.log_rfq_event();
create trigger rfqs_log_update before update on public.rfqs for each row execute function public.log_rfq_event();

-- Backfill a 'created' event for RFQs that existed before history was tracked
insert into public.rfq_events (rfq_id, kind, to_status, actor, created_at)
select r.id, 'created', 'New', 'storefront', r.created_at from public.rfqs r
where not exists (select 1 from public.rfq_events e where e.rfq_id = r.id);

-- ===== Plant Vault: confidential columns only via an audited reveal =====
revoke select on public.plants from authenticated;
grant select (node, molecule, form, cert, moq, created_at) on public.plants to authenticated;

create table if not exists public.reveal_log (
  id bigint generated always as identity primary key,
  node text not null,
  actor text not null,
  context text not null default 'vault' check (context in ('vault', 'rfq')),
  created_at timestamptz not null default now()
);
create index if not exists reveal_log_created_idx on public.reveal_log (created_at desc);
alter table public.reveal_log enable row level security;
revoke all on public.reveal_log from anon, authenticated;
grant select on public.reveal_log to authenticated;
drop policy if exists "admin reads reveal log" on public.reveal_log;
create policy "admin reads reveal log" on public.reveal_log
  for select to authenticated using ((select public.is_admin()));

create or replace function public.reveal_plant(p_node text, p_context text default 'vault')
returns table (node text, name text, address text, license text)
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then
    raise exception 'Not authorised' using errcode = '42501';
  end if;
  if not exists (select 1 from public.plants p where p.node = p_node) then
    raise exception 'Unknown plant %', p_node using errcode = 'P0002';
  end if;
  insert into public.reveal_log (node, actor, context)
  values (p_node, auth.jwt() ->> 'email', case when p_context = 'rfq' then 'rfq' else 'vault' end);
  return query select p.node, p.name, p.address, p.license from public.plants p where p.node = p_node;
end $$;
revoke execute on function public.reveal_plant(text, text) from public, anon;
grant execute on function public.reveal_plant(text, text) to authenticated;

-- ===== Buyer matching: rank public catalog against a buyer's need =====
create or replace function public.match_plants(
  p_molecule text default null, p_qty integer default null,
  p_form text default null, p_cert text default null)
returns table (node text, molecule text, form text, cert text, moq integer, score integer, reasons text[])
language sql stable security invoker set search_path = '' as $$
  with s as (
    select p.node, p.molecule, p.form, p.cert, p.moq,
      case when coalesce(trim(p_molecule), '') = '' then 0
           when lower(p.molecule) = lower(trim(p_molecule)) then 50
           when p.molecule ilike '%' || trim(p_molecule) || '%' then 35 else 0 end as m,
      case when p_form is null or p_form = '' then 0 when p.form = p_form then 20 else 0 end as f,
      case when p_cert is null or p_cert = '' then 0 when p.cert = p_cert then 20 else 0 end as c,
      case when p_qty is null then 0 when p_qty >= p.moq then 10 else -10 end as q
    from public.plants p
  )
  select s.node, s.molecule, s.form, s.cert, s.moq, (s.m + s.f + s.c + s.q)::int,
    array_remove(array[
      case when s.m = 50 then 'Exact molecule' when s.m = 35 then 'Similar molecule' end,
      case when s.f > 0 then 'Dosage form' end,
      case when s.c > 0 then 'Certification' end,
      case when s.q > 0 then 'Meets MOQ' when s.q < 0 then 'Below MOQ' end
    ], null)
  from s
  where coalesce(trim(p_molecule), '') = '' or s.m > 0
  order by 6 desc, s.moq asc;
$$;
grant execute on function public.match_plants(text, integer, text, text) to anon, authenticated;

-- ===== Realtime: admins get new RFQs live (RLS still applies) =====
do $$ begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    create publication supabase_realtime;
  end if;
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'rfqs') then
    alter publication supabase_realtime add table public.rfqs;
  end if;
end $$;
