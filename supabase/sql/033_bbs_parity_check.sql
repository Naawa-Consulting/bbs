-- 033 — bbs_parity_check: arnés de verificación del cálculo a nivel respondiente.
--
-- Recalcula awareness / consideración / compra / satisfacción desde respondent_facts y las
-- compara contra journey_metrics, que es lo que la app publica hoy (calculado por el camino
-- legacy en Python). Sirvió para validar la carga de la fase 2 y vuelve a servir en la
-- fase 3, cuando los RPC empiecen a aplicar los filtros demográficos.
--
-- Qué excluye y por qué:
--  * Los valores imputados (`*_source = 'imputed'`). La imputación corre en Python DESPUÉS
--    de agregar, sobre un modelo cross-estudio; no se replica aquí ni debe hacerlo.
--  * Aplica el techo de awareness antes de comparar, igual que legacy: las etapas
--    posteriores se recortan al valor de awareness de esa marca.
--
-- Resultado de la corrida de validación (2026-09-02, los 51 estudios, 706 filas de marca):
-- 706/706 en awareness, 706/706 en compra, 536/536 en consideración comparable y 488/488 en
-- satisfacción comparable. Cero diferencias.
--
-- Uso: select * from public.bbs_parity_check();                    -- todo el corpus
--      select * from public.bbs_parity_check(array['estudio_x']);  -- por lote
-- Sobre el corpus completo de una sola vez puede exceder el límite de tiempo del editor;
-- conviene llamarla por lotes de ~9 estudios.

create or replace function public.bbs_parity_check(p_study_ids text[] default null)
returns table (
  filas_comparadas bigint,
  aw_iguales bigint,
  pu_iguales bigint,
  co_iguales bigint, co_comparables bigint,
  sa_iguales bigint, sa_comparables bigint
)
language sql
stable
as $$
  with base as (
    select f.study_id, f.brand, lower(f.stage) as stage, f.respondent_no,
           case when lower(f.stage) in ('satisfaction','recommendation')
                then f.value_raw::int else coalesce(f.value, f.value_raw::int) end as v
    from public.respondent_facts f
    where f.brand is not null and btrim(f.brand) <> ''
      and (p_study_ids is null or f.study_id = any(p_study_ids))
  ),
  pop as (select study_id, count(distinct respondent_no) as n from base group by study_id),
  scale as (select study_id, stage, max(v) as max_v from base where v is not null group by study_id, stage),
  nums as (
    select b.study_id, b.brand,
      count(distinct b.respondent_no) filter (where b.stage='awareness' and b.v=1) as aw_num,
      count(distinct b.respondent_no) filter (where b.stage='awareness') as aw_den,
      count(distinct b.respondent_no) filter (where b.stage='consideration' and b.v=1) as co_num,
      count(distinct b.respondent_no) filter (where b.stage='consideration') as co_den,
      count(distinct b.respondent_no) filter (where b.stage='purchase' and b.v=1) as pu_num,
      count(distinct b.respondent_no) filter (where b.stage='purchase') as pu_den,
      count(distinct b.respondent_no) filter (
        where b.stage='satisfaction' and ((ss.max_v>=5 and b.v in (4,5)) or (ss.max_v<5 and b.v=1))) as sa_num,
      count(distinct b.respondent_no) filter (where b.stage='satisfaction') as sa_den
    from base b
    left join scale ss on ss.study_id=b.study_id and ss.stage='satisfaction'
    where b.v is not null
    group by b.study_id, b.brand
  ),
  calc as (
    select n.study_id, n.brand,
      case when n.aw_den>0 then public.bbs_pct(n.aw_num, p.n) end as aw,
      case when n.co_den>0 then public.bbs_pct(n.co_num, p.n) end as co,
      case when n.pu_den>0 then public.bbs_pct(n.pu_num, p.n) end as pu,
      case when n.sa_den>0 then public.bbs_pct(n.sa_num, p.n) end as sa
    from nums n join pop p on p.study_id = n.study_id
  ),
  clamped as (
    select study_id, brand, aw,
           case when aw is not null and co > aw then aw else co end as co,
           case when aw is not null and pu > aw then aw else pu end as pu,
           case when aw is not null and sa > aw then aw else sa end as sa
    from calc
  )
  select
    count(*),
    count(*) filter (where c.aw is not distinct from j.brand_awareness),
    count(*) filter (where c.pu is not distinct from j.brand_purchase),
    count(*) filter (where j.brand_consideration_source is distinct from 'imputed'
                     and c.co is not distinct from j.brand_consideration),
    count(*) filter (where j.brand_consideration_source is distinct from 'imputed'),
    count(*) filter (where j.brand_satisfaction_source is distinct from 'imputed'
                     and c.sa is not distinct from j.brand_satisfaction),
    count(*) filter (where j.brand_satisfaction_source is distinct from 'imputed')
  from clamped c
  join public.journey_metrics j on j.study_id = c.study_id and j.brand = c.brand;
$$;

comment on function public.bbs_parity_check(text[]) is
  'Recalcula las metricas desde respondent_facts y las compara contra journey_metrics. Excluye los valores imputados, que se calculan en Python despues de la agregacion. Ver supabase/sql/033.';
