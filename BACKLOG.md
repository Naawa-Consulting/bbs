# BACKLOG — Brand Benchmark Suite (BBS)

Lo que **podría o debería pasar**: necesidades, ideas, peticiones y bugs conocidos. Lo que ya pasó va en
[BITACORA.md](BITACORA.md); el estado actual, en [README.md](README.md). Se mantiene en automático — ver
protocolo en [CLAUDE.md](CLAUDE.md).

**Última actualización:** 2026-12-11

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

### [B-024] La base se satura con varias consultas filtradas a la vez
- **Tipo:** decisión · **Origen:** B-001 · 2026-12-11
- Instancia **Micro** de Supabase (plan Pro): 1 GB, 2 núcleos ARM compartidos con ráfaga. Tras un día
  de carga (recálculos y pruebas) la CPU rinde una fracción: una prueba de CPU tarda ~600 ms, la
  primera consulta en cada conexión nueva ~1 s, y 6 `/network` filtradas a la vez fallan todas
  (18–25 s) aun con conexiones ya abiertas; 4 a la vez pasaban en 5.5–6.6 s horas antes.
  PostgREST mantiene sus conexiones (seguían vivas tras 7 min inactivas), así que no es el pool.
- Opciones: subir el cómputo (Small ~$15/mes, Medium ~$60, Large ~$110 con CPU dedicada; Micro
  está cubierto por el crédito de $10) y/o cachear respuestas en la ruta para no repetir consultas.
- **Hecho cuando:** 6 `/network` filtradas simultáneas responden 200 en producción.

### [B-025] El recálculo del Push no cabe en el límite de 8 s de la API
- **Tipo:** bug · **Origen:** revisión de B-024 · 2026-12-11
- `finalizePush` llama por PostgREST a `bbs_refresh_respondent_cubes` (estudio más grande: 18.8 s;
  solo sus mapas de touchpoints, 12.1 s) y a `bbs_refresh_touchpoint_conditional` (llegó a 47 s). El
  rol `authenticator` tiene `statement_timeout=8s`: en estudios grandes fallarían, se registra un
  aviso y el estudio queda fuera de los filtros demográficos. No ha habido Push desde agosto.
- Opciones: subir `statement_timeout` del rol `service_role` (afecta también las consultas de las
  páginas) o activar `pg_cron` y recalcular en segundo plano desde una cola.
- **Hecho cuando:** un Push del estudio más grande deja sus mapas al día sin avisos.
