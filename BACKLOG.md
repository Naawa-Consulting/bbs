# BACKLOG — Brand Benchmark Suite (BBS)

Lo que **podría o debería pasar**: necesidades, ideas, peticiones y bugs conocidos. Lo que ya pasó va en
[BITACORA.md](BITACORA.md); el estado actual, en [README.md](README.md). Se mantiene en automático — ver
protocolo en [CLAUDE.md](CLAUDE.md).

**Última actualización:** 2026-12-16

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

### [B-032] Lint con ESLint 9 y config plana
- **Tipo:** deuda · **Origen:** B-029 · 2026-12-16
- `next lint` está obsoleto en Next 15.5 y desaparece en 16; ESLint 8 ya no recibe soporte. Pasar a
  `eslint .` con `eslint.config.mjs` (`eslint-config-next` plana) y quitar los avisos de dev que arrastra
  ESLint 8 en `npm audit`. Antes de cualquier salto a Next 16.

### [B-030] ECharts 6
- **Tipo:** deuda (seguridad) · **Origen:** B-015 · 2026-12-16
- ECharts < 6.1 tiene un XSS (moderado) al renderizar texto no confiable; aquí los textos salen de la base
  propia. La 6 cambia el tema por defecto: subir junto con una revisión visual de todas las gráficas.

### [B-031] Dependencias Python de la API (`legacy`)
- **Tipo:** deuda (seguridad) · **Origen:** B-015 · 2026-12-16
- `python-multipart==0.0.9` y el Starlette que trae `fastapi==0.110.3` tienen CVE conocidos (DoS al parsear
  formularios). Solo afecta al modo `legacy`, que no corre en producción. No se pudo auditar desde aquí (sin
  acceso a PyPI): correr `pip-audit` en `services/api` y subir versiones con las pruebas de `unittest`.

### [B-016] Orden determinista en `bbs_network`
- **Tipo:** deuda · **Origen:** 2026-09-02
- Serializa sus arrays sin orden fijo; impide comparar respuestas por hash.
- De paso: sus nodos de marca toman sector/subsector/categoría con `max()` por separado (combinaciones que
  no existen); el gateway ya lo corrige (B-008), pero conviene resolverlo en el SQL.

### [B-017] Caché y observabilidad del backend
- **Tipo:** deuda · **Origen:** backlog de optimización del README
- Normalizar claves y centralizar el caché TTL; `meta` con tiempos estándar (collect/query/aggregate/total
  + filas leídas); respuestas progresivas (benchmark primero, detalle después), sobre todo en Tendencias.

### [B-018] Calidad del frontend (resto)
- **Tipo:** deuda · **Origen:** backlog de optimización del README · lint y pruebas hechos el 2026-12-16
- Quedan 13 avisos `react-hooks/exhaustive-deps` (Journey, Admin, Agente, Datos, Tendencias, ScopeBar):
  revisarlos uno por uno sin romper las guardas de carrera. Mover transformaciones pesadas de las páginas a
  selectores memoizados y probados. Pruebas de la privacidad de marcas (`collapseTrackingBrands`,
  agregación de Journey) y de `attachTrackingBases`.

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
- **Decidido (2026-12-16):** plataforma en `bbs.naawaconsulting.com` (Vercel); correos desde
  `noreply@bbs.naawaconsulting.com` vía Resend como SMTP de Supabase, respuestas a `hello@naawaconsulting.com`.
  El DNS está en Cloudflare y el correo del dominio raíz en Microsoft 365 (el subdominio no toca su SPF).
  La invitación desde Admin ya existe (`api/admin/users` POST); falta: SMTP + plantillas bilingües con
  enlace `token_hash`, idioma en la invitación, cambio de contraseña con sesión iniciada y prueba completa.
  Toca al usuario: dominio en Resend + registros en Cloudflare, dominio en Vercel, clave SMTP y URLs en Supabase.
- **Hecho cuando:** un admin invita a alguien desde `/admin`; el invitado recibe el correo, fija su
  contraseña y entra; cualquier usuario puede cambiar su contraseña y recuperarla si la olvida.

### [B-028] Bases de muestra en las RPC (y en modo legacy)
- **Tipo:** deuda
- **Origen:** B-003 · 2026-12-16
- **Por qué importa:** en Network y Tendencias la base de personas la arma el gateway con una llamada extra a
  `bbs_journey_table_multi` (`_lib/sample-bases.ts`). Es una aproximación: consideración y compra por
  touchpoint usan base × recall, y la base de Tendencias suma estudios. Solo funciona en modo `supabase`;
  en `legacy` no se marca nada. Las vistas Flujo, Por sector y En el tiempo de Network no marcan cifra por
  cifra (solo aparece el aviso general).
- **Hecho cuando:** `bbs_network` y `bbs_tracking_series` devuelven la base real (con aprobación del cambio
  SQL), el gateway deja de calcularla y todas las vistas marcan.

### [B-027] Probar en producción los mensajes de login traducidos
- **Tipo:** mejora · **Origen:** B-014 · 2026-12-15
- En local la autenticación está apagada y el formulario no aparece. Falta comprobar en producción la
  contraseña incorrecta, el enlace vencido (`?error=invalid_or_expired_link`) y la recuperación, en ambos
  idiomas.

### [B-026] Subir el cómputo de Supabase cuando haya clientes pagando
- **Tipo:** decisión · **Origen:** usuario, revisión de B-024 · 2026-12-11
- Decidido por ahora: no pagar más; la caché de respuestas (B-024) cubre las combinaciones repetidas.
  La primera consulta de cada combinación sigue dependiendo de la instancia Micro (CPU compartida con
  ráfaga): bajo carga o tras agotar la ráfaga puede volver a fallar. Opciones: Small ~$15/mes,
  Medium ~$60, Large ~$110 (primera con CPU dedicada).
- **Hecho cuando:** haya clientes pagando y se elija tamaño.

