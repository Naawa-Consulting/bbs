-- 040 — Filtros demográficos rápidos: conteos precalculados por respondente (B-001).
--
-- NOTA: el cubo de Journey (respondent_journey_cube, bbs_journey_rows_cube) se reemplazó por mapas
-- de bits en 041 y ya no existe; bbs_refresh_respondent_cubes vigente es la de 041.
--
-- Problema: con cualquier filtro demográfico (género, NSE, edad), bbs_journey_rows_filtered y
-- bbs_touchpoint_rows_filtered recorrían respondent_facts (6.7 M filas) respondente por
-- respondente. Con 10 estudios tardaban ~8 s (Journey) y ~38 s (touchpoints); con todos los
-- estudios Network, Touchpoints y Tendencias pasaban el statement_timeout.
--
-- Solución: tablas precalculadas que guardan lo que esas funciones calculaban al vuelo, de forma
-- que filtrar por demografía sea combinar conteos y no recorrer respondent_facts. Las cifras son
-- idénticas a las de la versión anterior (verificado fila por fila en los 51 estudios, con varios
-- filtros, antes de reemplazarla). Con todos los estudios y un filtro: Touchpoints ~0.4 s,
-- Journey ~0.7 s, Tendencias ~0.5 s, Network ~3 s.
--
--   respondent_touchpoint_bits: por (estudio, marca, touchpoint), cuatro mapas de bits con un bit
--     por respondente (con dato / recuerda / recuerda y considera / recuerda y compra). La
--     consulta arma el mapa del filtro por estudio y cuenta con bit_count(mapa & filtro). Se
--     probó primero un cubo por celda (gender, nse, age): con edad exacta casi cada respondente es
--     su propia celda, pesaba 220 MB y tardaba 1–5 s; los mapas pesan ~2 MB y tardan ~70 ms.
--   respondent_bit_index: posición de cada respondente en los mapas, con su género/NSE/edad.
--   respondent_journey_cube: (estudio, marca, celda, valores por etapa) → respondentes. Se guardan
--     los valores (no solo conteos) porque la escala de satisfacción/recomendación se calcula
--     sobre los respondentes filtrados.
--   respondent_study_measures: si el estudio mide consideración / compra (no depende del filtro).
--
-- Cuándo recalcular: después de cada Push (el Push reescribe respondent_facts). finalizePush
-- (apps/web/src/app/api/data/push/_shared.ts) llama a bbs_refresh_respondent_cubes estudio por
-- estudio. Sin argumento recalcula todos (tarda minutos: mejor por lotes).
-- Si un estudio queda sin precalcular, sus cifras filtradas por demografía desaparecen (no se mezclan).

create table if not exists public.respondent_bit_index (
  study_id      text not null,
  i             integer not null,
  respondent_no integer not null,
  gender        text,
  nse           text,
  age           double precision,
  primary key (study_id, i)
);
create unique index if not exists ux_respondent_bit_index_respondent
  on public.respondent_bit_index (study_id, respondent_no);

create table if not exists public.respondent_touchpoint_bits (
  study_id    text not null,
  brand       text not null,
  touchpoint  text not null,
  b_resp      bit varying not null,
  b_recall    bit varying not null,
  b_recall_co bit varying not null,
  b_recall_pu bit varying not null
);
create index if not exists idx_respondent_touchpoint_bits_study
  on public.respondent_touchpoint_bits (study_id);

create table if not exists public.respondent_journey_cube (
  study_id  text not null,
  brand     text not null,
  gender    text,
  nse       text,
  age       double precision,
  aw_v      integer,
  ad_v      integer,
  co_v      integer,
  pu_v      integer,
  sa_v      integer,
  re_v      integer,
  n         integer not null
);
create index if not exists idx_respondent_journey_cube_study
  on public.respondent_journey_cube (study_id);

create table if not exists public.respondent_study_measures (
  study_id            text primary key,
  mide_consideracion  boolean not null,
  mide_compra         boolean not null
);

-- Igual que respondent_facts: RLS sin políticas, solo service_role (las RPC se llaman con esa llave).
alter table public.respondent_bit_index enable row level security;
alter table public.respondent_touchpoint_bits enable row level security;
alter table public.respondent_journey_cube enable row level security;
alter table public.respondent_study_measures enable row level security;
revoke all on public.respondent_bit_index from anon, authenticated;
revoke all on public.respondent_touchpoint_bits from anon, authenticated;
revoke all on public.respondent_journey_cube from anon, authenticated;
revoke all on public.respondent_study_measures from anon, authenticated;

-- Mapas de bits de touchpoints de un estudio. enable_nestloop=off: las tablas recién llenadas no
-- tienen estadísticas y el planificador elegía un nested loop cuadrático (minutos por estudio).
create or replace function public.bbs_refresh_touchpoint_bits(p_study_ids text[])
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
  delete from public.respondent_touchpoint_bits where study_id = any(p_study_ids);
  delete from public.respondent_bit_index where study_id = any(p_study_ids);

  insert into public.respondent_bit_index (study_id, i, respondent_no, gender, nse, age)
  select rd.study_id,
         (row_number() over (partition by rd.study_id order by rd.respondent_no) - 1)::int,
         rd.respondent_no, rd.gender, rd.nse, rd.age
  from public.respondent_demographics rd
  where rd.study_id = any(p_study_ids);

  -- Misma definición que la versión anterior de bbs_touchpoint_rows_filtered (037/039).
  insert into public.respondent_touchpoint_bits
  with f as (
    select f.study_id, f.respondent_no, f.brand, f.touchpoint, lower(f.stage) as st,
           coalesce(f.value, f.value_raw::int) as v
    from public.respondent_facts f
    where f.study_id = any(p_study_ids)
      and f.brand is not null and btrim(f.brand) <> ''
      and lower(f.stage) in ('touchpoints','awareness','consideration','brand_consideration',
                             'purchase','brand_purchase')
  ),
  tp as (
    select study_id, respondent_no, brand, touchpoint, bool_or(v = 1) as recuerda
    from f
    where st in ('touchpoints','awareness')
      and touchpoint is not null and btrim(touchpoint) <> ''
      and v is not null
    group by 1, 2, 3, 4
  ),
  etapa as (
    select study_id, respondent_no, brand,
           bool_or(st in ('consideration','brand_consideration')) as considera,
           bool_or(st in ('purchase','brand_purchase')) as compra
    from f
    where st in ('consideration','brand_consideration','purchase','brand_purchase') and v = 1
    group by 1, 2, 3
  ),
  ceros as (
    select study_id, repeat('0', count(*)::int)::varbit as z
    from public.respondent_bit_index
    where study_id = any(p_study_ids)
    group by study_id
  ),
  pos as (
    select t.study_id, t.brand, t.touchpoint, x.i, t.recuerda,
           coalesce(e.considera, false) as considera, coalesce(e.compra, false) as compra
    from tp t
    join public.respondent_bit_index x
      on x.study_id = t.study_id and x.respondent_no = t.respondent_no
    left join etapa e
      on e.study_id = t.study_id and e.brand = t.brand and e.respondent_no = t.respondent_no
  )
  select p.study_id, p.brand, p.touchpoint,
    bit_or(set_bit(c.z, p.i, 1)),
    bit_or(case when p.recuerda then set_bit(c.z, p.i, 1) else c.z end),
    bit_or(case when p.recuerda and p.considera then set_bit(c.z, p.i, 1) else c.z end),
    bit_or(case when p.recuerda and p.compra then set_bit(c.z, p.i, 1) else c.z end)
  from pos p
  join ceros c on c.study_id = p.study_id
  group by p.study_id, p.brand, p.touchpoint;
  get diagnostics v_rows = row_count;
  return v_rows;
end;
$fn$;
revoke all on function public.bbs_refresh_touchpoint_bits(text[]) from public, anon, authenticated;
grant execute on function public.bbs_refresh_touchpoint_bits(text[]) to service_role;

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

  v_tp := public.bbs_refresh_touchpoint_bits(v_ids);

  delete from public.respondent_journey_cube where study_id = any(v_ids);
  delete from public.respondent_study_measures where study_id = any(v_ids);

  -- Journey: misma definición de valor por etapa que bbs_journey_rows_filtered (036).
  insert into public.respondent_journey_cube
  with b as (
    select f.study_id, f.brand, lower(f.stage) as stage, f.respondent_no,
           case when lower(f.stage) in ('satisfaction','recommendation')
                then f.value_raw::int else coalesce(f.value, f.value_raw::int) end as v
    from public.respondent_facts f
    where f.study_id = any(v_ids)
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
  )
  select p.study_id, p.brand, rd.gender, rd.nse, rd.age,
         p.aw_v, p.ad_v, p.co_v, p.pu_v, p.sa_v, p.re_v, count(*)::int
  from persona p
  join public.respondent_demographics rd
    on rd.study_id = p.study_id and rd.respondent_no = p.respondent_no
  group by 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11;
  get diagnostics v_j = row_count;

  insert into public.respondent_study_measures
  select f.study_id,
         bool_or(lower(f.stage) in ('consideration','brand_consideration')),
         bool_or(lower(f.stage) in ('purchase','brand_purchase'))
  from public.respondent_facts f
  where f.study_id = any(v_ids)
    and lower(f.stage) in ('consideration','brand_consideration','purchase','brand_purchase')
  group by 1;

  return jsonb_build_object('studies', coalesce(array_length(v_ids, 1), 0),
                            'touchpoint_bit_rows', v_tp, 'journey_cube_rows', v_j);
end;
$fn$;

revoke all on function public.bbs_refresh_respondent_cubes(text[]) from public, anon, authenticated;
grant execute on function public.bbs_refresh_respondent_cubes(text[]) to service_role;

-- Rama con filtro demográfico de bbs_touchpoint_rows_filtered, leída de los mapas de bits.
create or replace function public.bbs_touchpoint_rows_bits(
  p_study_ids text[], p_years integer[], p_gender text[], p_nse text[],
  p_age_min double precision, p_age_max double precision,
  p_sector text default null, p_subsector text default null, p_category text default null,
  p_brands text[] default null)
returns setof public.touchpoint_metrics
language sql
stable
as $fn$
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
  cubo as (
    select b.study_id, b.brand, b.touchpoint,
           bit_count(b.b_resp & f.f) as n_resp,
           bit_count(b.b_recall & f.f) as n_recall,
           bit_count(b.b_recall_co & f.f) as n_co,
           bit_count(b.b_recall_pu & f.f) as n_pu
    from public.respondent_touchpoint_bits b
    join filtro f on f.study_id = b.study_id
    where (coalesce(array_length(p_brands,1),0) = 0 or b.brand = any(p_brands))
  )
  select
    p.study_id, tm.study_name, tm.sector, tm.subsector, tm.category,
    p.brand, p.touchpoint,
    public.bbs_pct(p.n_recall, p.n_resp),
    case when coalesce(m.mide_consideracion, false) and p.n_recall > 0
         then round((100.0 * p.n_co / p.n_recall)::numeric, 2)::double precision end,
    case when coalesce(m.mide_compra, false) and p.n_recall > 0
         then round((100.0 * p.n_pu / p.n_recall)::numeric, 2)::double precision end,
    tm.year, tm.created_at,
    tm.market_sector, tm.market_subsector, tm.market_category
  from cubo p
  left join public.respondent_study_measures m on m.study_id = p.study_id
  join public.touchpoint_metrics tm
    on tm.study_id = p.study_id and tm.brand = p.brand and tm.touchpoint = p.touchpoint
  where p.n_resp > 0;
$fn$;

-- Rama con filtro demográfico de bbs_journey_rows_filtered, leída del cubo. De «crudo» en
-- adelante es idéntica a la versión de 036.
create or replace function public.bbs_journey_rows_cube(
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
  cubo as (
    select c.*
    from public.respondent_journey_cube c
    join estudios e on e.study_id = c.study_id
    where (coalesce(array_length(p_gender,1),0) = 0 or c.gender = any(p_gender))
      and (coalesce(array_length(p_nse,1),0) = 0 or c.nse = any(p_nse))
      and (p_age_min is null or c.age >= p_age_min)
      and (p_age_max is null or c.age <= p_age_max)
  ),
  scale as (
    select study_id, 'satisfaction'::text as stage, max(sa_v) as max_v
    from cubo where sa_v is not null group by study_id
    union all
    select study_id, 'recommendation'::text, max(re_v)
    from cubo where re_v is not null group by study_id
  ),
  n as (
    select p.study_id, p.brand,
      coalesce(sum(p.n) filter (where p.aw_v = 1), 0)::bigint as aw_num,
      coalesce(sum(p.n) filter (where p.aw_v is not null), 0)::bigint as aw_den,
      coalesce(sum(p.n) filter (where p.ad_v = 1), 0)::bigint as ad_num,
      coalesce(sum(p.n) filter (where p.ad_v is not null), 0)::bigint as ad_den,
      coalesce(sum(p.n) filter (where p.co_v = 1), 0)::bigint as co_num,
      coalesce(sum(p.n) filter (where p.co_v is not null), 0)::bigint as co_den,
      coalesce(sum(p.n) filter (where p.pu_v = 1), 0)::bigint as pu_num,
      coalesce(sum(p.n) filter (where p.pu_v is not null), 0)::bigint as pu_den,
      coalesce(sum(p.n) filter (where p.sa_v is not null and ((ss.max_v>=5 and p.sa_v in (4,5)) or (ss.max_v<5 and p.sa_v=1))), 0)::bigint as sa_num,
      coalesce(sum(p.n) filter (where p.sa_v is not null and ss.max_v>=5 and p.sa_v in (1,2)), 0)::bigint as sa_bot,
      coalesce(sum(p.n) filter (where p.sa_v is not null), 0)::bigint as sa_den,
      coalesce(sum(p.n) filter (where p.re_v is not null and ((rs.max_v>=9 and p.re_v in (9,10)) or (rs.max_v<9 and p.re_v=1))), 0)::bigint as re_num,
      coalesce(sum(p.n) filter (where p.re_v is not null and ((rs.max_v>=9 and p.re_v between 0 and 6) or (rs.max_v<9 and p.re_v=0))), 0)::bigint as re_det,
      coalesce(sum(p.n) filter (where p.re_v is not null), 0)::bigint as re_den,
      coalesce(sum(p.n) filter (where p.pu_v = 1), 0)::bigint as pur_n,
      coalesce(sum(p.n) filter (where p.pu_v = 1 and ((ss.max_v>=5 and p.sa_v in (4,5)) or (ss.max_v<5 and p.sa_v=1))), 0)::bigint as top2,
      coalesce(sum(p.n) filter (where p.pu_v = 1 and ss.max_v>=5 and p.sa_v in (1,2)), 0)::bigint as bot2,
      coalesce(sum(p.n) filter (where p.pu_v = 1 and ((rs.max_v>=9 and p.re_v in (9,10)) or (rs.max_v<9 and p.re_v=1))), 0)::bigint as promo,
      coalesce(sum(p.n) filter (where p.pu_v = 1 and ((rs.max_v>=9 and p.re_v between 0 and 6) or (rs.max_v<9 and p.re_v=0))), 0)::bigint as detr,
      max(ss.max_v) as sat_scale_max, max(rs.max_v) as rec_scale_max
    from cubo p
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

-- Las funciones de siempre (las que llaman bbs_network, bbs_touchpoints_table_multi,
-- bbs_journey_table_multi y bbs_tracking_series) delegan la rama con filtro demográfico a los
-- cubos. La rama sin filtro no cambia.
create or replace function public.bbs_touchpoint_rows_filtered(p_study_ids text[], p_years integer[], p_gender text[], p_nse text[], p_age_min double precision, p_age_max double precision, p_sector text default null, p_subsector text default null, p_category text default null, p_brands text[] default null)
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
    select * from public.bbs_touchpoint_rows_bits(p_study_ids, p_years, p_gender, p_nse,
      p_age_min, p_age_max, p_sector, p_subsector, p_category, p_brands);
end;
$function$;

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
    select * from public.bbs_journey_rows_cube(p_study_ids, p_years, p_gender, p_nse,
      p_age_min, p_age_max, p_sector, p_subsector, p_category);
end;
$function$;
