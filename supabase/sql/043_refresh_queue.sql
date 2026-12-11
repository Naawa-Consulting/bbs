-- 043 — Recálculos del Push en segundo plano (B-025).
--
-- finalizePush (apps/web/src/app/api/data/push/_shared.ts) llamaba por PostgREST a
-- bbs_refresh_touchpoint_conditional y a bbs_refresh_respondent_cubes. PostgREST corta cada consulta
-- a los 8 s (statement_timeout del rol authenticator) y Vercel corta la ruta a los 30 s
-- (maxDuration), pero el estudio más grande tarda ~19 s solo en sus mapas y el recálculo
-- condicional llegó a 47 s: en estudios grandes fallaban y el estudio quedaba fuera de los filtros
-- demográficos.
--
-- Ahora finalizePush solo encola los estudios (bbs_enqueue_refresh, milisegundos) y un trabajo de
-- pg_cron procesa la cola cada minuto, sin esos límites. Cada estudio se confirma por
-- separado: si uno falla se registra en la cola (y en ingestion_job_logs si trae job_id) y se
-- reintenta hasta 3 veces; los demás siguen.
--
-- bbs_data_stamp(): sello que cambia al encolar y al terminar cada estudio. La caché de respuestas
-- del gateway (callSupabaseRpc) lo usa en su clave, así que lo calculado mientras un recálculo
-- estaba pendiente no se sigue sirviendo después.

create extension if not exists pg_cron with schema pg_catalog;
grant usage on schema cron to postgres;

create table if not exists public.bbs_refresh_queue (
  study_id     text primary key,
  job_id       uuid,
  requested_at timestamptz not null default now(),
  started_at   timestamptz,
  finished_at  timestamptz,
  attempts     integer not null default 0,
  last_error   text
);
alter table public.bbs_refresh_queue enable row level security;
revoke all on public.bbs_refresh_queue from anon, authenticated;
grant all on public.bbs_refresh_queue to service_role;

create or replace function public.bbs_enqueue_refresh(p_study_ids text[], p_job_id uuid default null)
returns integer
language sql
volatile
security definer
set search_path = public
as $fn$
  with ins as (
    insert into public.bbs_refresh_queue as q
      (study_id, job_id, requested_at, started_at, finished_at, attempts, last_error)
    select distinct s, p_job_id, now(), null::timestamptz, null::timestamptz, 0, null::text
    from unnest(p_study_ids) s
    where s is not null and btrim(s) <> ''
    on conflict (study_id) do update
      set job_id = excluded.job_id, requested_at = now(), started_at = null,
          finished_at = null, attempts = 0, last_error = null
    returning 1
  )
  select count(*)::int from ins;
$fn$;
revoke all on function public.bbs_enqueue_refresh(text[], uuid) from public, anon, authenticated;
grant execute on function public.bbs_enqueue_refresh(text[], uuid) to service_role;

-- Procesa el siguiente estudio de la cola; devuelve su study_id o null si no queda ninguno.
create or replace function public.bbs_refresh_next_study()
returns text
language plpgsql
volatile
security definer
set search_path = public
as $fn$
declare
  r record;
  v_err text;
  t1 timestamptz := clock_timestamp();
begin
  select * into r
  from public.bbs_refresh_queue
  where finished_at is null and attempts < 3
  order by requested_at
  limit 1
  for update skip locked;
  if not found then
    return null;
  end if;

  begin
    perform public.bbs_refresh_touchpoint_conditional(array[r.study_id]);
    perform public.bbs_refresh_respondent_cubes(array[r.study_id]);
    update public.bbs_refresh_queue
      set started_at = t1, finished_at = clock_timestamp(), attempts = attempts + 1, last_error = null
      where study_id = r.study_id;
    if r.job_id is not null then
      insert into public.ingestion_job_logs (job_id, level, message, context)
      values (r.job_id, 'info', 'Recálculo demográfico del estudio listo.',
              jsonb_build_object('study_id', r.study_id,
                                 'seconds', round(extract(epoch from clock_timestamp() - t1)::numeric, 1)));
    end if;
  exception when others then
    get stacked diagnostics v_err = message_text;
    update public.bbs_refresh_queue
      set started_at = t1, attempts = attempts + 1, last_error = v_err
      where study_id = r.study_id;
    if r.job_id is not null then
      insert into public.ingestion_job_logs (job_id, level, message, context)
      values (r.job_id, 'warn', 'No se pudo recalcular el estudio en segundo plano.',
              jsonb_build_object('study_id', r.study_id, 'error', v_err, 'attempt', r.attempts + 1));
    end if;
  end;
  return r.study_id;
end;
$fn$;
revoke all on function public.bbs_refresh_next_study() from public, anon, authenticated;

-- Lo que corre pg_cron: estudio por estudio, con COMMIT entre cada uno, hasta p_max_seconds.
-- Una sola corrida a la vez (candado de sesión).
create or replace procedure public.bbs_run_refresh_queue(p_max_seconds integer default 50)
language plpgsql
-- Sin cláusula SET: un procedimiento con SET no puede hacer COMMIT.
as $fn$
declare
  t0 timestamptz := clock_timestamp();
begin
  if not pg_try_advisory_lock(hashtext('bbs_refresh_queue')) then
    return;
  end if;
  loop
    exit when clock_timestamp() - t0 > make_interval(secs => p_max_seconds);
    exit when public.bbs_refresh_next_study() is null;
    commit;
  end loop;
  perform pg_advisory_unlock(hashtext('bbs_refresh_queue'));
end;
$fn$;
revoke all on procedure public.bbs_run_refresh_queue(integer) from public, anon, authenticated;

drop function if exists public.bbs_process_refresh_queue(integer);

create or replace function public.bbs_data_stamp()
returns text
language sql
stable
security definer
set search_path = public
as $fn$
  select coalesce(max(finished_at)::text, '0') || '|' ||
         count(*) filter (where finished_at is null and attempts < 3) || '|' ||
         coalesce(max(requested_at)::text, '0')
  from public.bbs_refresh_queue;
$fn$;
revoke all on function public.bbs_data_stamp() from public, anon, authenticated;
grant execute on function public.bbs_data_stamp() to service_role;

-- Cada minuto. El rol postgres no tiene statement_timeout; un solo CALL para que el COMMIT funcione.
select cron.schedule('bbs-refresh-queue', '* * * * *', $cron$call public.bbs_run_refresh_queue(50)$cron$);
