-- JollyRx: let the commerce Worker log storefront RFQs into the Plant Vault.
-- The Worker calls public.log_rfq_from_api() with a shared API key. Only the
-- SHA-256 of that key is stored here (in a schema the API cannot read).
-- Set or rotate the key with:
--   insert into private.api_keys (name, key_hash)
--   values ('commerce-worker', encode(sha256(convert_to('<KEY>', 'UTF8')), 'hex'))
--   on conflict (name) do update set key_hash = excluded.key_hash;

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

create table if not exists private.api_keys (
  name text primary key,
  key_hash text not null
);
revoke all on private.api_keys from public, anon, authenticated;

create or replace function public.log_rfq_from_api(
  p_key text, p_node text, p_buyer text, p_email text, p_qty integer,
  p_company text default null, p_message text default null)
returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_id bigint;
begin
  if not exists (select 1 from private.api_keys k
                 where k.name = 'commerce-worker'
                   and k.key_hash = encode(sha256(convert_to(coalesce(p_key, ''), 'UTF8')), 'hex')) then
    raise exception 'invalid api key' using errcode = '28000';
  end if;
  if not exists (select 1 from public.plants p where p.node = p_node) then
    raise exception 'unknown node %', p_node using errcode = '22023';
  end if;
  if coalesce(length(trim(p_buyer)), 0) = 0 or p_email !~ '^\S+@\S+\.\S+$' or coalesce(p_qty, 0) < 1 then
    raise exception 'invalid rfq' using errcode = '22023';
  end if;
  insert into public.rfqs (node, buyer, email, qty, company, message)
  values (p_node, left(trim(p_buyer), 100), left(lower(trim(p_email)), 200), p_qty,
          nullif(left(trim(coalesce(p_company, '')), 120), ''), nullif(left(trim(coalesce(p_message, '')), 1000), ''))
  returning id into v_id;
  return v_id;
end $$;

revoke execute on function public.log_rfq_from_api(text, text, text, text, integer, text, text) from public, authenticated;
grant execute on function public.log_rfq_from_api(text, text, text, text, integer, text, text) to anon;
