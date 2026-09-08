-- 036 — Los filtros demográficos de la Scope Bar empiezan a filtrar de verdad en Journey.
--
-- Contexto: en modo `supabase` los filtros de género / NSE / edad no tenían sobre qué operar
-- porque journey_metrics está agregada a (estudio × marca). Con los datos a nivel persona ya
-- en Postgres (031), esta migración conecta el cálculo.
--
-- Diseño: `bbs_journey_rows_filtered` decide sola el camino, así que
-- `bbs_journey_table_multi` la usa como única fuente y no necesita ramas ni duplicar su
-- consulta.
--   * Sin filtro demográfico → devuelve journey_metrics tal cual (camino rápido de hoy).
--   * Con filtro             → calcula sobre respondent_facts.
-- El disparador son género/NSE/edad. Los años NO disparan el camino caro: se filtran a nivel
-- estudio en ambos casos, igual que hoy.
--
-- Reglas que replica de legacy (`_compute_table_rows_internal` en analytics.py):
--  * El denominador de las seis etapas es la POBLACIÓN del estudio filtrado, no la base de la
--    etapa. La base de la etapa solo actúa como compuerta: si es 0, la métrica es nula.
--  * Escalas inferidas por estudio y etapa: satisfacción top-2 = {4,5} si el máximo >= 5,
--    binaria = {1} si no. Promotores = {9,10} si el máximo >= 9. Detractores = [0,6].
--  * csat y nps van sobre los COMPRADORES de la marca, con base mínima de 10, y caen a la
--    base de la etapa si esa vía no alcanza.
--  * Techo de awareness: consideración, compra, satisfacción y recomendación se recortan al
--    awareness de esa marca.
--  * Se descartan las marcas sin ninguna señal positiva, igual que `_has_brand_signal`.
--  * NO se aplica el peso por encuestado: legacy tampoco lo hace (solo lo usa al promediar
--    entre marcas). Decisión explícita para no mover números históricos.
--  * Los porcentajes usan bbs_pct (032), que reproduce la aritmética de Python.
--
-- Imputación — dos casos distintos, ambos por decisión del usuario (2026-09-02):
--  1. La métrica ya venía IMPUTADA en journey_metrics (36 de 51 estudios tienen alguna; en
--     Discount Retail son las tres). Se toma el valor publicado y se reescala en la misma
--     proporción en que se movió el awareness medido al filtrar. Recalcular con el modelo
--     daría otro número, porque el modelo se reentrena con todo el corpus y se movió desde el
--     último push de ese estudio (verificado: ~0.5 puntos en Waldos). Reescalar preserva la
--     invariante que importa: quitar todos los filtros devuelve EXACTAMENTE el número que el
--     cliente ya vio.
--  2. La métrica estaba MEDIDA sin filtro, pero el filtro deja el segmento sin base suficiente
--     (caso real: 3 compradores de AIG Seguros entre hombres, y csat exige 10). Aquí sí se
--     rellena con el modelo, igual que legacy, usando la instantánea de tasas de 035. La
--     alternativa era dejar la celda vacía; el usuario eligió no ocultar nunca y avisar.
--
-- Un estudio sin has_respondent_data no participa: es el equivalente de `eligible=False` en
-- legacy, que descarta el estudio entero en vez de aportar números sin filtrar.
--
-- Notas de implementación, todas producto de medir y no de suponer:
--  * v1 calculaba csat/nps uniendo la CTE de hechos consigo misma. Postgres no indexa CTEs,
--    así que la recorría una vez por comprador (448 veces en un estudio de Waldos): 7.5 s. Se
--    reescribió pivotando a una fila por (estudio, marca, persona) — una sola pasada, 830 ms.
--    Con una fila por persona, count(*) filter equivale al count(distinct respondent) de
--    legacy, así que la equivalencia se conserva.
--  * v2 no aplicaba el filtro de taxonomía dentro de la función, así que una consulta por
--    categoría calculaba sobre los 6.7M de filas del corpus antes de recortar, y no
--    terminaba. Por eso la función recibe sector/subsector/categoría.
--  * v3 aplicaba el tope "consideración >= compra" también a los valores MEDIDOS. Ese tope
--    pertenece solo al estimador de imputación en legacy; aplicarlo a todo subía una
--    consideración medida de 1.4 a 1.7.
--
-- Verificación contra legacy (6 escenarios, 588 valores; ver BITACORA 2026-09-02):
--   495 idénticos · 92 diferencias esperadas por el caso 1 de imputación · 1 desviación de
--   0.1 por el límite de redondeo documentado en 035. Los tres escenarios sin imputación
--   (cerveza) dieron 70/70 cada uno, con bases idénticas.
-- Y sin filtro demográfico, los 7 casos de regresión de la Fase 0 devuelven exactamente los
-- mismos hashes que antes de todo este trabajo.

create or replace function public.bbs_journey_rows_filtered(
  p_study_ids text[], p_years int[], p_gender text[], p_nse text[],
  p_age_min double precision, p_age_max double precision,
  p_sector text default null, p_subsector text default null, p_category text default null
)
returns setof public.journey_metrics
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
      select jm.*
      from public.journey_metrics jm
      where (coalesce(array_length(p_study_ids,1),0) = 0 or jm.study_id = any(p_study_ids))
        and (coalesce(array_length(p_years,1),0) = 0
             or coalesce(jm.year, public.bbs_year_from_study(jm.study_id)) = any(p_years));
    return;
  end if;

  return query
  with estudios as (
    select distinct jm.study_id
    from public.journey_metrics jm
    join public.study_catalog sc on sc.study_id = jm.study_id and sc.has_respondent_data
    where (coalesce(array_length(p_study_ids,1),0) = 0 or jm.study_id = any(p_study_ids))
      and (coalesce(array_length(p_years,1),0) = 0
           or coalesce(jm.year, public.bbs_year_from_study(jm.study_id)) = any(p_years))
      and (p_sector is null or jm.sector = p_sector)
      and (p_subsector is null or jm.subsector = p_subsector)
      and (p_category is null or jm.category = p_category)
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
  pop as (select study_id, count(*)::bigint as n from sel group by study_id),
  b as (
    select f.study_id, f.brand, lower(f.stage) as stage, f.respondent_no,
           case when lower(f.stage) in ('satisfaction','recommendation')
                then f.value_raw::int else coalesce(f.value, f.value_raw::int) end as v
    from public.respondent_facts f
    join sel s on s.study_id = f.study_id and s.respondent_no = f.respondent_no
    -- Se excluye la etapa 'touchpoints': en los estudios que la tienen es el 83% del volumen
    -- (271,800 de 326,160 filas en dos olas de Waldos) y no aporta a ninguna metrica de
    -- Journey. Una persona que solo tuviera filas de touchpoint acabaria en `persona` con las
    -- seis columnas en NULL, no sumaria en ningun contador y quedaria descartada por la criba
    -- de senal, asi que excluirla no cambia el resultado. Medido: 2,567 ms -> 326 ms en esas
    -- dos olas con filtro de genero, y la paridad sin filtro sigue exacta (68/68).
    where lower(f.stage) in ('awareness','ad_awareness','consideration','purchase','satisfaction','recommendation')
      and f.brand is not null and btrim(f.brand) <> ''
  ),
  scale as (select study_id, stage, max(v) as max_v from b where v is not null group by study_id, stage),
  persona as (
    select study_id, brand, respondent_no,
      max(v) filter (where stage='awareness')      as aw_v,
      max(v) filter (where stage='ad_awareness')   as ad_v,
      max(v) filter (where stage='consideration')  as co_v,
      max(v) filter (where stage='purchase')       as pu_v,
      max(v) filter (where stage='satisfaction')   as sa_v,
      max(v) filter (where stage='recommendation') as re_v
    from b where v is not null
    group by study_id, brand, respondent_no
  ),
  n as (
    select p.study_id, p.brand,
      count(*) filter (where p.aw_v = 1)::bigint as aw_num,
      count(*) filter (where p.aw_v is not null)::bigint as aw_den,
      count(*) filter (where p.ad_v = 1)::bigint as ad_num,
      count(*) filter (where p.ad_v is not null)::bigint as ad_den,
      count(*) filter (where p.co_v = 1)::bigint as co_num,
      count(*) filter (where p.co_v is not null)::bigint as co_den,
      count(*) filter (where p.pu_v = 1)::bigint as pu_num,
      count(*) filter (where p.pu_v is not null)::bigint as pu_den,
      count(*) filter (where p.sa_v is not null and ((ss.max_v>=5 and p.sa_v in (4,5)) or (ss.max_v<5 and p.sa_v=1)))::bigint as sa_num,
      count(*) filter (where p.sa_v is not null and ss.max_v>=5 and p.sa_v in (1,2))::bigint as sa_bot,
      count(*) filter (where p.sa_v is not null)::bigint as sa_den,
      count(*) filter (where p.re_v is not null and ((rs.max_v>=9 and p.re_v in (9,10)) or (rs.max_v<9 and p.re_v=1)))::bigint as re_num,
      count(*) filter (where p.re_v is not null and ((rs.max_v>=9 and p.re_v between 0 and 6) or (rs.max_v<9 and p.re_v=0)))::bigint as re_det,
      count(*) filter (where p.re_v is not null)::bigint as re_den,
      count(*) filter (where p.pu_v = 1)::bigint as pur_n,
      count(*) filter (where p.pu_v = 1 and ((ss.max_v>=5 and p.sa_v in (4,5)) or (ss.max_v<5 and p.sa_v=1)))::bigint as top2,
      count(*) filter (where p.pu_v = 1 and ss.max_v>=5 and p.sa_v in (1,2))::bigint as bot2,
      count(*) filter (where p.pu_v = 1 and ((rs.max_v>=9 and p.re_v in (9,10)) or (rs.max_v<9 and p.re_v=1)))::bigint as promo,
      count(*) filter (where p.pu_v = 1 and ((rs.max_v>=9 and p.re_v between 0 and 6) or (rs.max_v<9 and p.re_v=0)))::bigint as detr,
      max(ss.max_v) as sat_scale_max, max(rs.max_v) as rec_scale_max
    from persona p
    left join scale ss on ss.study_id=p.study_id and ss.stage='satisfaction'
    left join scale rs on rs.study_id=p.study_id and rs.stage='recommendation'
    group by p.study_id, p.brand
  ),
  crudo as (
    select n.study_id, n.brand, pop.n as base_n,
      case when n.aw_den>0 then public.bbs_pct(n.aw_num, pop.n) end as aw,
      case when n.ad_den>0 then public.bbs_pct(n.ad_num, pop.n) end as ad,
      case when n.co_den>0 then public.bbs_pct(n.co_num, pop.n) end as co,
      case when n.pu_den>0 then public.bbs_pct(n.pu_num, pop.n) end as pu,
      case when n.sa_den>0 then public.bbs_pct(n.sa_num, pop.n) end as sa,
      case when n.re_den>0 then public.bbs_pct(n.re_num, pop.n) end as re,
      coalesce(
        case when n.pur_n>=10 and n.sat_scale_max is not null then public.bbs_pct(n.top2-n.bot2, n.pur_n) end,
        case when n.sa_den>=10 then public.bbs_pct(n.sa_num-n.sa_bot, n.sa_den) end) as csat,
      coalesce(
        case when n.pur_n>=10 and n.rec_scale_max>=9 then public.bbs_pct(n.promo-n.detr, n.pur_n) end,
        case when n.re_den>=10 then public.bbs_pct(n.re_num-n.re_det, n.re_den) end) as nps
    from n join pop on pop.study_id=n.study_id
  ),
  techo as (
    select study_id, brand, base_n, aw, ad,
      case when aw is not null and co>aw then aw else co end as co,
      case when aw is not null and pu>aw then aw else pu end as pu,
      case when aw is not null and sa>aw then aw else sa end as sa,
      case when aw is not null and re>aw then aw else re end as re,
      csat, nps
    from crudo
  ),
  -- Las calculadas llevan prefijo c_: journey_metrics ya trae columnas con esos nombres
  -- (csat, nps, brand_awareness...) y el select final las dejaria ambiguas.
  final as (
    select t.base_n,
           t.aw as c_aw, t.ad as c_ad, t.co as c_co, t.pu as c_pu,
           t.sa as c_sa, t.re as c_re, t.csat as c_csat, t.nps as c_nps,
           j.*,
           case when j.brand_awareness > 0 and t.aw is not null then t.aw / j.brand_awareness end as factor
    from techo t
    join public.journey_metrics j on j.study_id = t.study_id and j.brand = t.brand
  ),
  -- Tasas del modelo por bucket de mercado presente en el resultado. Se resuelven una vez por
  -- bucket (no por fila): la cascada es la misma para todas las marcas del bucket.
  buckets as (
    select distinct market_sector ms, market_subsector mss, market_category mc from final
  ),
  tasas as (
    select bk.ms, bk.mss, bk.mc,
      (select rate from public.bbs_resolve_rate('consideration','ca', bk.ms, bk.mss, bk.mc)) r_ca,
      (select rate from public.bbs_resolve_rate('consideration','pc', bk.ms, bk.mss, bk.mc)) r_pc,
      (select rate from public.bbs_resolve_rate('satisfaction','sp', bk.ms, bk.mss, bk.mc))  r_sp,
      (select rate from public.bbs_resolve_rate('satisfaction','sr', bk.ms, bk.mss, bk.mc))  r_sr,
      (select rate from public.bbs_resolve_rate('csat','sc', bk.ms, bk.mss, bk.mc))          d_sc,
      (select rate from public.bbs_resolve_rate('csat','cr', bk.ms, bk.mss, bk.mc))          d_cr
    from buckets bk
  ),
  -- Consideración: medido → reescalado del publicado si era imputado → modelo.
  -- El orden de los clamps replica legacy: acotar a [0, awareness] y DESPUÉS elevar a por lo
  -- menos compra (ese último paso puede superar awareness, tal cual lo hace legacy).
  paso1 as (
    select f.*, t.r_ca, t.r_pc, t.r_sp, t.r_sr, t.d_sc, t.d_cr,
      case
        when f.c_co is not null then f.c_co
        when f.brand_consideration_source = 'imputed' and f.factor is not null
          then greatest(least(public.bbs_round1(f.brand_consideration * f.factor), f.c_aw),
                        coalesce(f.c_pu, -1e9::float8))
        else (
          select case when cands.k = 0 then null
                      else greatest(
                             least(greatest(public.bbs_round1(cands.s / cands.k), 0::float8), f.c_aw),
                             coalesce(f.c_pu, -1e9::float8)) end
          from (
            select coalesce(case when f.c_aw > 0 and t.r_ca is not null then f.c_aw * t.r_ca end, 0)
                 + coalesce(case when f.c_pu > 0 and t.r_pc > 0 then f.c_pu / t.r_pc end, 0) as s,
                   (case when f.c_aw > 0 and t.r_ca is not null then 1 else 0 end)
                 + (case when f.c_pu > 0 and t.r_pc > 0 then 1 else 0 end) as k
          ) cands
        )
      end as co_final
    from final f
    left join tasas t
      on t.ms is not distinct from f.market_sector
     and t.mss is not distinct from f.market_subsector
     and t.mc is not distinct from f.market_category
  ),
  paso2 as (
    select p.*,
      case
        when p.c_sa is not null then p.c_sa
        when p.brand_satisfaction_source = 'imputed' and p.factor is not null
          then least(public.bbs_round1(p.brand_satisfaction * p.factor), p.c_aw)
        else (
          select case when cands.k = 0 then null
                      else least(
                             greatest(
                               least(greatest(public.bbs_round1(cands.s / cands.k), 0::float8), 100::float8),
                               coalesce(p.c_re, -1e9::float8)),
                             coalesce(p.c_pu, 1e9::float8), coalesce(p.c_aw, 1e9::float8)) end
          from (
            select coalesce(case when p.c_pu > 0 and p.r_sp is not null then p.c_pu * p.r_sp end, 0)
                 + coalesce(case when p.c_re > 0 and p.r_sr is not null then p.c_re * p.r_sr end, 0) as s,
                   (case when p.c_pu > 0 and p.r_sp is not null then 1 else 0 end)
                 + (case when p.c_re > 0 and p.r_sr is not null then 1 else 0 end) as k
          ) cands
        )
      end as sa_final
    from paso1 p
  ),
  -- CSAT usa sa_final, que puede venir ya imputada: mismo encadenamiento que legacy, donde
  -- la imputación de csat corre después de la de satisfacción.
  paso3 as (
    select p.*,
      case
        when p.c_csat is not null then p.c_csat
        when p.csat_source = 'imputed' and p.factor is not null
          then public.bbs_round1(p.csat * p.factor)
        else (
          select case when cands.k = 0 then null
                      else public.bbs_round1(least(100::float8, greatest(-100::float8, cands.s / cands.k))) end
          from (
            select coalesce(case when p.sa_final is not null and p.d_sc is not null then p.sa_final - p.d_sc end, 0)
                 + coalesce(case when p.c_re is not null and p.d_cr is not null then p.c_re + p.d_cr end, 0) as s,
                   (case when p.sa_final is not null and p.d_sc is not null then 1 else 0 end)
                 + (case when p.c_re is not null and p.d_cr is not null then 1 else 0 end) as k
          ) cands
        )
      end as csat_final
    from paso2 p
  )
  select
    f.study_id, f.study_name, f.sector, f.subsector, f.category, f.brand,
    f.c_aw, f.c_ad, f.co_final, f.c_pu, f.sa_final, f.c_re, f.csat_final, f.c_nps,
    f.base_n::float8, f.base_n::float8,
    f.awareness_ceiling_applied, f.quality_flags, f.year, f.created_at,
    f.market_sector, f.market_subsector, f.market_category,
    f.brand_consideration_imputed,
    case when f.c_co is not null then 'observed'
         when f.co_final is not null then 'imputed' else 'none' end,
    f.brand_consideration_impute_level, f.brand_consideration_impute_version,
    f.brand_satisfaction_imputed,
    case when f.c_sa is not null then 'observed'
         when f.sa_final is not null then 'imputed' else 'none' end,
    f.brand_satisfaction_impute_level, f.brand_satisfaction_impute_version,
    f.csat_imputed,
    case when f.c_csat is not null then 'observed'
         when f.csat_final is not null then 'imputed' else 'none' end,
    f.csat_impute_level, f.csat_impute_version
  from paso3 f
  where coalesce(f.c_aw,0)>0 or coalesce(f.c_ad,0)>0 or coalesce(f.co_final,0)>0
     or coalesce(f.c_pu,0)>0 or coalesce(f.sa_final,0)>0 or coalesce(f.c_re,0)>0
     or coalesce(f.csat_final,0)>0 or coalesce(f.c_nps,0)>0;
end;
$fn$;

comment on function public.bbs_journey_rows_filtered(text[], int[], text[], text[], double precision, double precision, text, text, text) is
  'Filas de Journey para un scope, con o sin filtro demografico. Misma forma que journey_metrics. Ver supabase/sql/036.';

-- El RPC que consume la app. Cambia solo su origen de datos; response_mode, taxonomia,
-- marcas, orden y limite quedan como estaban. El filtro de taxonomia se pasa hacia abajo para
-- que la funcion recorte los estudios antes de tocar los datos a nivel persona; en
-- benchmark_global no se pasa, porque ese modo calcula el benchmark de todo el corpus a
-- proposito.
create or replace function public.bbs_journey_table_multi(
  query jsonb default '{}'::jsonb,
  payload jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
stable
as $function$
declare
  v_response_mode text := lower(coalesce(query->>'response_mode', 'full'));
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
  v_sort_by text := lower(coalesce(query->>'sort_by', 'brand_awareness'));
  v_sort_dir text := lower(coalesce(query->>'sort_dir', 'desc'));
  v_is_global boolean := (v_response_mode = 'benchmark_global');
begin
  return (
    with base as (
      select r.*, coalesce(r.year, public.bbs_year_from_study(r.study_id)) as y
      from public.bbs_journey_rows_filtered(
        v_study_ids, v_years, v_gender, v_nse, v_age_min, v_age_max,
        case when v_is_global then null else v_sector end,
        case when v_is_global then null else v_subsector end,
        case when v_is_global then null else v_category end) r
    ),
    selection_rows as (
      select *
      from base
      where (v_sector is null or sector = v_sector)
        and (v_subsector is null or subsector = v_subsector)
        and (v_category is null or category = v_category)
    ),
    full_rows as (
      select *
      from selection_rows
      where (coalesce(array_length(v_brands,1),0)=0 or brand = any(v_brands))
    ),
    global_out as (
      select * from base where v_is_global
    ),
    chosen as (
      select * from (
        select * from selection_rows where v_response_mode = 'benchmark_selection'
        union all
        select * from full_rows where v_response_mode not in ('benchmark_global','benchmark_selection')
      ) t
      order by
        case when v_sort_by='brand_awareness' and v_sort_dir='asc' then brand_awareness end asc nulls last,
        case when v_sort_by='brand_awareness' and v_sort_dir='desc' then brand_awareness end desc nulls last,
        case when v_sort_by='brand_consideration' and v_sort_dir='asc' then brand_consideration end asc nulls last,
        case when v_sort_by='brand_consideration' and v_sort_dir='desc' then brand_consideration end desc nulls last,
        case when v_sort_by='brand_purchase' and v_sort_dir='asc' then brand_purchase end asc nulls last,
        case when v_sort_by='brand_purchase' and v_sort_dir='desc' then brand_purchase end desc nulls last,
        brand asc
      limit case when v_limit_mode='top10' then 10 when v_limit_mode='top25' then 25 else 1000000 end
    )
    select jsonb_build_object(
      'rows', coalesce((select jsonb_agg(to_jsonb(chosen)) from chosen), '[]'::jsonb),
      'selection_rows', '[]'::jsonb,
      'global_rows', coalesce((select jsonb_agg(to_jsonb(global_out)) from global_out), '[]'::jsonb),
      'meta', jsonb_build_object(
        'source','supabase','warning',null,'response_mode',v_response_mode,
        'demographic_filter', (coalesce(array_length(v_gender,1),0) > 0
                            or coalesce(array_length(v_nse,1),0) > 0
                            or v_age_min is not null or v_age_max is not null))
    )
  );
end;
$function$;

-- Limpieza: la firma de 6 parametros quedo obsoleta al bajar el filtro de taxonomia.
drop function if exists public.bbs_journey_rows_filtered(text[], int[], text[], text[], double precision, double precision);
