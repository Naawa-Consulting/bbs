# BACKLOG — Brand Benchmark Suite (BBS)

Lo que **podría o debería pasar**: necesidades, ideas, peticiones y bugs conocidos. Lo que ya pasó va en
[BITACORA.md](BITACORA.md); el estado actual, en [README.md](README.md). Se mantiene en automático — ver
protocolo en [CLAUDE.md](CLAUDE.md).

**Última actualización:** 2026-12-10

## Cómo se usa

- **Todo entra primero a «Ideas»**, sin priorizar. Se escribe rápido y se ordena después.
- **Cada elemento lleva un ID** (`B-001`, consecutivo, nunca se reutiliza). Úsalo en commits, en la
  bitácora y al pedirle algo a Claude («trabaja B-007»).
- **Ahora** tiene como máximo 3–5 elementos. **Siguiente** está priorizado de arriba hacia abajo.
- Al terminar algo, se mueve a **Hecho** con la fecha (y su entrada en la bitácora tiene el detalle).
- **Tipo:** `bug` · `mejora` · `idea` · `petición` (de cliente o usuario) · `deuda` (técnica) · `decisión`
  (bloqueado hasta que alguien decida).

Plantilla:

```markdown
### [B-000] Título corto
- **Tipo:** bug | mejora | idea | petición | deuda | decisión
- **Origen:** quién lo pidió o de dónde salió · AAAA-MM-DD
- **Por qué importa:** una línea
- **Hecho cuando:** criterio concreto para darlo por terminado
```

---

## Ahora

_(vacío — mover aquí lo que se esté trabajando)_

## Siguiente

### [B-001] `/network` falla con filtros demográficos
- **Tipo:** bug
- **Origen:** revisión de Network en local · 2026-12-02 (BITACORA 2026-12-02 cont.)
- **Por qué importa:** cualquier filtro de Género/NSE/Edad con el rango de años por defecto da 500
  (`statement timeout`, ~9 s) y la vista muestra «Unable to load network data». El cuello está en
  `bbs_network` con datos por respondente (`supabase/sql/037`); `touchpoints/table_multi` responde en ~1 s.
- **Hecho cuando:** `/network` con un filtro demográfico y 2019–2026 responde bajo el timeout en producción.

### [B-002] Network por nivel envía el detalle por marca al navegador
- **Tipo:** bug (seguridad)
- **Origen:** cierre de sesión del rediseño · 2026-12-02
- **Por qué importa:** en modo por nivel, `/network` sigue mandando el detalle por marca aunque el usuario
  no tenga permiso de marcas. Se propuso una sesión aparte; **verificar si ya se resolvió**.
- **Hecho cuando:** la agregación por nivel se hace en el servidor según el permiso de marcas y la
  respuesta no contiene nombres de marca para quien no tiene ese permiso.

### [B-003] Aviso de muestra chica (Fase 4)
- **Tipo:** mejora
- **Origen:** v2 Fase 0 · 2026-09-02
- **Por qué importa:** decidido: **avisar, nunca ocultar**. Es trabajo de frontend; `base_n_population`
  ya viene en cada fila.
- **Hecho cuando:** Journey, Network y Tendencias marcan visiblemente las cifras con base chica.

### [B-004] Rehacer el acceso a datos del Agente
- **Tipo:** deuda
- **Origen:** v2 Fase 0 · 2026-09-01
- **Por qué importa:** llama a los mismos endpoints `limit_mode=all` y elige las 45 filas que ve el LLM
  comparando nombres de marca en JS, no consultando.
- **Hecho cuando:** el Agente obtiene sus filas con consultas acotadas a la pregunta.

### [B-005] Definir `NEXT_PUBLIC_BBS_DATA_UPDATED_AT` en Vercel
- **Tipo:** mejora
- **Origen:** pie de página del rediseño · 2026-11-27
- **Por qué importa:** sin la variable, el pie no muestra «Datos actualizados».
- **Hecho cuando:** la variable existe en Vercel y su actualización forma parte del proceso de carga.

## Ideas

### [B-006] Optimizar Tendencias con filtros
- **Tipo:** mejora · **Origen:** 2026-09-02
- Peor caso medido: 1.6 s (`count(distinct)` sobre 271k filas de touchpoints).

### [B-007] Proteger `analytics.py` contra el HTTP 429 de Storage
- **Tipo:** deuda · **Origen:** 2026-09-01
- Hoy aparece como 500. Mismo patrón que `_retry_storage`. Solo afecta al modo `legacy`.

### [B-008] Taxonomía de «Pharma Retail» en dos sectores
- **Tipo:** bug (datos) · **Origen:** 2026-12-02
- Hay marcas de ese subsector clasificadas en dos sectores distintos.

### [B-009] Densidad de destacadas en Network, modo por marca
- **Tipo:** decisión · **Origen:** 2026-12-02 (cont. 5)
- 1,402 de 3,862 conexiones destacadas (36 %). Opciones: subir el umbral en modo marca (p. ej. 150) o
  marcar solo los 3 touchpoints más distintivos por marca.

### [B-010] Borrar componentes sin uso
- **Tipo:** deuda · **Origen:** rediseño · 2026-11-27
- `HeroSankey.tsx`, `JourneyKpiStrip.tsx`, `FocusBar.tsx`, `TimeScrubber.tsx` (Journey) y
  `app/admin/components/DataOpsPanel.tsx` (copia sin uso). Confirmar que nadie los importa.

### [B-011] Favicon y monograma BBS en SVG
- **Tipo:** mejora · **Origen:** fase 1 del rediseño · 2026-11-27

### [B-012] Detalles menores de la auditoría de marca
- **Tipo:** decisión · **Origen:** 2026-12-02 (cont. 11)
- Monograma en `naawa-logo.svg`, opacidad sobre el monograma en el Agente, `font-mono` en «Cómo leerla»,
  velos blancos, botones de relleno (Ayuda, cuenta «U»), burbuja del usuario en #F0F0EC.

### [B-013] Detalles de Network y Tendencias
- **Tipo:** mejora · **Origen:** 2026-12-02
- Mensaje de error de Network en un solo idioma; opciones de Género en inglés; «touchpoint más conectado»
  empata a 6 sin filtros; en Tendencias, etiquetas grises de series que terminan a mitad del eje se
  enciman con otras líneas; botón de reproducir de «En el tiempo» (estaba en el lienzo).

### [B-014] Textos sin revisar en el bilingüe
- **Tipo:** mejora · **Origen:** 2026-12-02 (cont. 10)
- Mensajes de error del backend (`meta.warning`) llegan en un solo idioma; revisar textos nuevos de las
  tablas de validación de Journey, tooltips de la tabla de calor y login.

### [B-015] 73 alertas de Dependabot
- **Tipo:** deuda · **Origen:** 2026-12-02
- Revisar cuáles afectan a producción (web en Vercel) y actualizar.

### [B-016] Orden determinista en `bbs_network`
- **Tipo:** deuda · **Origen:** 2026-09-02
- Serializa sus arrays sin orden fijo; impide comparar respuestas por hash.

### [B-017] Caché y observabilidad del backend
- **Tipo:** deuda · **Origen:** backlog de optimización del README
- Normalizar claves y centralizar el caché TTL; `meta` con tiempos estándar (collect/query/aggregate/total
  + filas leídas); respuestas progresivas (benchmark primero, detalle después), sobre todo en Tendencias.

### [B-018] Calidad del frontend
- **Tipo:** deuda · **Origen:** backlog de optimización del README
- `npm run lint` sin el asistente interactivo la primera vez; pruebas de regresión de la semántica de
  filtros (OR/AND demográfico, años, modo marcas compartido); mover transformaciones pesadas a
  selectores memoizados.

### [B-019] Optimizaciones solo de `legacy` (diferidas)
- **Tipo:** deuda · **Origen:** 2026-09-01
- Servicio de agregación por estudio compartido en `analytics.py`, agregación temporal en una pasada y
  memoización de `SupabaseStorage.read_bytes`. **Retomar solo si producción vuelve a `legacy`.**

## Hecho

- 2026-12-02 — Rediseño naawa, plataforma bilingüe e inglés por defecto, en producción (PR #1).
- 2026-09-02 — Filtros demográficos en las cuatro RPC de analytics (`supabase/sql/031`–`037`).
- 2026-09-02 — Opciones de marca ligeras (`bbs_brand_options`), `response_mode` en
  `bbs_journey_table_multi` y retiro de `question_map_v0.csv`.
