// Modo marcas compartido entre Journey y Network (B-018). Precedencia: `brands_mode` de la URL (compartible)
// > parámetro heredado de la página (`journey_brands=1` / `network_brands=enable|disable`) > preferencia
// guardada en el navegador > apagado. El permiso de marcas se aplica aparte (y en el servidor).

export type BrandsMode = "enable" | "disable";
export type BrandsPage = "journey" | "network";

export const BRANDS_MODE_STORAGE_KEY = "bbs_brands_mode";

const isMode = (value: string | null | undefined): value is BrandsMode => value === "enable" || value === "disable";

export function resolveBrandsMode(params: URLSearchParams, page: BrandsPage, stored: string | null): BrandsMode {
  const shared = params.get("brands_mode");
  if (isMode(shared)) return shared;
  if (page === "journey" && params.get("journey_brands") === "1") return "enable";
  if (page === "network") {
    const legacy = params.get("network_brands");
    if (isMode(legacy)) return legacy;
  }
  return isMode(stored) ? stored : "disable";
}

/**
 * Si la URL no dice nada del modo marcas y hay una preferencia guardada, devuelve los parámetros con esa
 * preferencia escrita (compartida y heredados), para que la URL se pueda compartir tal cual. Si no hay que
 * cambiar nada, null.
 */
export function brandsModeParamsFromStorage(params: URLSearchParams, stored: string | null): URLSearchParams | null {
  if (params.has("brands_mode") || params.has("journey_brands") || params.has("network_brands")) return null;
  if (!isMode(stored)) return null;
  const next = new URLSearchParams(params.toString());
  next.set("brands_mode", stored);
  next.set("network_brands", stored);
  if (stored === "enable") next.set("journey_brands", "1");
  else next.delete("journey_brands");
  return next;
}
