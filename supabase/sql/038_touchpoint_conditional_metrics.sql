-- 038 — Consideración y compra por touchpoint en touchpoint_metrics.
--
-- Problema: touchpoint_metrics.consideration y .purchase estaban vacías en las 9,936 filas, así
-- que en Network (las cinco vistas) las métricas Consideración y Compra no mostraban nada. Los
-- datos por respondente no traen consideración ni compra por touchpoint, solo por marca.
--
-- Definición (la misma que usaba la API legacy, _build_conditional_metrics_by_touchpoint en
-- services/api/app/routers/network.py): condicional al recall en el touchpoint.
--   consideration(estudio, marca, tp) = de quienes recuerdan la marca en tp, % que la considera
--   purchase(estudio, marca, tp)      = de quienes recuerdan la marca en tp, % que la compra
-- Se guardan en porcentaje (0–100), igual que recall. Un estudio que no mide consideración
-- (o compra) queda en NULL, nunca en 0.
--
-- Ojo con las bases: la mediana del denominador es ~9 respondentes por (estudio, marca, tp).
--
-- Cuándo correrla: después de cada Push, porque el Push borra y reescribe touchpoint_metrics.
-- El callback del Push (apps/web/src/app/api/data/push/_shared.ts, finalizePush) la llama con
-- los estudios publicados. Sin argumento recalcula todos.

create or replace function public.bbs_refresh_touchpoint_conditional(p_study_ids text[] default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $fn$
declare
  v_updated int;
begin
  with estudios as (
    select distinct tm.study_id
    from public.touchpoint_metrics tm
    where coalesce(array_length(p_study_ids, 1), 0) = 0 or tm.study_id = any(p_study_ids)
  ),
  recall_tp as (
    select f.study_id, f.respondent_no, f.brand, f.touchpoint
    from public.respondent_facts f
    join estudios e on e.study_id = f.study_id
    where lower(f.stage) in ('touchpoints', 'awareness')
      and f.touchpoint is not null and btrim(f.touchpoint) <> ''
      and f.brand is not null and btrim(f.brand) <> ''
      and coalesce(f.value, f.value_raw::int) = 1
    group by 1, 2, 3, 4
  ),
  etapa as (
    select f.study_id, f.respondent_no, f.brand,
           bool_or(lower(f.stage) in ('consideration', 'brand_consideration')) as considera,
           bool_or(lower(f.stage) in ('purchase', 'brand_purchase')) as compra
    from public.respondent_facts f
    join estudios e on e.study_id = f.study_id
    where lower(f.stage) in ('consideration', 'brand_consideration', 'purchase', 'brand_purchase')
      and f.brand is not null and btrim(f.brand) <> ''
      and coalesce(f.value, f.value_raw::int) = 1
    group by 1, 2, 3
  ),
  -- Qué estudios miden cada etapa (con cualquier valor): sin la etapa, el resultado es NULL.
  mide as (
    select f.study_id,
           bool_or(lower(f.stage) in ('consideration', 'brand_consideration')) as mide_consideracion,
           bool_or(lower(f.stage) in ('purchase', 'brand_purchase')) as mide_compra
    from public.respondent_facts f
    join estudios e on e.study_id = f.study_id
    where lower(f.stage) in ('consideration', 'brand_consideration', 'purchase', 'brand_purchase')
    group by 1
  ),
  agg as (
    select r.study_id, r.brand, r.touchpoint,
           count(*) as den,
           count(*) filter (where s.considera) as num_consideracion,
           count(*) filter (where s.compra) as num_compra
    from recall_tp r
    left join etapa s using (study_id, respondent_no, brand)
    group by 1, 2, 3
  )
  update public.touchpoint_metrics tm
  set consideration = case when coalesce(m.mide_consideracion, false)
                           then round((100.0 * a.num_consideracion / a.den)::numeric, 2)::double precision end,
      purchase      = case when coalesce(m.mide_compra, false)
                           then round((100.0 * a.num_compra / a.den)::numeric, 2)::double precision end
  from agg a
  left join mide m on m.study_id = a.study_id
  where tm.study_id = a.study_id and tm.brand = a.brand and tm.touchpoint = a.touchpoint
    and a.den > 0;

  get diagnostics v_updated = row_count;
  return jsonb_build_object('updated_rows', v_updated, 'study_ids', p_study_ids);
end;
$fn$;

revoke all on function public.bbs_refresh_touchpoint_conditional(text[]) from public, anon, authenticated;
grant execute on function public.bbs_refresh_touchpoint_conditional(text[]) to service_role;

comment on function public.bbs_refresh_touchpoint_conditional(text[]) is
  'Llena touchpoint_metrics.consideration/purchase (condicionales al recall en el touchpoint, en %). Correr tras cada Push. Ver supabase/sql/038.';
