-- 031 — Datos a nivel respondiente en Postgres.
--
-- Por qué: journey_metrics/touchpoint_metrics están agregadas a (estudio × marca), sin
-- dimensión demográfica, así que los filtros de género/NSE/edad de la Scope Bar no pueden
-- aplicarse en modo `supabase` — hoy el gateway los envía y el RPC los ignora en silencio.
-- Ver BITACORA.md 2026-09-01 (cont. 9) y 2026-09-02.
--
-- Estas dos tablas replican en Postgres lo que el camino `legacy` lee de parquet:
--   warehouse/raw/study_id=*/respondents.parquet   -> respondent_demographics
--   warehouse/curated/study_id=*/fact_journey.parquet -> respondent_facts
--
-- Decisiones de diseño:
--  * `nse` guarda la etiqueta CRUDA del estudio ("AB", "A/B", "C+", ...), no una normalizada.
--    Es lo mismo que compara legacy, y la expansión de grupos (AB -> AB/A/B, C -> C+/C/C-,
--    DE -> D+/D/DE/E) ya la hace la capa de Next antes de llegar aquí. Guardar el crudo es
--    lo que garantiza paridad exacta; normalizar aquí introduciría divergencia.
--  * `gender` sí viene ya normalizado, porque el pipeline lo normaliza al construir
--    respondents.parquet (Male/Female/Non-binary/Prefer not to say/Unknown).
--  * `respondent_no` es un entero denso por estudio. El id original vive en
--    respondent_demographics para trazabilidad, pero la tabla de 6.7M filas usa el entero:
--    ahorra ~200 MB y acelera la carga.
--  * Sin llave única en respondent_facts: legacy cuenta con COUNT(DISTINCT respondent_id),
--    lo que admite filas repetidas. Imponer unicidad cambiaría los números.
--  * El estado queda fuera del alcance a propósito (2026-09-02): con ~440 encuestados por
--    estudio sobre 32 estados no produce bases reportables.

create table if not exists public.respondent_demographics (
  study_id       text    not null,
  respondent_no  integer not null,
  respondent_id  text    not null,
  gender         text,
  nse            text,
  age            double precision,
  survey_date    date,
  year           integer,
  weight         double precision,
  created_at     timestamptz not null default now(),
  primary key (study_id, respondent_no)
);

create index if not exists idx_respondent_demographics_gender
  on public.respondent_demographics (study_id, gender);
create index if not exists idx_respondent_demographics_nse
  on public.respondent_demographics (study_id, nse);
create index if not exists idx_respondent_demographics_age
  on public.respondent_demographics (study_id, age);

create table if not exists public.respondent_facts (
  study_id      text    not null,
  respondent_no integer not null,
  stage         text    not null,
  brand         text    not null,
  touchpoint    text,
  value         integer,
  value_raw     double precision
);

create index if not exists idx_respondent_facts_study
  on public.respondent_facts (study_id);
create index if not exists idx_respondent_facts_study_brand_stage
  on public.respondent_facts (study_id, brand, stage);

-- Marca de completitud. La carga la pone en true solo cuando terminó entera; si falla a
-- medias se borra todo y queda en false. El equivalente de `eligible=False` en legacy: un
-- estudio sin datos completos no participa de una consulta filtrada, en vez de aportar
-- números parciales.
alter table public.study_catalog
  add column if not exists has_respondent_data boolean not null default false;

alter table public.respondent_demographics enable row level security;
alter table public.respondent_facts        enable row level security;
