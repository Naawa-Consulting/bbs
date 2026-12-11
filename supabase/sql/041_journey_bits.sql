-- 041 — Journey con filtros demográficos desde mapas de bits (B-001).
--
-- Sigue a 040. El cubo de Journey (respondent_journey_cube, ~25 MB, 210 k filas: con edad exacta
-- casi cada respondente es su propia celda) tardaba ~0.35 s con sus páginas en caché, pero ~2 s
-- cuando no lo estaban (la instancia tiene 224 MB de shared_buffers). Con cuatro peticiones de
-- Network a la vez eso pasaba el statement_timeout. Mismo arreglo que touchpoints en 040:
--
--   respondent_journey_bits: por (estudio, marca, grupo, valor) un mapa de bits con un bit por
--     respondente (posición de respondent_bit_index). Grupos:
--       aw / ad / co / pu  → valor de la etapa (0/1); la suma de todos los valores = «tiene dato».
--       sa / re            → valor de satisfacción / recomendación.
--       pusa / pure        → sa / re de quienes compraron (pu = 1), para CSAT y NPS sobre compradores.
--     El conteo filtrado es bit_count(mapa & filtro). Pesa ~1 MB.
--   respondent_bit_index ahora cubre todos los estudios con datos por respondente (antes solo los
--     que tienen touchpoints).
--
-- bbs_journey_rows_bits reemplaza a bbs_journey_rows_cube: de «crudo» en adelante es idéntica
-- (036/040). Se verificó fila por fila contra el cubo antes de cambiar bbs_journey_rows_filtered;
-- después se borró el cubo.
--
-- Recalcular después de cada Push: bbs_refresh_respondent_cubes (lo llama finalizePush).

create table if not exists public.respondent_journey_bits (
  study_id text not null,
  brand    text not null,
  g        text not null,
  v        integer not null,
  bits     bit varying not null
);
create index if not exists idx_respondent_journey_bits_study
  on public.respondent_journey_bits (study_id);
alter table public.respondent_journey_bits enable row level security;
revoke all on public.respondent_journey_bits from anon, authenticated;
grant all on public.respondent_journey_bits to service_role;

-- Índice de posiciones de un estudio (lo usan los mapas de touchpoints y de Journey).
create or replace function public.bbs_refresh_bit_index(p_study_ids text[])
returns integer
language plpgsql
volatile
security definer
set search_path = public
as $fn$
declare
  v_rows int;
begin
  delete from public.respondent_bit_index where study_id = any(p_study_ids);
  insert into public.respondent_bit_index (study_id, i, respondent_no, gender, nse, age)
  select rd.study_id,
         (row_number() over (partition by rd.study_id order by rd.respondent_no) - 1)::int,
         rd.respondent_no, rd.gender, rd.nse, rd.age
  from public.respondent_demographics rd
  where rd.study_id = any(p_study_ids);
  get diagnostics v_rows = row_count;
  return v_rows;
end;
$fn$;
revoke all on function public.bbs_refresh_bit_index(text[]) from public, anon, authenticated;
grant execute on function public.bbs_refresh_bit_index(text[]) to service_role;

-- Mapas de Journey de un estudio. Requiere respondent_bit_index al día. Misma definición de valor
-- por etapa que el cubo de 040 (y que 036).
create or replace function public.bbs_refresh_journey_bits(p_study_ids text[])
returns integer
language plpgsql
volatile
security definer
set search_path = public
set enable_nestloop = off
as $fn$
declare
  v_rows int;
begin
  delete from public.respondent_journey_bits where study_id = any(p_study_ids);

  insert into public.respondent_journey_bits (study_id, brand, g, v, bits)
  with b as (
    select f.study_id, f.brand, lower(f.stage) as stage, f.respondent_no,
           case when lower(f.stage) in ('satisfaction','recommendation')
                then f.value_raw::int else coalesce(f.value, f.value_raw::int) end as v
    from public.respondent_facts f
    where f.study_id = any(p_study_ids)
      and lower(f.stage) in ('awareness','ad_awareness','consideration','purchase',
                             'satisfaction','recommendation')
      and f.brand is not null and btrim(f.brand) <> ''
  ),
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
  pares as (
    select p.study_id, p.brand, x.i, kv.g, kv.v
    from persona p
    join public.respondent_bit_index x
      on x.study_id = p.study_id and x.respondent_no = p.respondent_no
    cross join lateral (values
      ('aw', p.aw_v), ('ad', p.ad_v), ('co', p.co_v), ('pu', p.pu_v),
      ('sa', p.sa_v), ('re', p.re_v),
      ('pusa', case when p.pu_v = 1 then p.sa_v end),
      ('pure', case when p.pu_v = 1 then p.re_v end)
    ) as kv(g, v)
    where kv.v is not null
  ),
  ceros as (
    select study_id, repeat('0', count(*)::int)::varbit as z
    from public.respondent_bit_index
    where study_id = any(p_study_ids)
    group by study_id
  )
  select p.study_id, p.brand, p.g, p.v, bit_or(set_bit(c.z, p.i, 1))
  from pares p
  join ceros c on c.study_id = p.study_id
  group by p.study_id, p.brand, p.g, p.v;
  get diagnostics v_rows = row_count;
  return v_rows;
end;
$fn$;
revoke all on function public.bbs_refresh_journey_bits(text[]) from public, anon, authenticated;
grant execute on function public.bbs_refresh_journey_bits(text[]) to service_role;

-- Rama con filtro demográfico de bbs_journey_rows_filtered, leída de los mapas de bits.
create or replace function public.bbs_journey_rows_bits(
  p_study_ids text[], p_years integer[], p_gender text[], p_nse text[],
  p_age_min double precision, p_age_max double precision,
  p_sector text default null, p_subsector text default null, p_category text default null)
returns setof public.journey_metrics
language sql
stable
as $fn$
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
  pop as (
    select rd.study_id, count(*)::bigint as n
    from public.respondent_demographics rd
    join estudios e on e.study_id = rd.study_id
    where (coalesce(array_length(p_gender,1),0) = 0 or rd.gender = any(p_gender))
      and (coalesce(array_length(p_nse,1),0) = 0 or rd.nse = any(p_nse))
      and (p_age_min is null or rd.age >= p_age_min)
      and (p_age_max is null or rd.age <= p_age_max)
    group by rd.study_id
  ),
  filtro as (
    select x.study_id,
           string_agg(case when (coalesce(array_length(p_gender,1),0) = 0 or x.gender = any(p_gender))
                            and (coalesce(array_length(p_nse,1),0) = 0 or x.nse = any(p_nse))
                            and (p_age_min is null or x.age >= p_age_min)
                            and (p_age_max is null or x.age <= p_age_max)
                           then '1' else '0' end, '' order by x.i)::varbit as f
    from public.respondent_bit_index x
    join estudios e on e.study_id = x.study_id
    group by x.study_id
  ),
  kv as (
    select b.study_id, b.brand, b.g, b.v, bit_count(b.bits & f.f) as c
    from public.respondent_journey_bits b
    join filtro f on f.study_id = b.study_id
  ),
  scale as (
    select study_id, 'satisfaction'::text as stage, max(v) as max_v
    from kv where g = 'sa' and c > 0 group by study_id
    union all
    select study_id, 'recommendation'::text, max(v)
    from kv where g = 're' and c > 0 group by study_id
  ),
  n as (
    select p.study_id, p.brand,
      coalesce(sum(p.c) filter (where p.g = 'aw' and p.v = 1), 0)::bigint as aw_num,
      coalesce(sum(p.c) filter (where p.g = 'aw'), 0)::bigint as aw_den,
      coalesce(sum(p.c) filter (where p.g = 'ad' and p.v = 1), 0)::bigint as ad_num,
      coalesce(sum(p.c) filter (where p.g = 'ad'), 0)::bigint as ad_den,
      coalesce(sum(p.c) filter (where p.g = 'co' and p.v = 1), 0)::bigint as co_num,
      coalesce(sum(p.c) filter (where p.g = 'co'), 0)::bigint as co_den,
      coalesce(sum(p.c) filter (where p.g = 'pu' and p.v = 1), 0)::bigint as pu_num,
      coalesce(sum(p.c) filter (where p.g = 'pu'), 0)::bigint as pu_den,
      coalesce(sum(p.c) filter (where p.g = 'sa' and ((ss.max_v>=5 and p.v in (4,5)) or (ss.max_v<5 and p.v=1))), 0)::bigint as sa_num,
      coalesce(sum(p.c) filter (where p.g = 'sa' and ss.max_v>=5 and p.v in (1,2)), 0)::bigint as sa_bot,
      coalesce(sum(p.c) filter (where p.g = 'sa'), 0)::bigint as sa_den,
      coalesce(sum(p.c) filter (where p.g = 're' and ((rs.max_v>=9 and p.v in (9,10)) or (rs.max_v<9 and p.v=1))), 0)::bigint as re_num,
      coalesce(sum(p.c) filter (where p.g = 're' and ((rs.max_v>=9 and p.v between 0 and 6) or (rs.max_v<9 and p.v=0))), 0)::bigint as re_det,
      coalesce(sum(p.c) filter (where p.g = 're'), 0)::bigint as re_den,
      coalesce(sum(p.c) filter (where p.g = 'pu' and p.v = 1), 0)::bigint as pur_n,
      coalesce(sum(p.c) filter (where p.g = 'pusa' and ((ss.max_v>=5 and p.v in (4,5)) or (ss.max_v<5 and p.v=1))), 0)::bigint as top2,
      coalesce(sum(p.c) filter (where p.g = 'pusa' and ss.max_v>=5 and p.v in (1,2)), 0)::bigint as bot2,
      coalesce(sum(p.c) filter (where p.g = 'pure' and ((rs.max_v>=9 and p.v in (9,10)) or (rs.max_v<9 and p.v=1))), 0)::bigint as promo,
      coalesce(sum(p.c) filter (where p.g = 'pure' and ((rs.max_v>=9 and p.v between 0 and 6) or (rs.max_v<9 and p.v=0))), 0)::bigint as detr,
      max(ss.max_v) as sat_scale_max, max(rs.max_v) as rec_scale_max
    from kv p
    left join scale ss on ss.study_id=p.study_id and ss.stage='satisfaction'
    left join scale rs on rs.study_id=p.study_id and rs.stage='recommendation'
    group by p.study_id, p.brand
    -- Igual que el cubo: una marca entra solo si algún respondente filtrado tiene dato en alguna etapa.
    having coalesce(sum(p.c) filter (where p.g in ('aw','ad','co','pu','sa','re')), 0) > 0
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
  final as (
    select t.base_n,
           t.aw as c_aw, t.ad as c_ad, t.co as c_co, t.pu as c_pu,
           t.sa as c_sa, t.re as c_re, t.csat as c_csat, t.nps as c_nps,
           j.*,
           case when j.brand_awareness > 0 and t.aw is not null then t.aw / j.brand_awareness end as factor
    from techo t
    join public.journey_metrics j on j.study_id = t.study_id and j.brand = t.brand
  ),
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
$fn$;

-- Las páginas pasan a leer los mapas de bits.
create or replace function public.bbs_journey_rows_filtered(p_study_ids text[], p_years integer[], p_gender text[], p_nse text[], p_age_min double precision, p_age_max double precision, p_sector text default null, p_subsector text default null, p_category text default null)
returns setof public.journey_metrics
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
      select jm.*
      from public.journey_metrics jm
      where (coalesce(array_length(p_study_ids,1),0) = 0 or jm.study_id = any(p_study_ids))
        and (coalesce(array_length(p_years,1),0) = 0
             or coalesce(jm.year, public.bbs_year_from_study(jm.study_id)) = any(p_years));
    return;
  end if;

  return query
    select * from public.bbs_journey_rows_bits(p_study_ids, p_years, p_gender, p_nse,
      p_age_min, p_age_max, p_sector, p_subsector, p_category);
end;
$function$;

-- Recalculo tras un Push: índice + mapas de touchpoints, mapas de Journey y qué etapas mide.
create or replace function public.bbs_refresh_respondent_cubes(p_study_ids text[] default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
set enable_nestloop = off
as $fn$
declare
  v_ids text[];
  v_tp int;
  v_j int;
begin
  if coalesce(array_length(p_study_ids, 1), 0) = 0 then
    select array_agg(distinct study_id) into v_ids from public.respondent_demographics;
  else
    v_ids := p_study_ids;
  end if;

  -- Reconstruye respondent_bit_index de estos estudios y sus mapas de touchpoints.
  v_tp := public.bbs_refresh_touchpoint_bits(v_ids);
  v_j := public.bbs_refresh_journey_bits(v_ids);

  delete from public.respondent_study_measures where study_id = any(v_ids);
  insert into public.respondent_study_measures
  select f.study_id,
         bool_or(lower(f.stage) in ('consideration','brand_consideration')),
         bool_or(lower(f.stage) in ('purchase','brand_purchase'))
  from public.respondent_facts f
  where f.study_id = any(v_ids)
    and lower(f.stage) in ('consideration','brand_consideration','purchase','brand_purchase')
  group by 1;

  return jsonb_build_object('studies', coalesce(array_length(v_ids, 1), 0),
                            'touchpoint_bit_rows', v_tp, 'journey_bit_rows', v_j);
end;
$fn$;
revoke all on function public.bbs_refresh_respondent_cubes(text[]) from public, anon, authenticated;
grant execute on function public.bbs_refresh_respondent_cubes(text[]) to service_role;

-- El cubo de 040 queda sin uso.
drop function if exists public.bbs_journey_rows_cube(text[], integer[], text[], text[], double precision, double precision, text, text, text);
drop table if exists public.respondent_journey_cube;
