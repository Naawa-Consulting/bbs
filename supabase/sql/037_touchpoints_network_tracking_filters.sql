-- 037 — Los filtros demográficos llegan a las tres consultas restantes:
-- touchpoints, tracking y el grafo de Network.
--
-- Cierra lo que 036 empezó con Journey. Mismo diseño: una función que decide sola el camino
-- (sin filtro demográfico devuelve la tabla agregada tal cual; con filtro calcula sobre
-- respondent_facts), y los RPC la usan como única fuente.
--
-- Verificación (ver BITACORA 2026-09-02):
--  * Touchpoints, filtrado contra legacy: **4,620 de 4,620 valores idénticos** en 5 escenarios
--    (sin filtro, mujeres, NSE C+/C/C−, 25-39 años, y otra ola con hombres).
--  * Regresión sin filtro: touchpoints devuelve las 9,936 filas de la tabla, y tracking los
--    mismos hashes md5 que antes del cambio.
--  * Network sin filtro: se comprobó que la entrada es idéntica fila por fila (9,936/9,936 en
--    touchpoints, 275/275 promedios de journey, diferencia máxima 0). Su salida cambia de
--    hash solo porque `bbs_network` agrega sus arrays con `jsonb_agg` SIN `order by`, así que
--    el orden nunca fue determinista; el tamaño del texto y el contenido ordenado no cambian.
--    Los 4 bytes de diferencia en `pg_column_size` son artefacto de compresión del jsonb.

-- ---------------------------------------------------------------------------------------
-- Contraparte filtrada de touchpoint_metrics.
--
-- Diferencia importante respecto a Journey: aquí el denominador es la base de cada
-- (etapa, marca, touchpoint), NO la población del estudio. Así lo hace
-- _compute_touchpoint_rows_filtered en analytics.py.
--
-- Etapas que cuentan como touchpoint y a qué métrica mapean (TOUCHPOINT_STAGE_METRICS):
--   touchpoints, awareness              -> recall
--   consideration, brand_consideration  -> consideration
--   purchase, brand_purchase            -> purchase
-- En la práctica solo la etapa 'touchpoints' trae touchpoint poblado (30 estudios), pero se
-- replica el mapeo completo para no divergir si eso cambia.
--
-- El count(distinct respondent_no) NO es reemplazable por count(*): se verificó que hay 600
-- grupos con filas repetidas en dos olas de Waldos, y legacy usa distinct precisamente por
-- eso. Cambiarlo habría alterado esos grupos en silencio.
--
-- No hay imputación en esta familia: el modelo solo cubre consideración, satisfacción y csat
-- de Journey.
create or replace function public.bbs_touchpoint_rows_filtered(
  p_study_ids text[], p_years int[], p_gender text[], p_nse text[],
  p_age_min double precision, p_age_max double precision,
  p_sector text default null, p_subsector text default null, p_category text default null,
  p_brands text[] default null
)
returns setof public.touchpoint_metrics
language plpgsql
stable
as $fn$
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
    select f.study_id, f.brand, f.touchpoint, lower(f.stage) as stage, f.respondent_no,
           coalesce(f.value, f.value_raw::int) as v
    from public.respondent_facts f
    join sel s on s.study_id = f.study_id and s.respondent_no = f.respondent_no
    where lower(f.stage) in ('touchpoints','awareness','consideration','brand_consideration','purchase','brand_purchase')
      and f.touchpoint is not null and btrim(f.touchpoint) <> ''
      and f.brand is not null and btrim(f.brand) <> ''
      and coalesce(f.value, f.value_raw::int) is not null
      and (coalesce(array_length(p_brands,1),0) = 0 or f.brand = any(p_brands))
  ),
  por_metrica as (
    select b.study_id, b.brand, b.touchpoint,
           case lower(b.stage)
             when 'touchpoints' then 'recall'
             when 'awareness' then 'recall'
             when 'consideration' then 'consideration'
             when 'brand_consideration' then 'consideration'
             else 'purchase'
           end as metrica,
           count(distinct b.respondent_no) filter (where b.v = 1)::bigint as num,
           count(distinct b.respondent_no)::bigint as den
    from b
    group by b.study_id, b.brand, b.touchpoint, 4
  ),
  pivot as (
    select study_id, brand, touchpoint,
      max(case when metrica='recall'        then public.bbs_pct(num, den) end) as recall,
      max(case when metrica='consideration' then public.bbs_pct(num, den) end) as consideration,
      max(case when metrica='purchase'      then public.bbs_pct(num, den) end) as purchase
    from por_metrica
    group by study_id, brand, touchpoint
  )
  select
    p.study_id, tm.study_name, tm.sector, tm.subsector, tm.category,
    p.brand, p.touchpoint,
    p.recall, p.consideration, p.purchase,
    tm.year, tm.created_at,
    tm.market_sector, tm.market_subsector, tm.market_category
  from pivot p
  -- El join trae la taxonomia publicada de ese (estudio, marca, touchpoint). Si la
  -- combinacion no existe en touchpoint_metrics no se emite, igual que legacy no inventa
  -- filas que el Push no publico.
  join public.touchpoint_metrics tm
    on tm.study_id = p.study_id and tm.brand = p.brand and tm.touchpoint = p.touchpoint;
end;
$fn$;

comment on function public.bbs_touchpoint_rows_filtered(text[], int[], text[], text[], double precision, double precision, text, text, text, text[]) is
  'Filas de touchpoints para un scope, con o sin filtro demografico. Misma forma que touchpoint_metrics. Ver supabase/sql/037.';

-- ---------------------------------------------------------------------------------------
-- El RPC de touchpoints toma sus filas de la función. Los filtros de taxonomía y marcas se
-- pasan hacia abajo para que recorten los estudios antes de tocar los datos a nivel persona;
-- el orden y el límite se quedan aquí.
create or replace function public.bbs_touchpoints_table_multi(
  query jsonb default '{}'::jsonb,
  payload jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
stable
as $function$
declare
  v_sector text := nullif(coalesce(payload->>'sector', query->>'sector'), '');
  v_subsector text := nullif(coalesce(payload->>'subsector', query->>'subsector'), '');
  v_category text := nullif(coalesce(payload->>'category', query->>'category'), '');
  v_brands text[] := case
    when jsonb_typeof(payload->'brands') = 'array'
      then array(select jsonb_array_elements_text(payload->'brands'))
    else public.bbs_csv_to_array(query->>'brands')
  end;
  v_study_ids text[] := case
    when jsonb_typeof(payload->'study_ids') = 'array'
      then array(select jsonb_array_elements_text(payload->'study_ids'))
    else public.bbs_csv_to_array(query->>'study_ids')
  end;
  v_years int[] := case
    when jsonb_typeof(payload->'years') = 'array'
      then array(select (jsonb_array_elements_text(payload->'years'))::int)
    else array(select x::int from unnest(public.bbs_csv_to_array(query->>'years')) x where x ~ '^[0-9]{4}$')
  end;
  v_gender text[] := case
    when jsonb_typeof(payload->'gender') = 'array'
      then array(select jsonb_array_elements_text(payload->'gender'))
    else public.bbs_csv_to_array(query->>'gender')
  end;
  v_nse text[] := case
    when jsonb_typeof(payload->'nse') = 'array'
      then array(select jsonb_array_elements_text(payload->'nse'))
    else public.bbs_csv_to_array(query->>'nse')
  end;
  v_age_min double precision := nullif(coalesce(payload->>'age_min', query->>'age_min'), '')::double precision;
  v_age_max double precision := nullif(coalesce(payload->>'age_max', query->>'age_max'), '')::double precision;
  v_limit_mode text := lower(coalesce(query->>'limit_mode', 'all'));
  v_sort_by text := lower(coalesce(query->>'sort_by', 'recall'));
  v_sort_dir text := lower(coalesce(query->>'sort_dir', 'desc'));
begin
  return (
    with filtered as (
      select r.*, coalesce(r.year, public.bbs_year_from_study(r.study_id)) as y
      from public.bbs_touchpoint_rows_filtered(
        v_study_ids, v_years, v_gender, v_nse, v_age_min, v_age_max,
        v_sector, v_subsector, v_category, v_brands) r
    ),
    ordered as (
      select * from filtered
      order by
        case when v_sort_by='recall' and v_sort_dir='asc' then recall end asc nulls last,
        case when v_sort_by='recall' and v_sort_dir='desc' then recall end desc nulls last,
        case when v_sort_by='consideration' and v_sort_dir='asc' then consideration end asc nulls last,
        case when v_sort_by='consideration' and v_sort_dir='desc' then consideration end desc nulls last,
        case when v_sort_by='purchase' and v_sort_dir='asc' then purchase end asc nulls last,
        case when v_sort_by='purchase' and v_sort_dir='desc' then purchase end desc nulls last,
        touchpoint asc, brand asc
    ),
    limited as (
      select * from ordered
      limit case when v_limit_mode='top10' then 10 when v_limit_mode='top25' then 25 else 1000000 end
    )
    select jsonb_build_object(
      'rows', coalesce(jsonb_agg(to_jsonb(limited)), '[]'::jsonb),
      'meta', jsonb_build_object(
        'source','supabase','warning',null,
        'demographic_filter', (coalesce(array_length(v_gender,1),0) > 0
                            or coalesce(array_length(v_nse,1),0) > 0
                            or v_age_min is not null or v_age_max is not null))
    )
    from limited
  );
end;
$function$;

-- ---------------------------------------------------------------------------------------
-- bbs_network y bbs_tracking_series: se cablean transformando su definición VIVA en vez de
-- reescribir 20 KB de SQL a mano. Menos riesgo de erratas, y garantiza que lo único que
-- cambia es el origen de datos.
--
-- Por qué esta forma y no las definiciones completas: el DDL autoritativo de estas dos
-- funciones vive en la base, no en el repo — misma situación que documentó la migración 026.
-- El bloque es idempotente: si la función ya está cableada (menciona v_gender) se salta.
--
-- Los WHERE existentes de study_ids/años se dejan intactos: quedan redundantes con lo que ya
-- filtra la función, pero son correctos y no cambian el resultado.
do $outer$
declare
  v_decls text := '
  v_gender text[] := case
    when jsonb_typeof(payload->''gender'') = ''array'' then array(select jsonb_array_elements_text(payload->''gender''))
    else public.bbs_csv_to_array(query->>''gender'')
  end;
  v_nse text[] := case
    when jsonb_typeof(payload->''nse'') = ''array'' then array(select jsonb_array_elements_text(payload->''nse''))
    else public.bbs_csv_to_array(query->>''nse'')
  end;
  v_age_min double precision := nullif(coalesce(payload->>''age_min'', query->>''age_min''), '''')::double precision;
  v_age_max double precision := nullif(coalesce(payload->>''age_max'', query->>''age_max''), '''')::double precision;
begin';
  v_def text;
  v_name text;
begin
  foreach v_name in array array['bbs_network','bbs_tracking_series'] loop
    select pg_get_functiondef(p.oid) into v_def
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = v_name;

    if v_def is null then
      raise exception 'no encontre la funcion %', v_name;
    end if;

    if v_def like '%v_gender%' then
      raise notice '% ya estaba cableada, se salta', v_name;
      continue;
    end if;

    -- Solo la primera aparicion: es el begin del cuerpo, despues del bloque declare.
    v_def := regexp_replace(v_def, E'\nbegin', v_decls, '');
    v_def := regexp_replace(v_def, 'from public\.journey_metrics',
      'from public.bbs_journey_rows_filtered(v_study_ids, v_years, v_gender, v_nse, v_age_min, v_age_max, null, null, null)', 'gi');
    v_def := regexp_replace(v_def, 'from public\.touchpoint_metrics',
      'from public.bbs_touchpoint_rows_filtered(v_study_ids, v_years, v_gender, v_nse, v_age_min, v_age_max, null, null, null, null)', 'gi');

    if v_def ~* 'from public\.(journey|touchpoint)_metrics' then
      raise exception 'quedaron referencias directas en %', v_name;
    end if;

    execute v_def;
    raise notice 'cableada %', v_name;
  end loop;
end
$outer$;
