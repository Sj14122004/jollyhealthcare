-- JollyRx: let the commerce Worker move a storefront RFQ forward when the buyer acts on it
-- (for example, declining a quote closes the RFQ). Uses the same key as log_rfq_from_api.
-- The RFQ is found by the "Ref <id>" the Worker appends to its message. Never moves backwards.

create or replace function public.set_rfq_status_from_api(p_key text, p_ref text, p_status text)
returns bigint
language plpgsql security definer set search_path = '' as $$
declare
  v_order text[] := array['New', 'Contacted', 'Quoted', 'Closed'];
  v_id bigint;
  v_status text;
begin
  if not exists (select 1 from private.api_keys k
                 where k.name = 'commerce-worker'
                   and k.key_hash = encode(sha256(convert_to(coalesce(p_key, ''), 'UTF8')), 'hex')) then
    raise exception 'invalid api key' using errcode = '28000';
  end if;
  if p_ref !~ '^RFQ-[A-Za-z0-9]+$' or not (p_status = any(v_order)) then
    raise exception 'invalid rfq status' using errcode = '22023';
  end if;
  select r.id, r.status into v_id, v_status from public.rfqs r
   where r.message like '%Ref ' || p_ref
   order by r.id desc limit 1;
  if v_id is null or array_position(v_order, v_status) >= array_position(v_order, p_status) then
    return null;
  end if;
  update public.rfqs set status = p_status where id = v_id;
  return v_id;
end $$;

revoke execute on function public.set_rfq_status_from_api(text, text, text) from public, authenticated;
grant execute on function public.set_rfq_status_from_api(text, text, text) to anon;
