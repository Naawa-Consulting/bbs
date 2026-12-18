// Lógica pura del centro de usuarios (B-020/B-021): estado visible de una cuenta e idioma de sus correos.

export type AuthAdminUser = {
  id?: string;
  email?: string | null;
  created_at?: string | null;
  invited_at?: string | null;
  confirmed_at?: string | null;
  email_confirmed_at?: string | null;
  last_sign_in_at?: string | null;
  banned_until?: string | null;
  user_metadata?: Record<string, unknown> | null;
};

/** invited: nunca ha entrado (invitación sin aceptar) · active: ya entró · disabled: bloqueada desde Admin */
export type AdminUserStatus = "invited" | "active" | "disabled";

export function isBanned(user: AuthAdminUser, now = Date.now()) {
  if (!user.banned_until) return false;
  const until = Date.parse(user.banned_until);
  return Number.isNaN(until) ? true : until > now;
}

export function adminUserStatus(user: AuthAdminUser, now = Date.now()): AdminUserStatus {
  if (isBanned(user, now)) return "disabled";
  return user.last_sign_in_at ? "active" : "invited";
}

/** Correo confirmado: Supabase ya no acepta reinvitarlo; se le manda un enlace de contraseña (recovery). */
export function isEmailConfirmed(user: AuthAdminUser) {
  return Boolean(user.email_confirmed_at || user.confirmed_at);
}

/** Idioma de los correos de Supabase: las plantillas leen `user_metadata.lang` (`{{ .Data.lang }}`). */
export function emailLang(value: unknown): "es" | "en" {
  return value === "es" ? "es" : "en";
}
