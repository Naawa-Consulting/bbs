-- 039 — Consideración y compra por touchpoint también con filtros demográficos.
--
-- La rama filtrada de bbs_touchpoint_rows_filtered (037) buscaba consideración y compra en
-- filas de respondent_facts con touchpoint, que no existen: solo la etapa 'touchpoints' trae
-- touchpoint. Resultado: con Género / NSE / Edad, esas métricas salían vacías.
--
-- Ahora se calculan igual que 038, pero solo con los respondentes del filtro:
--   consideration = de quienes (del filtro) recuerdan la marca en el touchpoint, % que la considera
--   purchase      = ídem, % que la compra
-- NULL si el estudio no mide esa etapa. El recall se calcula exactamente como antes (misma
-- base por (etapa, marca, touchpoint), mismo count distinct), así que no cambia.
--
-- La rama sin filtro no cambia: devuelve touchpoint_metrics, que 038 ya llenó.

create or replace function public.bbs_touchpoint_rows_filtered(
  p_study_ids text[], p_years int[], p_gender text[], p_nse text[],
  p_age_min double precision, p_age_max double precision,
  p_sector text default null, p_subsector text default null, p_category text default null,
  p_brands text[] default null
)
returns setof public.touchpoint_metrics
language plpgsql
stable
as $function$
declare
  v_has_demo boolean := (coalesce(array_length(p_gender,1),0) > 0
                      or coalesce(array_length(p_nse,1),0) > 0
                      or p_age_min is not null
                      or p_age_max is not null);
begin
  if not v_has_demo then
    return query
      select tm.*
      from public.touchpoint_metrics tm
      where (coalesce(array_length(p_study_ids,1),0) = 0 or tm.study_id = any(p_study_ids))
        and (coalesce(array_length(p_years,1),0) = 0
             or coalesce(tm.year, public.bbs_year_from_study(tm.study_id)) = any(p_years))
        and (p_sector is null or tm.sector = p_sector)
        and (p_subsector is null or tm.subsector = p_subsector)
        and (p_category is null or tm.category = p_category)
        and (coalesce(array_length(p_brands,1),0) = 0 or tm.brand = any(p_brands));
    return;
  end if;

  return query
  with estudios as (
    select distinct tm.study_id
    from public.touchpoint_metrics tm
    join public.study_catalog sc on sc.study_id = tm.study_id and sc.has_respondent_data
    where (coalesce(array_length(p_study_ids,1),0) = 0 or tm.study_id = any(p_study_ids))
      and (coalesce(array_length(p_years,1),0) = 0
           or coalesce(tm.year, public.bbs_year_from_study(tm.study_id)) = any(p_years))
      and (p_sector is null or tm.sector = p_sector)
      and (p_subsector is null or tm.subsector = p_subsector)
      and (p_category is null or tm.category = p_category)
  ),
  sel as (
    select rd.study_id, rd.respondent_no
    from public.respondent_demographics rd
    join estudios e on e.study_id = rd.study_id
    where (coalesce(array_length(p_gender,1),0) = 0 or rd.gender = any(p_gender))
      and (coalesce(array_length(p_nse,1),0) = 0 or rd.nse = any(p_nse))
      and (p_age_min is null or rd.age >= p_age_min)
      and (p_age_max is null or rd.age <= p_age_max)
  ),
  b as (
    select f.study_id, f.brand, f.touchpoint, f.respondent_no,
           coalesce(f.value, f.value_raw::int) as v
    from public.respondent_facts f
    join sel s on s.study_id = f.study_id and s.respondent_no = f.respondent_no
    where lower(f.stage) in ('touchpoints','awareness')
      and f.touchpoint is not null and btrim(f.touchpoint) <> ''
      and f.brand is not null and btrim(f.brand) <> ''
      and coalesce(f.value, f.value_raw::int) is not null
      and (coalesce(array_length(p_brands,1),0) = 0 or f.brand = any(p_brands))
  ),
  rec as (
    select b.study_id, b.brand, b.touchpoint,
           public.bbs_pct(count(distinct b.respondent_no) filter (where b.v = 1)::bigint,
                          count(distinct b.respondent_no)::bigint) as recall
    from b
    group by 1, 2, 3
  ),
  recuerda as (
    select distinct study_id, brand, touchpoint, respondent_no from b where v = 1
  ),
  etapa as (
    select f.study_id, f.respondent_no, f.brand,
           bool_or(lower(f.stage) in ('consideration','brand_consideration')) as considera,
           bool_or(lower(f.stage) in ('purchase','brand_purchase')) as compra
    from public.respondent_facts f
    join sel s on s.study_id = f.study_id and s.respondent_no = f.respondent_no
    where lower(f.stage) in ('consideration','brand_consideration','purchase','brand_purchase')
      and f.brand is not null and btrim(f.brand) <> ''
      and coalesce(f.value, f.value_raw::int) = 1
    group by 1, 2, 3
  ),
  mide as (
    select f.study_id,
           bool_or(lower(f.stage) in ('consideration','brand_consideration')) as mide_consideracion,
           bool_or(lower(f.stage) in ('purchase','brand_purchase')) as mide_compra
    from public.respondent_facts f
    join estudios e on e.study_id = f.study_id
    where lower(f.stage) in ('consideration','brand_consideration','purchase','brand_purchase')
    group by 1
  ),
  cond as (
    select r.study_id, r.brand, r.touchpoint,
           count(*) as den,
           count(*) filter (where s.considera) as num_consideracion,
           count(*) filter (where s.compra) as num_compra
    from recuerda r
    left join etapa s using (study_id, respondent_no, brand)
    group by 1, 2, 3
  )
  select
    p.study_id, tm.study_name, tm.sector, tm.subsector, tm.category,
    p.brand, p.touchpoint,
    p.recall,
    case when coalesce(m.mide_consideracion, false) and c.den > 0
         then round((100.0 * c.num_consideracion / c.den)::numeric, 2)::double precision end,
    case when coalesce(m.mide_compra, false) and c.den > 0
         then round((100.0 * c.num_compra / c.den)::numeric, 2)::double precision end,
    tm.year, tm.created_at,
    tm.market_sector, tm.market_subsector, tm.market_category
  from rec p
  left join cond c on c.study_id = p.study_id and c.brand = p.brand and c.touchpoint = p.touchpoint
  left join mide m on m.study_id = p.study_id
  -- Igual que 037: solo combinaciones que el Push publicó en touchpoint_metrics.
  join public.touchpoint_metrics tm
    on tm.study_id = p.study_id and tm.brand = p.brand and tm.touchpoint = p.touchpoint;
end;
$function$;
