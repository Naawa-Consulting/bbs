import { NextRequest, NextResponse } from "next/server";
import { revalidateTag, unstable_cache } from "next/cache";

export type DataSource = "legacy" | "supabase";

export function getDataSource(): DataSource {
  const raw = (process.env.BBS_DATA_SOURCE || "legacy").toLowerCase();
  return raw === "supabase" ? "supabase" : "legacy";
}

function getLegacyBaseUrl() {
  return (
    process.env.LEGACY_API_BASE_URL ||
    process.env.NEXT_PUBLIC_API_BASE_URL ||
    "http://localhost:8000"
  ).replace(/\/+$/, "");
}

function ensureSupabaseConfig() {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRole = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceRole) {
    throw new Error("Supabase is not configured. Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY.");
  }
  return { url: url.replace(/\/+$/, ""), serviceRole };
}

async function readJsonSafe(response: Response) {
  const text = await response.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return { detail: text };
  }
}

export async function forwardLegacy(
  request: NextRequest,
  pathWithQuery: string,
  options?: { method?: "GET" | "POST" }
) {
  const base = getLegacyBaseUrl();
  const method = options?.method || request.method || "GET";
  const headers: Record<string, string> = {};
  const contentType = request.headers.get("content-type");
  if (contentType) headers["content-type"] = contentType;
  if (process.env.INTERNAL_API_KEY) {
    headers["x-internal-api-key"] = process.env.INTERNAL_API_KEY;
  }
  const body = method === "POST" ? await request.text() : undefined;
  const response = await fetch(`${base}${pathWithQuery}`, {
    method,
    headers,
    body,
    cache: "no-store",
  });
  const responseContentType = response.headers.get("content-type") || "";
  if (!responseContentType.includes("application/json")) {
    // Non-JSON responses (e.g. the mapping CSV template download) must pass through
    // as-is — wrapping them in NextResponse.json would corrupt the file.
    const buffer = await response.arrayBuffer();
    return new NextResponse(buffer, {
      status: response.status,
      headers: { "content-type": responseContentType || "application/octet-stream" },
    });
  }
  const data = await readJsonSafe(response);
  return NextResponse.json(data, { status: response.status });
}

/**
 * Caché de respuestas de las RPC de solo lectura (B-024). La base (Supabase Micro, CPU compartida) se
 * satura con varias consultas filtradas a la vez; con la caché, una combinación de filtros se calcula
 * una vez y después sale de la caché de datos de Vercel (compartida entre instancias).
 *
 * - La clave es la función + el payload exacto. El payload ya trae los estudios permitidos y el modo de
 *   marcas del usuario, y la privacidad de marcas se aplica después (withBrandPrivacy), así que la
 *   respuesta cacheada no depende de quién la pidió.
 * - Solo se cachean respuestas correctas; los errores siempre vuelven a la base.
 * - Entradas de más de 2 MB no se guardan (límite de Vercel): esas consultas siguen yendo a la base.
 * - Se invalida con invalidateBbsDataCache() al cambiar datos (Push, publicar versión, borrar estudio)
 *   y, para los recálculos en segundo plano, con el sello de datos en la clave (getDataStamp);
 *   además vence sola a la hora (sirve la copia vencida mientras recalcula en segundo plano).
 */
export const BBS_DATA_CACHE_TAG = "bbs-data";
const CACHE_SECONDS = 3600;
const CACHEABLE_RPCS = new Set([
  "bbs_network",
  "bbs_network_brand_sources",
  "bbs_journey_table_multi",
  "bbs_touchpoints_table_multi",
  "bbs_tracking_series",
  "bbs_brand_options",
  "bbs_filters_options_brands",
  "bbs_filters_options_date",
  "bbs_filters_options_demographics",
  "bbs_filters_options_studies",
  "bbs_filters_options_taxonomy",
]);

class RpcFailure extends Error {
  constructor(
    readonly status: number,
    readonly data: unknown
  ) {
    super(`Supabase RPC failed (${status})`);
  }
}

/** Borra todas las respuestas cacheadas de las RPC de análisis. Llamar después de cambiar datos. */
export function invalidateBbsDataCache() {
  try {
    revalidateTag(BBS_DATA_CACHE_TAG);
  } catch (error) {
    console.warn("[bbs-cache] No se pudo invalidar la caché de datos.", error);
  }
}

/**
 * Sello de datos (supabase/sql/043): cambia cuando la cola de recálculo de pg_cron encola o termina un
 * estudio. Va en la clave de la caché porque esos recálculos ocurren fuera de esta app y no pueden
 * llamar a invalidateBbsDataCache(). Se pide como mucho cada 30 s por instancia.
 */
const STAMP_TTL_MS = 30_000;
let stampCache: { value: string; at: number } | null = null;
async function getDataStamp(): Promise<string> {
  if (stampCache && Date.now() - stampCache.at < STAMP_TTL_MS) return stampCache.value;
  try {
    const { response, data } = await callSupabaseRpcUncached("bbs_data_stamp", {});
    const value = response.ok && typeof data === "string" ? data : "?";
    if (response.ok) stampCache = { value, at: Date.now() };
    return value;
  } catch {
    return "?";
  }
}

export async function callSupabaseRpc(functionName: string, payload: Record<string, unknown>) {
  if (!CACHEABLE_RPCS.has(functionName) || process.env.BBS_DATA_CACHE === "off") {
    return callSupabaseRpcUncached(functionName, payload);
  }
  const stamp = await getDataStamp();
  if (stamp === "?") return callSupabaseRpcUncached(functionName, payload);
  const load = unstable_cache(
    async () => {
      const { response, data } = await callSupabaseRpcUncached(functionName, payload);
      if (!response.ok) throw new RpcFailure(response.status, data);
      return data;
    },
    ["bbs-rpc", stamp, functionName, JSON.stringify(payload)],
    { revalidate: CACHE_SECONDS, tags: [BBS_DATA_CACHE_TAG] }
  );
  try {
    const data = await load();
    return { response: new Response(null, { status: 200 }), data };
  } catch (error) {
    if (error instanceof RpcFailure) {
      return { response: new Response(null, { status: error.status }), data: error.data };
    }
    throw error;
  }
}

async function callSupabaseRpcUncached(functionName: string, payload: Record<string, unknown>) {
  const { url, serviceRole } = ensureSupabaseConfig();
  const response = await fetch(`${url}/rest/v1/rpc/${functionName}`, {
    method: "POST",
    headers: {
      apikey: serviceRole,
      Authorization: `Bearer ${serviceRole}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
    cache: "no-store",
  });
  const data = await readJsonSafe(response);
  return { response, data };
}

export async function handleWithDataSource(
  request: NextRequest,
  pathWithQuery: string,
  supabaseFn: string,
  supabasePayload: Record<string, unknown>,
  options?: { method?: "GET" | "POST" }
) {
  if (getDataSource() === "legacy") {
    return forwardLegacy(request, pathWithQuery, options);
  }

  try {
    const { response, data } = await callSupabaseRpc(supabaseFn, supabasePayload);
    if (!response.ok) {
      return NextResponse.json(
        {
          detail:
            (data as { message?: string; detail?: string } | null)?.message ||
            (data as { message?: string; detail?: string } | null)?.detail ||
            `Supabase RPC ${supabaseFn} failed`,
        },
        { status: response.status || 500 }
      );
    }
    return NextResponse.json(data);
  } catch (error) {
    const detail = error instanceof Error ? error.message : "Unexpected data source error";
    return NextResponse.json({ detail }, { status: 500 });
  }
}
