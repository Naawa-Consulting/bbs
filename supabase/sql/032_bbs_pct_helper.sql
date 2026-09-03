-- 032 — bbs_pct: la regla de redondeo que hace que Postgres dé el MISMO número que Python.
--
-- Al comparar el cálculo desde respondent_facts contra journey_metrics aparecieron
-- diferencias de 0.1 en 9 de 40 valores. No era un error de conteo: era la aritmética.
--
--   1. Python divide en float64, no en decimal exacto. 255/400*100 no da 63.75 sino
--      63.74999999999999, así que redondea a 63.7 y no a 63.8.
--   2. En los empates que sí son exactos, Python redondea al par (70.25 -> 70.2).
--      round(numeric) de Postgres redondea hacia arriba (70.25 -> 70.3); round(double)
--      redondea al par, igual que Python.
--
-- Haciendo ambas cosas — dividir en float8 y redondear al par — la paridad fue exacta:
-- 30 de 30 valores en las 10 marcas del estudio de prueba. Toda consulta que calcule un
-- porcentaje a nivel respondiente debe usar esta función, para que activar un filtro
-- demográfico no mueva los decimales de lo que ya se muestra hoy.
--
-- Ver BITACORA.md 2026-09-02.

create or replace function public.bbs_pct(numerador bigint, denominador bigint)
returns double precision
language sql
immutable
parallel safe
as $$
  select case
           when denominador is null or denominador <= 0 or numerador is null then null
           else round(((numerador::float8 / denominador::float8) * 100) * 10) / 10
         end;
$$;

comment on function public.bbs_pct(bigint, bigint) is
  'Porcentaje redondeado a 1 decimal replicando la aritmética de Python (float64 + redondeo al par). Ver supabase/sql/032.';
