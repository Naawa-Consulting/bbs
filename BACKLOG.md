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
- Al terminar algo, **se borra del backlog**. Lo hecho queda registrado en la bitácora, citando su ID.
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

### [B-023] Los IDs de estudio llevan el nombre de la marca
- **Tipo:** bug (seguridad)
- **Origen:** cierre de B-022 · 2026-12-10
- **Por qué importa:** los `study_id` (p. ej. `20220803_waldos_ddbb_w02`) nombran a la marca que encargó el
  estudio y viajan en las filas agregadas de Journey/Touchpoints y en el catálogo de estudios (selector de
  estudios, `/data`), así que quien no tiene permiso de marcas puede inferirlas.
- **Hecho cuando:** sin permiso de marcas, ni las respuestas de analítica ni el catálogo exponen
  identificadores que nombren marcas (p. ej. alias opacos por estudio).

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
  `app/admin/components/DataOpsPanel.tsx` (copia sin uso). Revisado 2026-12-10: nadie los importa
  (solo `HeroSankey` → `JourneyKpiStrip` entre sí; la copia en uso es `app/data/components/DataOpsPanel.tsx`).
  Listo para borrar.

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

### [B-020] Mejorar la experiencia del centro de administración de usuarios
- **Tipo:** petición
- **Origen:** usuario · 2026-12-10
- **Por qué importa:** administrar usuarios, roles y alcances (sector / subsector / categoría) debe ser
  fácil y claro para quien opera la plataforma. Hoy vive en `/admin`
  (`api/admin/users/*`, `api/admin/users/[userId]/access`).
- **Hecho cuando:** por definir — revisar el flujo actual con el usuario y acordar qué cambia.

### [B-021] Flujos de cuenta: invitación, contraseña y recuperación
- **Tipo:** petición
- **Origen:** usuario · 2026-12-10
- **Por qué importa:** dar de alta y mantener cuentas sin intervención manual. Incluye: invitar usuarios
  por correo, que el invitado genere su contraseña, cambio de contraseña desde la cuenta y recuperación.
  Ya existen piezas: login con contraseña y recuperación por correo (`app/auth/page.tsx`), página para
  fijar contraseña (`app/auth/reset`) y el callback acepta `invite` y `recovery`
  (`app/auth/callback/route.ts`). Falta la invitación desde Admin, el cambio de contraseña con sesión
  iniciada y revisar todo de extremo a extremo (correos de Supabase, bilingüe, estilo naawa).
- **Hecho cuando:** un admin invita a alguien desde `/admin`; el invitado recibe el correo, fija su
  contraseña y entra; cualquier usuario puede cambiar su contraseña y recuperarla si la olvida.
