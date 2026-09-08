-- 035 — Instantánea del modelo de imputación + helper de redondeo.
--
-- Piezas de apoyo para que las consultas filtradas por demográficos (036) puedan rellenar
-- una métrica cuando el filtro deja el segmento sin base suficiente para medirla —
-- comportamiento que replica el camino legacy, por decisión del usuario (2026-09-02).
--
-- Por qué una instantánea y no llamar al modelo: `bbs_rate_model_training_stats` (024) tarda
-- ~1.4 s, inviable por consulta. Su salida es diminuta (~230 filas en formato largo), así que
-- se materializa y las consultas la leen en microsegundos. La refresca el Push, DESPUÉS del
-- callback que actualiza `journey_metrics` — ver `_run_push_job` en app/routers/pipeline.py.
--
-- Formato largo (una fila por familia + métrica + bucket) en vez de ancho: el resolvedor de
-- la cascada categoría → subsector → sector → global queda en una sola consulta.
--
-- Métricas por familia, tal como las nombra analytics.py:
--   consideration: ca (consideración/awareness), pc (compra/consideración)
--   satisfaction : sp (satisfacción/compra),     sr (satisfacción/recomendación)
--   csat         : sc (brecha satisfacción−csat), cr (delta csat−recomendación)
--
-- Las constantes de negocio (año mínimo/inválido, categorías excluidas) siguen viviendo SOLO
-- en Python (analytics.py). La función de refresco las recibe como parámetros, igual que el
-- RPC de entrenamiento, para no duplicarlas en SQL.

-- Redondeo a 1 decimal con la misma regla que bbs_pct (032): la aritmética ocurre en float8
-- y el redondeo es al par, que es lo que hace Python. round(numeric,1) redondea hacia arriba
-- y desvía 0.1 en los empates.
--
-- Límite conocido: para un valor que sale de una cadena larga de operaciones en flotante y
-- cae exactamente en un empate, esto puede diferir 0.1 de Python, porque Python redondea
-- sobre la expansión decimal real del float (69.55 almacenado es 69.5499999…, y devuelve
-- 69.5) mientras que multiplicar por 10 pierde esa información. Postgres no expone la
-- expansión completa de un float8, así que no es alcanzable de forma razonable. Medido: 1
-- discrepancia en 588 valores comparados, sobre un valor de modelo, no una medición.
create or replace function public.bbs_round1(v double precision)
returns double precision
language sql
immutable
parallel safe
as $$
  select case when v is null then null else round(v * 10) / 10 end;
$$;

comment on function public.bbs_round1(double precision) is
  'Redondeo a 1 decimal replicando la aritmetica de Python (float64 + redondeo al par). Companero de bbs_pct. Ver supabase/sql/035.';

create table if not exists public.rate_model_snapshot (
  family           text not null,
  metric           text not null,
  level            text not null,
  market_sector    text,
  market_subsector text,
  market_category  text,
  rate             double precision,
  n                integer,
  computed_at      timestamptz not null default now()
);

create index if not exists idx_rate_model_snapshot_lookup
  on public.rate_model_snapshot (family, metric, level, market_sector, market_subsector, market_category);

alter table public.rate_model_snapshot enable row level security;

create or replace function public.bbs_refresh_rate_model_snapshot(
  p_min_year integer,
  p_invalid_year integer,
  p_max_year integer,
  p_excluded_market_categories text[]
)
returns integer
language plpgsql
as $$
declare
  v_model jsonb;
  v_rows integer;
begin
  v_model := public.bbs_rate_model_training_stats(
    p_min_year, p_invalid_year, p_max_year, p_excluded_market_categories);

  delete from public.rate_model_snapshot;

  insert into public.rate_model_snapshot
    (family, metric, level, market_sector, market_subsector, market_category, rate, n)
  select fam.key, m.metric, bucket->>'level',
         bucket->>'market_sector', bucket->>'market_subsector', bucket->>'market_category',
         (bucket->>m.rate_key)::double precision,
         (bucket->>m.n_key)::integer
  from jsonb_each(v_model) as fam(key, value),
       jsonb_array_elements(fam.value) as bucket,
       (values
          ('consideration','ca','r_ca','n_ca'),
          ('consideration','pc','r_pc','n_pc'),
          ('satisfaction','sp','r_sp','n_sp'),
          ('satisfaction','sr','r_sr','n_sr'),
          ('csat','sc','delta_sc','n_delta_sc'),
          ('csat','cr','delta_cr','n_delta_cr')
       ) as m(family, metric, rate_key, n_key)
  where jsonb_typeof(fam.value) = 'array'
    and m.family = fam.key
    and bucket ? m.rate_key;

  select count(*) into v_rows from public.rate_model_snapshot;
  return v_rows;
end;
$$;

-- Resolvedor de la cascada. Devuelve la tasa del bucket más específico que tenga al menos
-- p_min_n observaciones (15 en analytics.py, para las tres familias). Para
-- consideration/satisfaction la tasa debe ser > 0 porque se usa como multiplicador o divisor;
-- las de csat son brechas y pueden ser negativas, así que ahí no se exige signo.
create or replace function public.bbs_resolve_rate(
  p_family text, p_metric text,
  p_sector text, p_subsector text, p_category text,
  p_min_n integer default 15
)
returns table (rate double precision, level text)
language sql
stable
as $$
  select s.rate, s.level
  from public.rate_model_snapshot s
  where s.family = p_family
    and s.metric = p_metric
    and s.n >= p_min_n
    and s.rate is not null
    and (p_family = 'csat' or s.rate > 0)
    and (
      (s.level = 'category'  and s.market_sector = p_sector and s.market_subsector = p_subsector and s.market_category = p_category)
      or (s.level = 'subsector' and s.market_sector = p_sector and s.market_subsector = p_subsector)
      or (s.level = 'sector'    and s.market_sector = p_sector)
      or (s.level = 'global')
    )
  order by case s.level when 'category' then 1 when 'subsector' then 2 when 'sector' then 3 else 4 end
  limit 1;
$$;

comment on table public.rate_model_snapshot is
  'Tasas del modelo de imputacion en formato largo, aplanadas desde bbs_rate_model_training_stats. Las refresca el Push. Ver supabase/sql/035.';
