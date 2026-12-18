# INDEX — Brand Benchmark Suite (BBS)

Mapa completo de carpetas y archivos del proyecto. Se actualiza en automático — ver protocolo en [CLAUDE.md](CLAUDE.md).

**Última actualización:** 2026-12-18

**Excluidos de este índice:** `node_modules/`, `.next/`, `.venv/`, `__pycache__/`, `.pytest_cache/`,
`*.pyc`, `apps/web/tsconfig.tsbuildinfo`, archivos `.env*`. La carpeta **`data/`** completa está
excluida de git (`.gitignore`) y por tanto de este índice de código — es el warehouse local
(parquet/DuckDB + `.sav` fuente); ver la sección "Datos locales" en [CLAUDE.md](CLAUDE.md) para su
estructura.

---

## Raíz
| Archivo | Descripción |
|---|---|
| [README.md](README.md) | Qué es el proyecto, stack, setup local, estado y comportamiento funcional por página. |
| [CLAUDE.md](CLAUDE.md) | Instrucciones para Claude Code: comandos, arquitectura, protocolo de este sistema. |
| [INDEX.md](INDEX.md) | Este archivo. |
| [BITACORA.md](BITACORA.md) | Registro cronológico de trabajo. |
| [BACKLOG.md](BACKLOG.md) | Pendientes, ideas, peticiones y bugs conocidos, con IDs `B-NNN` (Ahora / Siguiente / Ideas; lo terminado se borra y queda en la bitácora). |
| [LICENSE](LICENSE) | Licencia del repositorio. |
| [.editorconfig](.editorconfig) | Reglas de formato de editor (indentación, EOL). |
| [.gitattributes](.gitattributes) | Normalización de line endings en git. |
| [.claude/launch.json](.claude/launch.json) | Config de preview del dev server web (`npm run dev` con `NODE_OPTIONS=--use-system-ca`). |
| [.gitignore](.gitignore) | Excluye `node_modules`, `.next`, `.venv`, `data/`, `*.parquet`, `.env*`, contrato SQL borrador. |

## [apps/web/](apps/web/) — Frontend Next.js
| Archivo | Descripción |
|---|---|
| package.json | Scripts (`dev`/`build`/`lint`/`start`/`test`) y dependencias (Next 15.5, React 19, ECharts, Radix, Supabase JS, xlsx; vitest en dev). `overrides.postcss` fuerza el postcss interno de Next a la versión del proyecto (B-029). |
| .eslintrc.json | ESLint `next/core-web-vitals`; `no-img-element` apagado (logos SVG). B-018. |
| vitest.config.mts | Pruebas unitarias (`npm test`): `src/**/*.test.ts`, entorno node. B-018. |
| next.config.js | Rewrites `/analytics/*`, `/filters/*`, `/network` → `/api/*` (desacopla frontend del data source activo). |
| tsconfig.json | TS strict mode, paths de Next. |
| tailwind.config.js / postcss.config.js | Configuración de Tailwind: tokens del rediseño naawa (colores, fuentes, radios y sombras en cero). |
| public/brand/bbs-monogram.svg | Monograma «BBS» vectorizado (League Spartan 700, tracking −0.04 em, Tinta), B-011. |
| public/brand/naawa-logo.svg | Logo de naawa para el pie («un producto naawa»), tomado del lienzo de diseño. |
| README.md | Notas propias del paquete web (setup rápido). |

### apps/web/src/app — páginas (App Router)
| Archivo | Descripción |
|---|---|
| layout.tsx | Layout raíz (envuelve `AppShell`). |
| icon.svg | Favicon: «BBS» en blanco sobre Verde Marca (Next lo sirve como `/icon.svg`), B-011. |
| page.tsx | Redirige `/` → `/journey`. |
| globals.css | Estilos globales Tailwind. |
| journey/page.tsx | Página Journey (funnel, benchmarks, heatmap). |
| demand-network/page.tsx | Página Network: encabezado, barra de vistas (Red, Matriz, Flujo, Por sector, En el tiempo) con Agrupar / Resaltar / Métrica. |
| tracking/page.tsx | Página Tracking (comparación por periodo). |
| admin/page.tsx | Centro de usuarios (B-020): lista con búsqueda y filtros por rol/estado, invitación completa (rol, idioma del correo, marcas, alcances), reenvío de invitación o enlace de contraseña, explicación de roles y alcances en árbol. |
| account/page.tsx | Mi cuenta (B-021): cambio de contraseña con la actual e idioma de los correos (`user_metadata.lang`). |
| data/page.tsx, data/components/DataOpsPanel.tsx | Página `/data` — UI operativa de ingesta: sube `.sav`, corre jobs, publica versiones a Supabase. |
| agent/page.tsx | UI de chat del Agente BBS. |
| auth/page.tsx | Login con contraseña y «Recuperar contraseña». |
| auth/reset/page.tsx | Reseteo de contraseña/sesión. |
| auth/callback/route.ts | Intercambio de código de sesión de Supabase. |

### apps/web/src/app/api — gateway interno (Next API routes)
Todo el frontend pasa por aquí; nunca se llama a FastAPI o Supabase directo desde componentes cliente.

| Archivo | Descripción |
|---|---|
| `[...path]/route.ts` | Forwarder catch-all a FastAPI (solo modo `legacy`; 404 en modo `supabase`). |
| `_lib/backend.ts` | `getDataSource()` (`legacy`\|`supabase`), `forwardLegacy`, `callSupabaseRpc`, `handleWithDataSource`. |
| `_lib/authz.ts` | `getRequestAuthz` — resuelve rol/permisos/scopes del usuario; `isMutatingDataPath`. |
| `_lib/access-scope.ts` | `getScopeContext`/`scopeStudyIds` — intersecta `study_id`s permitidos para rol `viewer`. |
| `_lib/brand-privacy.ts` | `withBrandPrivacy` — envuelve las rutas de analítica, Network y filtros: sin permiso de marcas agrega Journey/Touchpoints por estudio y categoría, colapsa Tendencias por marca a la categoría y sustituye IDs de estudio por alias (B-022/B-023). |
| `_lib/study-alias.ts` | Alias opacos de estudio (`st_<hmac>`): `studyAlias`, traducción alias → ID real y reemplazo profundo en respuestas (B-023). |
| `_lib/market-lens.ts` | Deriva/resuelve el "market lens" (sector/subsector/categoría normalizados) de una request. |
| `_lib/market-filter-scope.ts` | Aplica el market lens como filtro de `study_id`s contra el catálogo. |
| `_lib/network-taxonomy.ts` | `coherentBrandTriple`: terna sector–subsector–categoría completa por marca en Network (B-008). Con prueba. |
| `_lib/sample-bases.ts` | Base de personas para el aviso de muestra chica (B-003): pide estudio × marca a `bbs_journey_table_multi`; `basesByBrand` para Network, `attachTrackingBases` para Tendencias. Solo modo `supabase`. |
| `_lib/demographics.ts` | `expandNseInQuery`/`expandNseInPayload` — expande grupos NSE (AB/C/DE) a valores crudos. |
| `_lib/admin-users.ts` | Estado visible de una cuenta (`invited`/`active`/`disabled`) e idioma de correo. Con prueba. |
| `_lib/user-access.ts` | `saveUserAccess` (permiso de marcas + alcances, compartido por invitación y edición) y `loadScopeTaxonomy`. |
| `_lib/supabase-admin.ts` | Cliente Postgrest/Auth admin de Supabase (service role) para rutas admin/data. |
| `analytics/journey/table_multi/route.ts` | Gateway Journey — aplica scope, market lens, NSE, delega a `handleWithDataSource`. |
| `analytics/touchpoints/table_multi/route.ts` | Gateway Network/touchpoints (mismo patrón). |
| `analytics/tracking/series/route.ts` | Gateway Tracking (mismo patrón). |
| `network/route.ts` | Gateway del grafo `/network`. |
| `filters/options/{studies,taxonomy,demographics,date}/route.ts` | Opciones para la Scope Bar. |
| `filters/options/brands/route.ts` | Opciones de marca para la Scope Bar (POST). Reemplazó el patrón de pedir la agregación completa de touchpoints y quedarse solo con `row.brand`; aplica access-scope + market lens y devuelve solo nombres. |
| `auth/me/route.ts` | Devuelve el `authz` resuelto del usuario actual (rol, permisos, scopes). |
| `admin/users/route.ts` | Lista usuarios (con estado e idioma) y la taxonomía para el árbol; invita con rol, idioma, marcas y alcances. |
| `admin/users/[userId]/invite/route.ts` | Reenvía la invitación (pendientes) o un enlace de contraseña (activos), en el idioma del usuario. |
| `admin/users/[userId]/route.ts` | Actualiza rol de un usuario. |
| `admin/users/[userId]/access/route.ts` | Actualiza scopes de acceso (sector/subsector/categoría) de un usuario. |
| `data/upload/route.ts` | Sube un archivo `.sav` a `uploaded_files` (Supabase) para ingesta. |
| `data/files/route.ts` | Lista `uploaded_files` recientes. |
| `data/jobs/route.ts` | Lista `ingestion_jobs` recientes. |
| `data/jobs/[jobId]/run/route.ts` | Ejecuta un job de ingesta y escribe `ingestion_job_logs`. |
| `data/studies/route.ts` | Lista estudios con su estado de pipeline (raw/mapping/curated/publicado). |
| `data/studies/[studyId]/delete/route.ts` | Elimina un estudio (rol `owner`/`admin`). |
| `data/versions/route.ts` | Lista `data_versions`. |
| `data/versions/[versionId]/publish/route.ts` | Publica una versión de datos. |
| `data/push/route.ts` | Empuja snapshot local (journey/touchpoints/taxonomía/demografía) a Supabase. |
| `data/publish/history/route.ts` | Historial de operaciones `push_snapshot`. |

### apps/web/src/app/api/agent — módulo Agente
| Archivo | Descripción |
|---|---|
| AGENTE.md | **Fuente única de comportamiento/persona del agente** (rol, estilo de respuesta, control de acceso, mensajes canónicos en español). Editar aquí, no duplicar reglas en el código. |
| `_lib/agent.ts` | Pipeline de generación de respuesta (`generateAgentResponse`), control de acceso (`requireAgentAccess`), idioma de respuesta es/en, gestión de conversaciones. |
| `conversations/route.ts` | Lista/crea conversaciones del usuario. |
| `conversations/[conversationId]/route.ts` | Obtiene/borra una conversación (valida ownership). |
| `conversations/[conversationId]/messages/route.ts` | Envía un mensaje y obtiene la respuesta del agente. |

### apps/web/src/components — UI compartida
| Archivo | Descripción |
|---|---|
| FilterBar.tsx | Barra de filtros (legado/genérica). |
| JourneyChart.tsx | Gráfico ECharts de Journey. |
| StudySelector.tsx | Selector de estudio(s). |
| layout/AppShell.tsx | Shell de la app: monta `TopNav` + `ScopeBar` + `ScopeProvider` + `SiteFooter`, oculta chrome en `/auth`. |
| layout/SiteFooter.tsx | Pie de página: logo de naawa y «Datos actualizados» (de `NEXT_PUBLIC_BBS_DATA_UPDATED_AT`). |
| layout/TopNav.tsx | Navegación superior; oculta ítems según `authz.role`/`is_admin_module_allowed`. |
| layout/ScopeBar.tsx | Barra de filtros globales (Sector/Subsector/Categoría, Brands, demo, años). |
| layout/ScopeProvider.tsx | Contexto React de la Scope Bar; carga opciones y ejecuta queries de Journey/Touchpoints. |
| admin/ScopeTree.tsx | Árbol de alcances con búsqueda y «Seleccionar todo» del centro de usuarios (B-020). |
| demand-network/ControlsToolbar.tsx | Controles del panel avanzado de Network (marcas, métrica, opciones del grafo). |
| demand-network/graphUtils.ts | Utilidades de layout/cálculo del grafo. |
| demand-network/views/RadialNetworkView.tsx | Vista «Red»: red radial marcas ↔ touchpoints sobre Verde Marca, panel de lectura y cifras. |
| demand-network/views/NetworkFigure.tsx | Marco común de las vistas (etiqueta, título, nota, fuente) y segmentado. |
| demand-network/views/entityTable.ts | Tabla entidad × touchpoint compartida por Matriz, Flujo y Por sector. |
| demand-network/mediaTypes.ts | Clasificación de touchpoints en 6 tipos de medio. |
| demand-network/views/MatrixView.tsx | Vista «Matriz»: entidades × touchpoints con escala secuencial. |
| demand-network/views/SankeyView.tsx | Vista «Flujo»: de cada entidad a sus touchpoints principales (SVG propio). |
| demand-network/views/SmallMultiplesView.tsx | Vista «Por sector»: una tarjeta por entidad con su top 5/10. |
| demand-network/views/TimeView.tsx | Vista «En el tiempo»: pide la red por año y grafica la métrica por touchpoint. |
| demand-network/views/helpers.ts, types.ts | Helpers y tipos compartidos de las vistas de Network. |

### apps/web/src/features — lógica específica de página
| Archivo | Descripción |
|---|---|
| journey/components/*.tsx | `FocusPicker` (selectores Foco y Comparar con), `JourneyFlow` (Gráfica 1 y `FocusKpis` del rediseño naawa), `JourneyDataValidationTables`, `JourneyHeatmapTable`, `JourneyInsights` — piezas de UI de la página Journey. |
| journey/data/README.md | Notas sobre el modelo de datos de Journey. |
| journey/data/journeySchema.ts | Tipos/schema de la respuesta de Journey. |
| journey/data/journeyDerived.ts | Cálculos derivados (deltas, índices) sobre datos de Journey. |
| journey/data/journeySelectors.ts | Selectores memoizados sobre el estado de Journey. |
| journey/data/journeyTransforms.ts | Transformaciones de la respuesta cruda a modelos de UI. |
| journey/data/journeyDataSanity.ts | Validaciones de sanidad de datos antes de render. |
| journey/data/stageNames.ts | Nombres de etapa en español y formatos de pts / % compartidos por los textos de Journey. |
| journey/heatmap/buildJourneyHeatmap.ts | Construye la matriz del heatmap (benchmarks + marcas). |
| journey/insights/generateJourneyInsights.ts | Genera los hallazgos (textos en español) a partir del modelo Journey. |
| tracking/components/TrendsView.tsx | Vista de Tendencias (rediseño naawa): cifras clave con cambio comparable, evolución con entidad resaltada, cambio entre periodos y tablas por entidad y por touchpoint. |
| tracking/components/TrackingStudyPicker.tsx | Selector de estudios/periodos para Tracking. |
| tracking/data/buildTrackingSeriesModel.ts | Construye el modelo de series a partir de la respuesta de la API. |
| tracking/export/exportTrackingXlsx.ts | Exporta la comparación visible a Excel. |
| tracking/types.ts | Tipos compartidos del feature Tracking. |

### apps/web/src/lib, utils, middleware
| Archivo | Descripción |
|---|---|
| lib/api.ts | Cliente tipado del gateway interno `/api/*` (todas las llamadas fetch del frontend). |
| lib/types.ts | Tipos compartidos de dominio (Journey/Network/Tracking). |
| lib/i18n.tsx | Idioma de la interfaz (es/en): `LanguageProvider`, `useLang()` → `t(es, en)`, `lang`, `locale`. Reexporta i18n-shared. |
| lib/i18n-shared.ts | Parte del idioma usable en servidor: tipo `Lang`, cookie `bbs_lang`, `normalizeLang`, `pick`, `localeOf`. |
| lib/server-messages.ts | Traduce mensajes que llegan del backend en un solo idioma (avisos de FastAPI/gateway, `statement timeout`, errores de Supabase Auth por `code`); un error desconocido se cambia por el genérico del llamador. |
| *.test.ts | Pruebas vitest junto a cada módulo probado (`lib/`, `app/api/_lib/`). |
| lib/scope-query.ts | Alcance global ↔ URL: `ScopeState`, `DEFAULT_SCOPE`, `MANAGED_KEYS`, `parseScopeFromQuery`, `createManagedQuery` (B-018). Con prueba. |
| lib/brands-mode.ts | Modo marcas compartido Journey/Network: `resolveBrandsMode` (URL > heredado > guardado) y `brandsModeParamsFromStorage` (B-018). Con prueba. |
| lib/scope-tree.ts | Árbol de alcances Sector → Subsector → Categoría: estados (heredado/parcial), selección mínima, «Seleccionar todo», búsqueda. Con prueba. |
| lib/sample-size.ts | Aviso de muestra chica (B-003): umbral `SMALL_BASE_N` = 30, marca `†`, `isSmallBase`, líneas de tooltip y nota al pie. |
| lib/demographic-labels.ts | Etiqueta visible de los valores demográficos estandarizados (`Female` → «Mujer»); el valor que viaja en filtros no cambia. |
| lib/supabase/config.ts | `isSupabaseAuthEnabled()` y config de Supabase para el cliente. |
| lib/supabase/browser.ts | Cliente Supabase de navegador. |
| utils/supabase/client.ts, server.ts, middleware.ts | Clientes Supabase por contexto (browser/server/middleware), vía `@supabase/ssr`. |
| middleware.ts | Gate de auth/rol/scope de páginas y `/api/*` (ver detalle en CLAUDE.md). |

## [services/api/](services/api/) — Backend FastAPI
| Archivo | Descripción |
|---|---|
| README.md | Notas propias del servicio. |
| requirements.txt | Dependencias (FastAPI, DuckDB, pandas, pyarrow, pyreadstat). |
| .env.example | Variables: `API_TITLE`, `API_VERSION`, `CORS_ORIGINS`. |
| app/main.py | Crea la app FastAPI, registra todos los routers y CORS. |
| app/core/config.py | `Settings` desde variables de entorno, incluye `rate_model_source` (`BBS_RATE_MODEL_SOURCE`: `auto`\|`sql`\|`parquet`). |
| app/core/logging.py | Configuración básica de logging. |
| app/models/schemas.py | Modelos Pydantic (`Study`, etc.). |
| app/routers/analytics.py | **Router central (~140KB)**: endpoints Journey/Network/Tracking (`GET`+`POST`, `response_mode` progresivo). Los 3 rate models de imputación cross-study (`_build_consideration_rate_model`/`_build_satisfaction_rate_model`/`_build_csat_gap_model`) entrenan vía RPC SQL (`bbs_rate_model_training_stats`) sobre `journey_metrics`, con fallback automático al escaneo de parquet (`BBS_RATE_MODEL_SOURCE`). |
| app/routers/network.py | Endpoint `/network` — construye el grafo de demanda (touchpoints ↔ marcas/benchmark). |
| app/routers/filters.py | Opciones de filtros (estudios, taxonomía, demografía, fecha, **marcas**) para la Scope Bar. `GET /filters/options/brands` es la contraparte `legacy` del RPC `bbs_brand_options`: lee solo la columna `brand` de cada mart curado por proyección de parquet, con `_retry_storage` porque el fan-out multi-estudio choca con el rate limit (429) de Storage. |
| app/routers/demographics.py | Endpoints y config de dimensiones demográficas. |
| app/routers/taxonomy.py | Endpoints de taxonomía de mercado (sector/subsector/categoría). |
| app/routers/marts.py | Construcción/lectura de marts curados. Su única fuente de mapeo es el `question_map.parquet` por estudio (el fallback al CSV compartido se retiró el 2026-09-02). |
| app/routers/studies.py | CRUD/listado de estudios y su estado en el pipeline. |
| app/routers/study_config.py | Configuración por estudio (columnas base: respondent/weight). |
| app/routers/ingest.py | Ingesta de archivos `.sav` desde `data/landing`. |
| app/routers/mapping.py | Mapeo de preguntas/columnas del estudio a esquema canónico. Solo quedan `/mapping/suggest` y `/mapping/template` (ambos derivan de `raw_variables`, no leen nada persistido); `GET /mapping` y `POST /mapping/save` se eliminaron con el CSV compartido el 2026-09-02. |
| app/routers/pipeline.py | Orquesta el pipeline de ingesta→mapeo→curado. Incluye `_apply_consideration_from_purchase_override` — corrección per-estudio (gateada por `methodology_overrides.consideration_from_purchase`) para estudios donde consideración y compra se preguntaron simultáneamente. |
| app/routers/questions.py | Endpoints de catálogo de preguntas. |
| app/routers/question_map.py | CRUD del mapa de preguntas por estudio. |
| app/routers/rules.py | Reglas de clasificación/taxonomía (motor de reglas). `POST /rules/run` es reporte puro de cobertura desde el 2026-09-02: ya no persiste su salida (`output_path=None`). |
| app/routers/health.py | Healthcheck. |
| app/data/ingest_from_landing.py | Convierte `.sav` de `data/landing` a parquet crudo/curado. |
| app/data/sav_reader.py | Lectura de archivos SPSS `.sav` (`pyreadstat`). |
| app/data/rule_engine.py | Motor de reglas de clasificación/inferencia de mapeo. |
| app/data/market_lens.py | Resolución de clasificación de mercado (sector/subsector/categoría) por estudio. |
| app/data/demographics.py | Config y utilidades de dimensiones demográficas. |
| app/data/respondent_push.py | Carga a Postgres de los datos a nivel respondiente de un estudio (`respondent_demographics` + `respondent_facts`). Escribe directo por PostgREST en lotes, no por el callback a Vercel — no cabe en su límite de 4.5 MB. Borra y reinserta por estudio, y solo marca `study_catalog.has_respondent_data` cuando la carga terminó entera. |
| app/data/study_config.py | Detección de columnas base (`detect_base_columns`) por estudio; también `load_methodology_overrides`/`save_methodology_overrides` (blob separado, sobrevive al guardado de columnas base). |
| app/data/warehouse.py | Helpers de acceso a datos (parquet/csv/json) respaldados por Supabase Storage — reemplazó el acceso a disco local + DuckDB en `data/warehouse.duckdb`. |
| app/data/standardize.py | Placeholder — estandarización de esquemas cliente-específicos (no implementado aún). |
| app/storage/blob.py | `SupabaseStorage` — cliente REST (vía `httpx`) para el bucket de Storage donde vive todo el pipeline (ingesta, raw/curated, mapping, reglas, config). Cada lectura anexa un query param de cache-busting — Supabase Storage está detrás de un CDN Cloudflare que puede servir un GET con días de antigüedad tras un write exitoso al mismo key. |
| app/storage/question_map.py | Persistencia del mapa de preguntas. |
| app/storage/postgres_rpc.py | `SupabasePostgresRpc` — cliente REST (`httpx`, sin SDK) contra PostgREST RPC de Supabase; primer acceso directo de `services/api` a Postgres (antes solo hablaba con Storage). |
| tests/test_study_config.py | Tests unitarios (`unittest`) de `detect_base_columns`. |
| tests/test_pipeline_overrides.py | Tests de `_apply_consideration_from_purchase_override` (fuerza consideración=1 cuando hay compra=1 sin considerar). |

## [scripts/](scripts/) — utilidades locales
| Archivo | Descripción |
|---|---|
| run_api.ps1 | Levanta el venv + uvicorn del API (rutas hardcodeadas al disco del autor — ajustar `$ApiRoot`). |
| run_web.ps1 | `npm install` + `npm run dev` (rutas hardcodeadas al disco del autor — ajustar `$WebRoot`). |
| export_supabase_seed.py | Bootstrap: siembra tablas iniciales de Supabase desde outputs locales del API. |
| export_storage_seed.py | Sube `data/landing` + `data/warehouse` (local, gitignored) al bucket de Supabase Storage — correr una sola vez antes de apuntar Render al proyecto real. |

## [supabase/email-templates/](supabase/email-templates/) — correos de Supabase Auth
| Archivo | Descripción |
|---|---|
| README.md | Dónde se pegan, asuntos y datos del SMTP (Resend). |
| invite.html, recovery.html | Plantillas bilingües (por `{{ .Data.lang }}`) de invitación y recuperación, con enlace `token_hash` a `/auth/callback` (B-021). |

## [supabase/sql/](supabase/sql/) — contrato y migraciones SQL
Migraciones numeradas, aplicadas en orden en el SQL Editor de Supabase. `001_bbs_rpc_contract.sql`
(el scaffold del contrato RPC mencionado en el README) está en `.gitignore` como borrador local —
no está trackeado en git.

| Archivo | Descripción |
|---|---|
| 002_bbs_seed_tables.sql | Tablas prerequisito para el script de seed. |
| 003_data_phase1_ops.sql | Tablas del módulo Data Ops: `uploaded_files`, `ingestion_jobs`, `ingestion_job_logs`, `data_versions`. |
| 004_admin_rbac_scopes.sql | Tablas de RBAC: `user_roles`, `role_permissions`, `user_permissions`, `user_access_scopes`. |
| 005_market_lens_dual_taxonomy.sql | Soporte de doble taxonomía (legado + market lens) en tablas de mercado. |
| 006–009_*.sql | Fixes iterativos de `bbs_tracking_series` respecto a columnas de mercado. |
| 010–012_market_lens_*.sql | Ajustes de clasificación de mercado (Home Improvement, Fashion/Discount Retail, Mass Retail). |
| 018_fix_bbs_filters_options_demographics.sql | Fix del RPC de opciones demográficas. |
| 019_expand_user_access_scopes_market_types.sql | Expande tipos de scope de acceso de usuario. |
| 020_agent_chat_module.sql | Tablas del módulo Agente (conversaciones/mensajes). |
| 021–023_*_imputation_columns.sql | Columnas de imputación (consideration/satisfaction/CSAT) para manejo de missingness. |
| 013_market_lens_beverages_beer.sql | Agrega Cervezas/Bebidas alcohólicas/no alcohólicas a los fallbacks `bbs_market_subsector`/`bbs_market_category` (antes sin ninguna rama para bebidas). |
| 024_rate_model_training_stats_rpc.sql | `bbs_rate_model_training_stats` — entrena los 3 rate models de imputación (consideration/satisfaction/csat) vía SQL sobre `journey_metrics`, reemplazando el escaneo de parquet de todo el corpus en cada Push. |
| 025_fix_consideration_source_mislabel_backfill.sql | Backfill de una fila con `brand_consideration_source` mal etiquetado (bug corregido en `analytics.py`). |
| 026_capture_live_rpc_definitions.sql | Captura de gobernanza (no-op) del DDL real de `bbs_journey_table_multi`/`bbs_touchpoints_table_multi`/`bbs_tracking_series`/`bbs_network`, que solo vivían en el editor SQL de Supabase. |
| 027_market_lens_footwear.sql | Agrega Calzado/Calzado deportivo a los fallbacks `bbs_market_subsector`/`bbs_market_category` (mismo patrón que 013 para bebidas). |
| 029_brand_options_rpc.sql | `bbs_brand_options` — tuplas distintas (marca × taxonomía) uniendo `journey_metrics` y `touchpoint_metrics`, para el filtro de Brands de la Scope Bar. Sustituye el escaneo completo de touchpoints (5.01 MB → 82.7 kB en el peor caso). |
| 030_journey_table_multi_honor_response_mode.sql | `bbs_journey_table_multi` ahora materializa solo el row-set que cada `response_mode` consume; antes devolvía los tres siempre (los 3 modos pesaban lo mismo, 2.74 MB). Paridad 7/7 verificada por hash antes de aplicar. |
| 031_respondent_level_tables.sql | `respondent_demographics` + `respondent_facts` — los datos a nivel persona que la segmentación demográfica necesita, más la marca `study_catalog.has_respondent_data`. |
| 032_bbs_pct_helper.sql | `bbs_pct` — la regla de redondeo que hace que Postgres dé el mismo número que Python (dividir en float64 + redondear al par). Toda consulta que calcule porcentajes a nivel respondiente debe usarla. |
| 033_bbs_parity_check.sql | `bbs_parity_check` — arnés que recalcula desde `respondent_facts` y compara contra `journey_metrics`. Validó la fase 2 (706/706 sin diferencias) y sirve para la fase 3. |
| 035_rate_model_snapshot.sql | `bbs_round1` + `rate_model_snapshot` (formato largo) + `bbs_refresh_rate_model_snapshot` + `bbs_resolve_rate`. Instantánea de las tasas del modelo de imputación, que el Push refresca, para que una consulta filtrada pueda rellenar una métrica sin base suficiente sin pagar los 1.4 s del entrenamiento. |
| 036_journey_demographic_filters.sql | `bbs_journey_rows_filtered` + el cableado en `bbs_journey_table_multi`: los filtros de género/NSE/edad de la Scope Bar ya filtran de verdad en Journey. Sin filtro devuelve la tabla agregada tal cual (regresión verificada por hash); con filtro calcula sobre `respondent_facts`. |
| 037_touchpoints_network_tracking_filters.sql | `bbs_touchpoint_rows_filtered` + el cableado de `bbs_touchpoints_table_multi`, `bbs_network` y `bbs_tracking_series`. Cierra la fase 3: las cuatro consultas aplican género/NSE/edad. Touchpoints verificado en paridad exacta (4,620/4,620) contra legacy. |
| 038_touchpoint_conditional_metrics.sql | `bbs_refresh_touchpoint_conditional(study_ids)`: llena `touchpoint_metrics.consideration/purchase` (condicionales al recall en el touchpoint, en %), que estaban vacías. Aplicada y corrida sobre todo (9,315 filas). Se llama tras cada Push desde `finalizePush`. |
| 039_touchpoint_filtered_conditional.sql | `bbs_touchpoint_rows_filtered` con consideración y compra condicionales también bajo filtros demográficos. Recall filtrado sin cambio (verificado por hash). |
| 040_respondent_demo_cubes.sql | Filtros demográficos rápidos (B-001): mapas de bits de touchpoints (`respondent_touchpoint_bits` + `respondent_bit_index`) y `respondent_study_measures`. Su cubo de Journey se reemplazó en 041. Aplicada en producción. |
| 041_journey_bits.sql | Journey con filtro demográfico desde mapas de bits (`respondent_journey_bits`, `bbs_journey_rows_bits`); `bbs_refresh_respondent_cubes` vigente (la llama `finalizePush`); borra el cubo de 040. Aplicada en producción. |
| 042_network_brand_sources.sql | `bbs_network_brand_sources`: combinaciones marca–estudio–taxonomía para `/network` (sustituye pedir la tabla completa de touchpoints). Aplicada en producción. |
| 043_refresh_queue.sql | Cola de recálculo del Push (`bbs_refresh_queue`, `bbs_enqueue_refresh`) procesada cada minuto por `pg_cron` (`bbs_process_refresh_queue`), y `bbs_data_stamp` para la clave de la caché del gateway. Aplicada en producción. |
| 034_respondent_facts_index_fix.sql | Índice `(study_id, respondent_no)` en lugar de `(study_id)`: 320 ms → 30.9 ms en una consulta filtrada. |
| 028_market_lens_automotive_and_smartphones.sql | Agrega Automotriz (Vehículos de pasajeros/híbridos) y Tecnología→Hardware→Teléfonos celulares a los fallbacks `bbs_market_sector`/`bbs_market_subsector`/`bbs_market_category` — primeras categorías con `market_sector` propio ("Automotive"/"Technology") en vez de heredar el genérico de su sector estándar. |

## [data/](data/) — warehouse local (no trackeado en git)
Ver detalle en [CLAUDE.md](CLAUDE.md) § "Datos locales". Contiene `landing/` (`.sav` fuente),
`warehouse/raw`, `warehouse/curated` (marts por `study_id=...`), `warehouse/demographics`,
`warehouse/study_config`, `warehouse/taxonomy`, `warehouse/mapping`, y `warehouse.duckdb`.

El mismo árbol vive en el bucket `bbs-pipeline` de Supabase Storage, que es lo que lee
`services/api` en producción. Dos notas del 2026-09-02:
- `warehouse/mapping/question_map_v0.csv` **ya no existe**: era un volcado derivado del
  `question_map.parquet` de cada estudio que 4 rutas reescribían entero sin locking. Copia en
  `warehouse/_archive/question_map_v0.2026-09-02.csv`.
- `warehouse/_archive/` es el prefijo donde se guardan respaldos puntuales antes de un borrado
  (hoy: el CSV retirado y la config del estudio `20230713_hdi_ddbb` eliminado).
