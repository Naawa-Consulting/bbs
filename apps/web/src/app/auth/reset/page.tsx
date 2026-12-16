"use client";

import { FormEvent, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { createSupabaseBrowserClient } from "../../../lib/supabase/browser";
import { useLang } from "../../../lib/i18n";
import { authErrorPair } from "../../../lib/server-messages";

// Mensajes como pareja { es, en } para que sigan el idioma si se cambia con el mensaje en pantalla;
// los errores de Supabase se traducen por su código (`authErrorPair`).
type Msg = string | { es: string; en: string };

export default function ResetPasswordPage() {
  const router = useRouter();
  const { lang, t } = useLang();
  const show = (msg: Msg) => (typeof msg === "string" ? msg : msg[lang]);
  const searchParams = useSearchParams();
  const nextPath = useMemo(() => searchParams.get("next") || "/journey", [searchParams]);

  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [message, setMessage] = useState<Msg | null>(null);
  const [error, setError] = useState<Msg | null>(null);
  const [loading, setLoading] = useState(false);
  const [sessionReady, setSessionReady] = useState(false);

  useEffect(() => {
    const supabase = createSupabaseBrowserClient();
    supabase.auth.getSession().then(({ data }) => {
      if (data.session) setSessionReady(true);
    });
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if ((event === "PASSWORD_RECOVERY" || event === "SIGNED_IN") && session) {
        setSessionReady(true);
      }
    });
    return () => subscription.unsubscribe();
  }, []);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setMessage(null);

    if (!sessionReady) {
      setError({ es: "Abre esta página desde el enlace de recuperación del correo.", en: "Open this page from the email recovery link." });
      return;
    }
    if (password.length < 8) {
      setError({ es: "La contraseña debe tener al menos 8 caracteres.", en: "Password must be at least 8 characters." });
      return;
    }
    if (password !== confirmPassword) {
      setError({ es: "Las contraseñas no coinciden.", en: "Passwords do not match." });
      return;
    }

    setLoading(true);
    try {
      const supabase = createSupabaseBrowserClient();
      const { error: updateError } = await supabase.auth.updateUser({ password });
      if (updateError) {
        setError(authErrorPair(updateError, { es: "No se pudo actualizar la contraseña.", en: "Unable to update password." }));
        return;
      }
      setMessage({ es: "Contraseña actualizada. Redirigiendo…", en: "Password updated successfully. Redirecting…" });
      setTimeout(() => router.replace(nextPath), 900);
    } catch (err) {
      setError(authErrorPair(err, { es: "No se pudo actualizar la contraseña.", en: "Unable to update password." }));
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="mx-auto mt-16 max-w-md border border-filete bg-white p-6">
      <h1 className="m-0 text-[28px] font-semibold leading-tight tracking-[-0.01em] text-tinta">{t("Define tu contraseña", "Set your password")}</h1>
      <p className="m-0 mt-1.5 font-serif text-[15px] text-prosa">
        {t("Completa la configuración inicial o restablece tu contraseña.", "Complete first-time setup or reset your password.")}
      </p>

      <form className="mt-5 space-y-3" onSubmit={handleSubmit}>
        <input
          type="password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          placeholder={t("Nueva contraseña", "New password")}
          className="h-11 w-full border border-borde px-3 text-sm outline-none focus-visible:border-marca"
        />
        <input
          type="password"
          value={confirmPassword}
          onChange={(event) => setConfirmPassword(event.target.value)}
          placeholder={t("Confirma la contraseña", "Confirm password")}
          className="h-11 w-full border border-borde px-3 text-sm outline-none focus-visible:border-marca"
        />
        <button
          type="submit"
          disabled={loading || !sessionReady}
          className="h-11 w-full bg-marca px-3 text-sm font-medium text-white hover:bg-tinta disabled:opacity-60"
        >
          {loading ? t("Guardando…", "Saving…") : t("Guardar contraseña", "Save password")}
        </button>
        {!sessionReady ? (
          <p className="text-xs text-gris">{t("Esperando una sesión de recuperación válida…", "Waiting for a valid recovery session…")}</p>
        ) : null}
        {message ? <p className="text-sm text-marca">{show(message)}</p> : null}
        {error ? <p className="text-sm text-terracota">{show(error)}</p> : null}
      </form>
    </div>
  );
}
