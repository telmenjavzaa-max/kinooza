-- Facebook/Messenger доторх хөтчөөс Chrome руу шилжихэд нэвтрэлтийг дагуулах (нэг удаагийн код, 5 минут)
create table if not exists public.session_handoff(
  code text primary key,
  user_id uuid not null references auth.users on delete cascade,
  refresh_token text not null,
  created_at timestamptz not null default now()
);
alter table public.session_handoff enable row level security; -- policy байхгүй: зөвхөн функцээр
revoke all on public.session_handoff from anon, authenticated;

create or replace function public.create_handoff(_rt text) returns text
language plpgsql security definer set search_path = public as $$
declare c text;
begin
  if auth.uid() is null or coalesce(length(_rt), 0) < 8 or length(_rt) > 400 then return null; end if;
  delete from public.session_handoff where created_at < now() - interval '10 minutes' or user_id = auth.uid();
  c := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  insert into public.session_handoff(code, user_id, refresh_token) values (c, auth.uid(), _rt);
  return c;
end $$;
revoke execute on function public.create_handoff(text) from public, anon;
grant execute on function public.create_handoff(text) to authenticated;

create or replace function public.redeem_handoff(_code text) returns text
language plpgsql security definer set search_path = public as $$
declare rt text;
begin
  delete from public.session_handoff where code = _code and created_at > now() - interval '5 minutes'
  returning refresh_token into rt;
  return rt;
end $$;
revoke execute on function public.redeem_handoff(text) from public;
grant execute on function public.redeem_handoff(text) to anon, authenticated;
