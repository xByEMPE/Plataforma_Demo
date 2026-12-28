-- Almacenamiento LOCAL de archivos: solo Docker, nunca nube.
-- En la nube lo hace Supabase Storage; aquí el gateway (gateway.mjs, /storage/v1) guarda los archivos en disco y
-- delega los PERMISOS en estas funciones, llamadas con el JWT de quien pide. Son SECURITY INVOKER: se aplica la RLS
-- de storage.objects (las políticas de cada bucket), igual que en la nube.
-- Aplicar: docker exec -i avances-norm-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f - < docker/local-db/api/02_storage_local.sql
--          y después: notify pgrst, 'reload schema';

-- Como en la nube: un nombre por bucket. Hace que dos subidas simultáneas del mismo archivo no dupliquen la fila.
create unique index if not exists objects_bucket_name_local_key on storage.objects (bucket_id, name);

-- Registra (o, con p_upsert, reemplaza los metadatos de) el objeto como la cuenta que llama: la RLS decide.
create or replace function public.storage_local_put(p_bucket text, p_name text, p_mime text, p_size bigint, p_upsert boolean default false)
returns uuid
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_id uuid;
  v_meta jsonb := jsonb_build_object('mimetype', p_mime, 'size', p_size, 'cacheControl', 'max-age=3600');
begin
  if (select auth.uid()) is null then
    raise exception 'new row violates row-level security policy' using errcode = '42501';
  end if;
  select o.id into v_id from storage.objects o where o.bucket_id = p_bucket and o.name = p_name;
  if found then
    if not coalesce(p_upsert, false) then
      raise exception 'The resource already exists' using errcode = '23505';
    end if;
    update storage.objects set metadata = v_meta, updated_at = now() where id = v_id;
    if not found then
      raise exception 'new row violates row-level security policy' using errcode = '42501';
    end if;
    return v_id;
  end if;
  insert into storage.objects (bucket_id, name, owner, metadata)
  values (p_bucket, p_name, (select auth.uid()), v_meta)
  returning id into v_id;
  return v_id;
end $$;

-- ¿La cuenta puede leer el objeto? (SELECT con su RLS)
create or replace function public.storage_local_can_read(p_bucket text, p_name text)
returns boolean
language sql
stable
security invoker
set search_path = public, pg_temp
as $$
  select exists (select 1 from storage.objects o where o.bucket_id = p_bucket and o.name = p_name);
$$;

-- Borra las filas que la RLS permite y devuelve los nombres realmente borrados (el gateway borra solo esos archivos).
create or replace function public.storage_local_delete(p_bucket text, p_names text[])
returns text[]
language sql
security invoker
set search_path = public, pg_temp
as $$
  with d as (
    delete from storage.objects o where o.bucket_id = p_bucket and o.name = any (p_names) returning o.name
  )
  select coalesce(array_agg(name), '{}'::text[]) from d;
$$;

revoke all on function public.storage_local_put(text, text, text, bigint, boolean) from public, anon;
revoke all on function public.storage_local_can_read(text, text) from public, anon;
revoke all on function public.storage_local_delete(text, text[]) from public, anon;
grant execute on function public.storage_local_put(text, text, text, bigint, boolean) to authenticated;
grant execute on function public.storage_local_can_read(text, text) to authenticated;
grant execute on function public.storage_local_delete(text, text[]) to authenticated;
