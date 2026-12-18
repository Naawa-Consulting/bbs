# BACKLOG — Brand Benchmark Suite (BBS)

Lo que **podría o debería pasar**: necesidades, ideas, peticiones y bugs conocidos. Lo que ya pasó va en
[BITACORA.md](BITACORA.md); el estado actual, en [README.md](README.md). Se mantiene en automático — ver
protocolo en [CLAUDE.md](CLAUDE.md).

**Última actualización:** 2026-12-18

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

### [B-036] Agente de IA externo para contenido de naawa
- **Tipo:** idea · **Origen:** usuario · 2026-12-18
- Agente fuera de la app de BBS que se conecta a la base de datos, hace consultas y con eso crea contenido para
  naawa (web, LinkedIn, etc.). Uso interno: solo usuarios de naawa, no clientes.
- Por definir: dónde vive (p. ej. un servidor MCP o una API sobre las RPC de Supabase), cómo autentica a los
  usuarios de naawa, acceso de solo lectura, y qué puede publicar con nombres de marca (las cifras por marca
  son sensibles: ver `withBrandPrivacy`). Distinto del módulo Agente actual (`app/agent`, `AGENTE.md`), que es
  para analistas dentro de BBS.
- **Hecho cuando:** un usuario de naawa le pide un texto (p. ej. un post de LinkedIn) y el agente lo redacta
  con datos consultados de BBS, sin que nadie fuera de naawa pueda usarlo.

### [B-035] Quitar la barra de filtros (Scope Bar) de páginas que no la usan
- **Tipo:** mejora · **Origen:** usuario · 2026-12-18
- `AppShell.tsx` muestra la `ScopeBar` en todas las páginas salvo `/auth`. En `/admin` y `/account` no filtra
  nada: estorba y además pide opciones de alcance al cargar («Cargando opciones de alcance…»). Mostrarla solo en
  Journey, Network y Tendencias (revisar Agente y Datos).
- **Hecho cuando:** Admin y Mi cuenta abren sin la barra y sin pedir opciones de filtros.

### [B-033] Recuperar contraseña en el idioma de la interfaz
- **Tipo:** mejora · **Origen:** B-021 · 2026-12-18
- El correo de recuperación sale en el idioma guardado en `user_metadata.lang` (inglés si no hay). Quien pide
  recuperar desde el login no tiene sesión para actualizarlo; se podría pasar el idioma de la cookie `bbs_lang`
  por una ruta propia del gateway que actualice el metadato antes de llamar a `recover`.

### [B-034] Usuarios que nunca entraron
- **Tipo:** idea · **Origen:** revisión de Admin · 2026-12-18
- 6 de 13 usuarios nunca han iniciado sesión. Revisar con el usuario si se reenvía la invitación (ya se puede
  desde Admin) o se dan de baja.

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

