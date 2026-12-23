-- 0062 · Seguridad de la base.
--
-- Qué cierra, en orden de gravedad:
--   1. Tener una sesión ya no basta: hay que estar en `comercial.equipo`. Antes las políticas
--      decían "cualquier autenticado puede todo", y el registro de Supabase estaba abierto.
--   2. Las conversaciones de Clara se podían leer con la llave pública (la que viaja en el
--      navegador). Ahora solo el equipo; los bots usan la llave de servicio y no cambian.
--   3. `asistente_consulta` permitía escalar de rol con set_config + query_to_xml.
--   4. Un contrato firmado no se puede alterar, ni por error ni a propósito.
--   5. Bitácora: quién cambió qué en dinero, contratos y clientes. Solo crece.
--   6. Límites de tamaño y tipo en los archivos.
--
-- Es segura de repetir. No borra ni modifica ningún dato. Incluye las columnas de la 0056 y
-- la 0057, que estaban pendientes: corriendo esta quedan todas.
--
-- Para dar acceso a alguien más: crearle el usuario en Supabase → Authentication y después
--   insert into comercial.equipo (user_id, nombre) select id, 'Nombre' from auth.users where email = '...';
-- Para quitárselo: delete from comercial.equipo where user_id = '...';

alter table comercial.quotes          add column if not exists welcome_letter_at timestamptz;
alter table comercial.client_payments add column if not exists proof_path text;

-- ---------------------------------------------------------------- 1. El equipo
create table if not exists comercial.equipo (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  nombre     text,
  created_at timestamptz not null default now()
);
alter table comercial.equipo enable row level security;
-- El equipo se ve entre sí (el historial dice quién); nadie se agrega desde la app.
revoke all on comercial.equipo from public, anon, authenticated;
grant select on comercial.equipo to authenticated;
grant select, insert, update, delete on comercial.equipo to service_role;

-- Quienes ya entran hoy. Solo la primera vez: repetir la migración no readmite a nadie.
insert into comercial.equipo (user_id, nombre)
select id, email from auth.users
where not exists (select 1 from comercial.equipo);

do $$ begin
  if not exists (select 1 from comercial.equipo) then
    raise exception 'No hay usuarios para sembrar el equipo: seguir dejaría a todos por fuera.';
  end if;
end $$;

create or replace function comercial.es_equipo() returns boolean
language sql stable security definer set search_path = ''
as $$ select exists (select 1 from comercial.equipo where user_id = (select auth.uid())) $$;
revoke all on function comercial.es_equipo() from public, anon;
grant execute on function comercial.es_equipo() to authenticated, service_role;

drop policy if exists equipo_lee on comercial.equipo;
create policy equipo_lee on comercial.equipo for select to authenticated using ((select comercial.es_equipo()));

-- Una política RESTRICTIVA se suma (con Y) a las que ya existen: no hay que reescribirlas, y
-- una política permisiva que alguien agregue mañana tampoco se salta esta.
do $$
declare t record;
begin
  for t in
    select n.nspname s, c.relname r
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where c.relkind in ('r', 'p')
      and ( (n.nspname = 'comercial' and c.relname <> 'equipo')
         or (n.nspname = 'public') )
  loop
    execute format('alter table %I.%I enable row level security', t.s, t.r);
    execute format('drop policy if exists solo_equipo on %I.%I', t.s, t.r);
    execute format('create policy solo_equipo on %I.%I as restrictive for all to authenticated using ((select comercial.es_equipo())) with check ((select comercial.es_equipo()))', t.s, t.r);
  end loop;
end $$;

-- ---------------------------------------------------------------- 2. La llave pública
drop policy if exists read_conversations   on public.conversations;
drop policy if exists update_conversations on public.conversations;
drop policy if exists read_messages        on public.messages;
drop policy if exists insert_messages      on public.messages;
drop policy if exists equipo_lee           on public.conversations;
drop policy if exists equipo_actualiza     on public.conversations;
drop policy if exists equipo_lee           on public.messages;
create policy equipo_lee       on public.conversations for select to authenticated using ((select comercial.es_equipo()));
create policy equipo_actualiza on public.conversations for update to authenticated using ((select comercial.es_equipo())) with check ((select comercial.es_equipo()));
create policy equipo_lee       on public.messages      for select to authenticated using ((select comercial.es_equipo()));

revoke all on all tables    in schema comercial from anon;
revoke all on all sequences in schema comercial from anon;
revoke all on all functions in schema comercial from public, anon;
revoke usage on schema comercial from anon;
revoke all on all tables    in schema public from anon;
revoke all on all sequences in schema public from anon;
alter default privileges for role postgres in schema public revoke all on tables    from anon;
alter default privileges for role postgres in schema public revoke all on sequences from anon;
alter default privileges for role postgres in schema public revoke execute on functions from anon, authenticated;
alter default privileges for role postgres in schema comercial revoke execute on functions from public;

-- TRUNCATE no pasa por RLS. Nadie lo usa desde la app.
revoke truncate, references, trigger on all tables in schema comercial from authenticated;
revoke truncate, references, trigger on all tables in schema public    from authenticated;

-- Los códigos de firma son cosa del servidor.
revoke all on comercial.contract_otps from authenticated;

grant execute on all functions in schema comercial to authenticated, service_role;

-- Funciones propias de `public` (no las de extensiones): fuera de la llave pública, con ruta de
-- búsqueda fija, y para el equipo solo las que usa el panel. El resto son de los bots.
do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure::text firma, p.proname, n.nspname, p.prosecdef, p.proconfig
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('public', 'comercial') and p.prokind = 'f'
      and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
  loop
    if f.nspname = 'public' then
      execute format('revoke all on function %s from public, anon, authenticated', f.firma);
      execute format('grant execute on function %s to service_role', f.firma);
      if f.proname = 'contenido_rescatar_trabajos' then
        execute format('grant execute on function %s to authenticated', f.firma);
      end if;
    end if;
    if f.proconfig is null then
      execute format('alter function %s set search_path = %s', f.firma,
        case f.nspname when 'comercial' then 'comercial, public, extensions, pg_temp' else 'public, extensions, pg_temp' end);
    end if;
  end loop;
end $$;

-- ---------------------------------------------------------------- 3. La consulta del asistente
create or replace function comercial.asistente_consulta(q text) returns jsonb
language plpgsql stable set search_path = comercial, public, pg_temp
as $function$
declare s text; r jsonb;
begin
  if auth.uid() is null or not comercial.es_equipo() then raise exception 'No autorizado'; end if;
  if current_setting('transaction_read_only') <> 'on' then
    raise exception 'asistente_consulta solo corre en una transacción de solo lectura';
  end if;
  s := regexp_replace(btrim(coalesce(q, '')), ';\s*$', '');
  if length(s) > 20000 then raise exception 'La consulta es demasiado larga'; end if;
  if s !~* '^(select|with)\s' then raise exception 'Solo se permiten consultas SELECT'; end if;
  if position(';' in s) > 0 then raise exception 'Una sola consulta, sin punto y coma en el medio'; end if;
  -- Red extra por nombre: lo que nunca tiene que salir aunque el RLS cambiara mañana.
  if s ~* '(baymax_|ig_tokens|ig_token|contract_otps|\mconfig\M|\mauth\M|\mvault\M|\mstorage\M|\mcron\M|\mnet\M|pg_read|pg_ls|pg_stat|pg_sleep|lo_|dblink)' then
    raise exception 'Esa tabla o función no está disponible para el asistente';
  end if;
  -- Funciones que cambian de rol o ejecutan SQL escrito en un texto: con ellas una consulta
  -- "de solo lectura" podía volverse service_role y leerlo todo. U&"..." escribe un nombre
  -- con códigos y se saltaría esta lista.
  if s ~* '(set_config|current_setting|_to_xml|u&\s*["'']|\mrole\M\s*(=|to)|pg_get_|has_\w+_privilege|\mexecute\M)' then
    raise exception 'Esa función no está disponible para el asistente';
  end if;
  execute format('select coalesce(jsonb_agg(t), ''[]''::jsonb) from (select * from (%s) _q limit 200) t', s) into r;
  return r;
end $function$;
revoke all on function comercial.asistente_consulta(text) from public, anon;
grant execute on function comercial.asistente_consulta(text) to authenticated, service_role;

-- El año del código, con la hora de Colombia: el 31 de diciembre a las 7 p. m. ya salían del
-- año siguiente.
create or replace function comercial.next_quote_code() returns text
language plpgsql set search_path = comercial, pg_temp
as $function$
declare
  yr int := extract(year from (now() at time zone 'America/Bogota'));
  existing_max int := 0;
  n int;
begin
  select coalesce(max(substring(code from '\d+$')::int), 0) into existing_max
    from comercial.quotes where code like format('CS-%s-%%', yr);
  insert into comercial.quote_codes(year, last_number) values (yr, existing_max + 1)
  on conflict (year) do update
    set last_number = greatest(comercial.quote_codes.last_number, existing_max) + 1
  returning last_number into n;
  return format('CS-%s-%s', yr, lpad(n::text, greatest(3, length(n::text)), '0'));
end $function$;
revoke all on function comercial.next_quote_code() from public, anon;
grant execute on function comercial.next_quote_code() to authenticated, service_role;

-- ---------------------------------------------------------------- 4. Lo firmado no se toca
create or replace function comercial.proteger_contrato_firmado() returns trigger
language plpgsql set search_path = comercial, pg_temp
as $$
begin
  if old.status = 'firmado' and (
       new.variables_json    is distinct from old.variables_json
    or new.payment_plan_json is distinct from old.payment_plan_json
    or new.travelers_json    is distinct from old.travelers_json
    or new.quote_id          is distinct from old.quote_id
    or new.kind              is distinct from old.kind
    or new.org_signer        is distinct from old.org_signer
    or new.signed_at         is distinct from old.signed_at
    or new.signer_name       is distinct from old.signer_name
    or new.signer_document   is distinct from old.signer_document
    or new.signer_email      is distinct from old.signer_email
    or new.signature_image   is distinct from old.signature_image
    or new.signer_ip         is distinct from old.signer_ip
    or new.consent_text      is distinct from old.consent_text
    or new.doc_hash          is distinct from old.doc_hash
    or new.signed_pdf_path   is distinct from old.signed_pdf_path
    or new.status not in ('firmado', 'anulado')
  ) then
    raise exception 'El contrato ya está firmado y no se puede modificar.' using errcode = 'check_violation';
  end if;
  return new;
end $$;
drop trigger if exists contracts_firmado on comercial.contracts;
create trigger contracts_firmado before update on comercial.contracts
  for each row execute function comercial.proteger_contrato_firmado();

create or replace function comercial.proteger_firma_parte() returns trigger
language plpgsql set search_path = comercial, pg_temp
as $$
begin
  if old.signed_at is not null and (
       new.signed_at       is distinct from old.signed_at
    or new.signer_name     is distinct from old.signer_name
    or new.signer_document is distinct from old.signer_document
    or new.signature_image is distinct from old.signature_image
    or new.signer_ip       is distinct from old.signer_ip
    or new.consent_text    is distinct from old.consent_text
    or new.contract_id     is distinct from old.contract_id
  ) then
    raise exception 'Esta firma ya está registrada y no se puede modificar.' using errcode = 'check_violation';
  end if;
  return new;
end $$;
drop trigger if exists contract_signers_firmado on comercial.contract_signers;
create trigger contract_signers_firmado before update on comercial.contract_signers
  for each row execute function comercial.proteger_firma_parte();

-- Los importes tienen sentido. NOT VALID: rige para lo nuevo sin revisar lo viejo.
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'client_payments_monto_positivo') then
    alter table comercial.client_payments add constraint client_payments_monto_positivo check (amount > 0 and (amount_eur is null or amount_eur > 0)) not valid;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'provider_payments_monto_positivo') then
    alter table comercial.provider_payments add constraint provider_payments_monto_positivo check (amount_eur > 0) not valid;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'quotes_personas_validas') then
    alter table comercial.quotes add constraint quotes_personas_validas check (people is null or people between 1 and 500) not valid;
  end if;
end $$;

-- ---------------------------------------------------------------- 5. Bitácora
create table if not exists comercial.bitacora (
  id       bigint generated always as identity primary key,
  cuando   timestamptz not null default now(),
  user_id  uuid,          -- null = lo hizo el servidor (web, firma del cliente, bots) o un script
  tabla    text not null,
  fila     text not null,
  quote_id uuid,
  accion   text not null check (accion in ('insert', 'update', 'delete')),
  antes    jsonb,
  despues  jsonb
);
create index if not exists bitacora_quote on comercial.bitacora (quote_id, cuando desc);
create index if not exists bitacora_cuando on comercial.bitacora (cuando desc);
alter table comercial.bitacora enable row level security;
revoke all on comercial.bitacora from public, anon, authenticated, service_role;
grant select on comercial.bitacora to authenticated, service_role;
drop policy if exists equipo_lee on comercial.bitacora;
create policy equipo_lee on comercial.bitacora for select to authenticated using ((select comercial.es_equipo()));

create or replace function comercial.anotar_cambio() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare a jsonb := '{}'; d jsonb := '{}'; f jsonb; k text;
begin
  if tg_op <> 'INSERT' then a := to_jsonb(old); end if;
  if tg_op <> 'DELETE' then d := to_jsonb(new); end if;
  f := case when tg_op = 'DELETE' then a else d end;
  if tg_op = 'UPDATE' then
    for k in select jsonb_object_keys(d) loop
      if a -> k is not distinct from d -> k then a := a - k; d := d - k; end if;
    end loop;
    if d - 'updated_at' = '{}'::jsonb then return null; end if;
  end if;
  -- Ni llaves de acceso ni imágenes pesadas: la bitácora no puede ser otra copia de lo sensible.
  a := a - array['updated_at', 'token', 'share_code', 'signature_image'];
  d := d - array['updated_at', 'token', 'share_code', 'signature_image'];
  select coalesce(jsonb_object_agg(e.key, case when length(e.value::text) > 4000 then to_jsonb('[' || length(e.value::text) || ' caracteres]') else e.value end), '{}') into a from jsonb_each(a) e;
  select coalesce(jsonb_object_agg(e.key, case when length(e.value::text) > 4000 then to_jsonb('[' || length(e.value::text) || ' caracteres]') else e.value end), '{}') into d from jsonb_each(d) e;
  insert into comercial.bitacora (user_id, tabla, fila, quote_id, accion, antes, despues)
  values (
    auth.uid(), tg_table_name, coalesce(f ->> 'id', f ->> 'key', f ->> 'user_id', '?'),
    case when tg_table_name = 'quotes' then (f ->> 'id')::uuid else nullif(f ->> 'quote_id', '')::uuid end,
    lower(tg_op),
    case when tg_op = 'INSERT' then null else a end,
    case when tg_op = 'DELETE' then null else d end
  );
  return null;
end $$;
revoke all on function comercial.anotar_cambio() from public, anon, authenticated;

do $$
declare t text;
begin
  foreach t in array array['quotes', 'quote_lines', 'client_payments', 'provider_payments', 'contracts',
                           'contract_signers', 'quote_travelers', 'clients', 'companies', 'pricing',
                           'optional_prices', 'bike_prices', 'settings', 'equipo'] loop
    execute format('drop trigger if exists bitacora on comercial.%I', t);
    execute format('create trigger bitacora after insert or update or delete on comercial.%I for each row execute function comercial.anotar_cambio()', t);
  end loop;
end $$;

-- ---------------------------------------------------------------- 6. Archivos
drop policy if exists solo_equipo on storage.objects;
create policy solo_equipo on storage.objects as restrictive for all to authenticated
  using ((bucket_id not like 'comercial-%' and bucket_id not like 'contenido-%') or (select comercial.es_equipo()))
  with check ((bucket_id not like 'comercial-%' and bucket_id not like 'contenido-%') or (select comercial.es_equipo()));

update storage.buckets b set file_size_limit = l.mb * 1024 * 1024, allowed_mime_types = l.tipos
from (values
  ('comercial-quotes',      20, array['application/pdf']),
  ('comercial-contracts',   20, array['application/pdf']),
  ('comercial-welcome',     20, array['application/pdf']),
  ('comercial-catalogs',    20, array['application/pdf']),
  ('comercial-hotels',      20, array['application/pdf']),
  ('comercial-receipts',    20, array['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/heic']),
  ('comercial-passports',   15, array['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif']),
  ('comercial-hotel-fotos', 10, array['image/jpeg', 'image/png', 'image/webp', 'image/heic']),
  ('comercial-docs',        25, null),
  ('contenido-fotos',       25, array['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif']),
  ('contenido-piezas',      50, array['image/jpeg', 'image/png', 'video/mp4'])
) as l(id, mb, tipos)
where b.id = l.id;

notify pgrst, 'reload schema';
