// Mensajes que llegan del backend (FastAPI, gateway, Supabase Auth) en un solo idioma, casi siempre
// inglés. Aquí se traducen los conocidos; uno desconocido se sustituye por el mensaje genérico del
// llamador, porque suele ser técnico (timeouts, códigos HTTP) y no le dice nada útil a quien usa la
// plataforma. Sin "use client": sirve en cualquier lado.

import { pick, type Lang } from "./i18n-shared";

export type LocalizedText = { es: string; en: string };

const KNOWN_MESSAGES: Record<string, LocalizedText> = {
  // Network (FastAPI, modo legacy)
  "No curated studies available for the selected filters.": {
    es: "No hay estudios disponibles para los filtros seleccionados.",
    en: "No studies available for the selected filters.",
  },
  "No touchpoint data available for the selected filters.": {
    es: "No hay datos de touchpoints para los filtros seleccionados.",
    en: "No touchpoint data available for the selected filters.",
  },
  // Tendencias (FastAPI, modo legacy)
  "No temporal data available for the selected scope.": {
    es: "No hay datos en el tiempo para el alcance seleccionado.",
    en: "No data over time for the selected scope.",
  },
  // Gateway (modo supabase)
  "No studies allowed for current user scope.": {
    es: "Tu acceso no incluye estudios para esta selección.",
    en: "Your access does not include studies for this selection.",
  },
  "Unexpected API payload.": {
    es: "El servidor respondió con datos inesperados.",
    en: "The server returned unexpected data.",
  },
  // Navegador sin conexión
  "Failed to fetch": {
    es: "No hay conexión con el servidor. Revisa tu red e inténtalo de nuevo.",
    en: "Could not reach the server. Check your connection and try again.",
  },
};

// Supabase Auth: se traduce por `code` (estable), no por el texto.
const AUTH_CODES: Record<string, LocalizedText> = {
  invalid_credentials: { es: "Correo o contraseña incorrectos.", en: "Incorrect email or password." },
  email_not_confirmed: {
    es: "Tu correo aún no está confirmado. Revisa tu bandeja de entrada.",
    en: "Your email is not confirmed yet. Check your inbox.",
  },
  user_not_found: { es: "No hay una cuenta con ese correo.", en: "There is no account with that email." },
  user_banned: { es: "Esta cuenta está suspendida.", en: "This account is suspended." },
  email_address_invalid: { es: "El correo no es válido.", en: "The email address is not valid." },
  same_password: {
    es: "La contraseña nueva debe ser distinta de la actual.",
    en: "The new password must be different from the current one.",
  },
  weak_password: {
    es: "La contraseña es demasiado débil. Usa una más larga o con más variedad de caracteres.",
    en: "The password is too weak. Use a longer one or more varied characters.",
  },
  over_email_send_rate_limit: {
    es: "Se enviaron demasiados correos. Espera unos minutos e inténtalo de nuevo.",
    en: "Too many emails sent. Wait a few minutes and try again.",
  },
  over_request_rate_limit: {
    es: "Demasiados intentos. Espera unos minutos e inténtalo de nuevo.",
    en: "Too many attempts. Wait a few minutes and try again.",
  },
  session_not_found: {
    es: "Tu sesión venció. Abre de nuevo el enlace del correo.",
    en: "Your session expired. Open the email link again.",
  },
  session_expired: {
    es: "Tu sesión venció. Abre de nuevo el enlace del correo.",
    en: "Your session expired. Open the email link again.",
  },
  otp_expired: {
    es: "El enlace venció o ya se usó. Pide uno nuevo.",
    en: "The link expired or was already used. Request a new one.",
  },
  request_timeout: {
    es: "El servidor tardó demasiado en responder. Inténtalo de nuevo.",
    en: "The server took too long to respond. Try again.",
  },
};

/** Traducción de un mensaje conocido del backend, o null si no se conoce. */
export function knownServerMessage(raw: unknown): LocalizedText | null {
  if (typeof raw !== "string") return null;
  const text = raw.trim();
  if (!text) return null;
  if (KNOWN_MESSAGES[text]) return KNOWN_MESSAGES[text];
  if (/^NetworkError\b|^Load failed$/i.test(text)) return KNOWN_MESSAGES["Failed to fetch"];
  if (/statement timeout|canceling statement/i.test(text)) {
    return {
      es: "La consulta tardó demasiado. Inténtalo de nuevo o acota los filtros.",
      en: "The query took too long. Try again or narrow the filters.",
    };
  }
  return null;
}

/** Mensaje del backend en el idioma de la interfaz; si no se conoce, el genérico del llamador. */
export function localizeServerMessage(lang: Lang, raw: unknown, fallback: LocalizedText): string {
  const known = knownServerMessage(raw);
  return known ? known[lang] : pick(lang, fallback.es, fallback.en);
}

/**
 * Para avisos informativos (meta.warning, empty_reason): traduce los conocidos y deja pasar tal cual los
 * desconocidos, porque ocultarlos perdería información sobre los datos.
 */
export function localizeServerNotice(lang: Lang, raw: string): string {
  const known = knownServerMessage(raw);
  return known ? known[lang] : raw;
}

/** Igual que `knownServerMessage`, pero como pareja para guardar en estado y seguir el cambio de idioma. */
export function serverMessagePair(raw: unknown, fallback: LocalizedText): LocalizedText {
  return knownServerMessage(raw) ?? fallback;
}

/** Error de Supabase Auth como pareja es/en, por su `code`; si no se conoce, el genérico. */
export function authErrorPair(error: unknown, fallback: LocalizedText): LocalizedText {
  const code = error && typeof error === "object" && "code" in error ? (error as { code?: unknown }).code : null;
  if (typeof code === "string" && AUTH_CODES[code]) return AUTH_CODES[code];
  const message = error instanceof Error ? error.message : error && typeof error === "object" && "message" in error ? (error as { message?: unknown }).message : null;
  return serverMessagePair(message, fallback);
}
