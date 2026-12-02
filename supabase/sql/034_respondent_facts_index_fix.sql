-- 034 — Índice de respondent_facts por (study_id, respondent_no).
--
-- El índice original de 031 era solo (study_id). Con él, una consulta filtrada por
-- demográficos tenía que leer TODAS las filas de los estudios en scope y descartar después:
-- 80,150 filas leídas para quedarse con 9,900 en el caso de una categoría con sus 4 olas.
-- Medido: 320 ms.
--
-- Con (study_id, respondent_no) el planificador hace un nested loop y va directo a los
-- encuestados que pasaron el filtro — 198 búsquedas en vez de un barrido. Medido en
-- caliente: 30.9 ms, unas 10 veces más rápido.
--
-- El índice de una sola columna es un prefijo de este, así que se reemplaza en lugar de
-- sumarse: sirve igual para las consultas que solo filtran por estudio.

create index if not exists idx_respondent_facts_study_respondent
  on public.respondent_facts (study_id, respondent_no);

drop index if exists public.idx_respondent_facts_study;

analyze public.respondent_facts;
analyze public.respondent_demographics;
