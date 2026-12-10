/**
 * Alias opacos de estudio (B-023). Los `study_id` nombran a la marca que encargó el estudio
 * (p. ej. `20220803_waldos_ddbb_w02`), así que para quien no tiene permiso de marcas se sustituyen por
 * `st_<hmac>` en las respuestas y se traducen de vuelta al ID real en las peticiones. El alias es estable
 * (las URLs compartidas siguen funcionando) y no se puede revertir sin la clave del servidor.
 */
import { createHmac } from "node:crypto";
import { supabaseAdminPostgrest } from "./supabase-admin";

const ALIAS_PREFIX = "st_";
const CACHE_TTL_MS = 5 * 60 * 1000;

function aliasSecret(): string {
  return (
    process.env.BBS_STUDY_ALIAS_SECRET ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    "bbs-local-study-alias"
  );
}

export function studyAlias(studyId: string): string {
  const digest = createHmac("sha256", aliasSecret()).update(studyId).digest("hex");
  return `${ALIAS_PREFIX}${digest.slice(0, 12)}`;
}

export const looksLikeStudyAlias = (value: string) => /^st_[0-9a-f]{12}$/.test(value.trim());

export type StudyAliasMap = {
  toAlias: Map<string, string>;
  toReal: Map<string, string>;
};

let cached: { map: StudyAliasMap; expiresAt: number } | null = null;

function remember(map: StudyAliasMap, studyId: string): string {
  const existing = map.toAlias.get(studyId);
  if (existing) return existing;
  const alias = studyAlias(studyId);
  map.toAlias.set(studyId, alias);
  map.toReal.set(alias, studyId);
  return alias;
}

/** Mapa ID real ↔ alias de todos los estudios del catálogo (caché en memoria de 5 minutos). */
export async function loadStudyAliasMap(): Promise<StudyAliasMap> {
  if (cached && cached.expiresAt > Date.now()) return cached.map;
  const map: StudyAliasMap = cached?.map ?? { toAlias: new Map(), toReal: new Map() };
  try {
    const { response, data } = await supabaseAdminPostgrest("study_catalog?select=study_id");
    if (response.ok && Array.isArray(data)) {
      for (const row of data as Array<{ study_id?: unknown }>) {
        if (typeof row.study_id === "string" && row.study_id.trim()) remember(map, row.study_id.trim());
      }
    }
  } catch {
    // Sin catálogo los alias siguen funcionando para los IDs vistos en respuestas; un alias desconocido
    // no se traduce y la consulta no encuentra el estudio (falla cerrada).
  }
  cached = { map, expiresAt: Date.now() + CACHE_TTL_MS };
  return map;
}

const dealiasOne = (map: StudyAliasMap, value: string) => {
  const trimmed = value.trim();
  return looksLikeStudyAlias(trimmed) ? map.toReal.get(trimmed) ?? trimmed : trimmed;
};

/** Traduce alias → ID real en un CSV o arreglo; los IDs reales pasan sin cambio. */
export function dealiasStudyIds(map: StudyAliasMap, value: unknown): unknown {
  if (typeof value === "string") {
    return value
      .split(",")
      .map((part) => part.trim())
      .filter(Boolean)
      .map((part) => dealiasOne(map, part))
      .join(",");
  }
  if (Array.isArray(value)) {
    return value.map((item) => (typeof item === "string" ? dealiasOne(map, item) : item));
  }
  return value;
}

const STUDY_KEYS = new Set(["study_id", "studyId"]);
const STUDY_NAME_KEYS = new Set(["study_name", "studyName"]);

/**
 * Reemplaza en profundidad cualquier ID de estudio por su alias: valores exactos, partes de un CSV y los
 * campos `study_id`/`studyId` aunque el ID no esté en el catálogo. `study_name` pasa a ser el alias.
 */
export function aliasStudyIdsDeep(value: unknown, map: StudyAliasMap): unknown {
  const aliasString = (text: string): string => {
    const exact = map.toAlias.get(text);
    if (exact) return exact;
    if (text.includes(",")) {
      const parts = text.split(",");
      if (parts.some((part) => map.toAlias.has(part.trim()))) {
        return parts.map((part) => map.toAlias.get(part.trim()) ?? part).join(",");
      }
    }
    return text;
  };

  const walk = (node: unknown): unknown => {
    if (typeof node === "string") return aliasString(node);
    if (Array.isArray(node)) return node.map(walk);
    if (!node || typeof node !== "object") return node;
    const out: Record<string, unknown> = {};
    const record = node as Record<string, unknown>;
    for (const [key, child] of Object.entries(record)) {
      if (STUDY_KEYS.has(key) && typeof child === "string" && child.trim()) {
        out[key] = looksLikeStudyAlias(child) ? child : remember(map, child.trim());
      } else if (STUDY_NAME_KEYS.has(key)) {
        const id = record.study_id ?? record.studyId;
        out[key] =
          typeof id === "string" && id.trim()
            ? looksLikeStudyAlias(id)
              ? id
              : remember(map, id.trim())
            : null;
      } else {
        out[key] = walk(child);
      }
    }
    return out;
  };

  return walk(value);
}
