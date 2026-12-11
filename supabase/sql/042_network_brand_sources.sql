-- 042 — Fuentes de contexto por marca para /network, sin pedir la tabla completa (B-001).
--
-- La ruta /network pedía bbs_touchpoints_table_multi con limit_mode=all (~10 mil filas, ~4.7 MB de
-- JSON) solo para saber en qué estudio y taxonomía aparece cada marca. Con varias peticiones de
-- Network a la vez eran el doble de consultas pesadas y la base pasaba el statement_timeout.
--
-- Esta función devuelve solo las combinaciones distintas (marca, estudio, taxonomía), en el orden
-- en que aparecían por primera vez en esa tabla (recall desc nulls last, touchpoint, marca), para
-- que la ruta arme exactamente las mismas fuentes. Mismos filtros que la rama sin filtro
-- demográfico de bbs_touchpoints_table_multi (las fuentes no dependen de género/NSE/edad).

create or replace function public.bbs_network_brand_sources(query jsonb default '{}'::jsonb)
returns jsonb
language sql
stable
as $fn$
  with p as (
    select nullif(query->>'sector', '') as sector,
           nullif(query->>'subsector', '') as subsector,
           nullif(query->>'category', '') as category,
           public.bbs_csv_to_array(query->>'brands') as brands,
           public.bbs_csv_to_array(query->>'study_ids') as study_ids,
           array(select x::int from unnest(public.bbs_csv_to_array(query->>'years')) x
                 where x ~ '^[0-9]{4}$') as years
  ),
  filas as (
    select tm.brand, tm.study_id, tm.sector, tm.subsector, tm.category,
           tm.market_sector, tm.market_subsector, tm.market_category,
           row_number() over (order by tm.recall desc nulls last, tm.touchpoint asc, tm.brand asc) as pos
    from public.touchpoint_metrics tm, p
    where (coalesce(array_length(p.study_ids,1),0) = 0 or tm.study_id = any(p.study_ids))
      and (coalesce(array_length(p.years,1),0) = 0
           or coalesce(tm.year, public.bbs_year_from_study(tm.study_id)) = any(p.years))
      and (p.sector is null or tm.sector = p.sector)
      and (p.subsector is null or tm.subsector = p.subsector)
      and (p.category is null or tm.category = p.category)
      and (coalesce(array_length(p.brands,1),0) = 0 or tm.brand = any(p.brands))
  ),
  fuentes as (
    select brand, study_id, sector, subsector, category,
           market_sector, market_subsector, market_category, min(pos) as pos
    from filas
    group by 1, 2, 3, 4, 5, 6, 7, 8
  )
  select jsonb_build_object(
    'rows', coalesce(jsonb_agg(jsonb_build_object(
      'brand', brand, 'study_id', study_id, 'sector', sector, 'subsector', subsector,
      'category', category, 'market_sector', market_sector,
      'market_subsector', market_subsector, 'market_category', market_category) order by pos),
      '[]'::jsonb))
  from fuentes;
$fn$;
