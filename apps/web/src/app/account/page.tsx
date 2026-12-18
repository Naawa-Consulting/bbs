"use client";

import { FormEvent, useEffect, useState } from "react";
import { createSupabaseBrowserClient } from "../../lib/supabase/browser";
import { useLang, type Lang } from "../../lib/i18n";
import { authErrorPair } from "../../lib/server-messages";

// Mi cuenta (B-021): cambio de contraseña con sesión iniciada e idioma de los correos de la plataforma.
// Se pide la contraseña actual y se comprueba antes de cambiarla, para que una sesión abierta en un
// equipo ajeno no baste para quedarse con la cuenta.

type Msg = { es: string; en: string };

export default function AccountPage() {
  const { t, lang } = useLang();
  const show = (msg: Msg) => msg[lang];
  const authEnabled = (process.env.NEXT_PUBLIC_BBS_AUTH_MODE || "off").toLowerCase() === "supabase";
  const [email, setEmail] = useState<string | null>(null);
  const [mailLang, setMailLang] = useState<Lang>(lang);
  const [current, setCurrent] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<Msg | null>(null);
  const [error, setError] = useState<Msg | null>(null);
  const [langSaved, setLangSaved] = useState(false);

  useEffect(() => {
    if (!authEnabled) return;
    const supabase = createSupabaseBrowserClient();
    supabase.auth.getUser().then(({ data }) => {
      setEmail(data.user?.email ?? null);
      const stored = data.user?.user_metadata?.lang;
      if (stored === "es" || stored === "en") setMailLang(stored);
    });
  }, [authEnabled]);

  async function handlePassword(event: FormEvent) {
    event.preventDefault();
    setMessage(null);
    setError(null);
    if (password.length < 8) {
      setError({ es: "La contraseña debe tener al menos 8 caracteres.", en: "Password must be at least 8 characters." });
      return;
    }
    if (password !== confirm) {
      setError({ es: "Las contraseñas no coinciden.", en: "Passwords do not match." });
      return;
    }
    if (password === current) {
      setError({ es: "La nueva contraseña debe ser distinta de la actual.", en: "The new password must differ from the current one." });
      return;
    }
    if (!email) return;
    setSaving(true);
    try {
      const supabase = createSupabaseBrowserClient();
      const check = await supabase.auth.signInWithPassword({ email, password: current });
      if (check.error) {
        setError({ es: "La contraseña actual no es correcta.", en: "The current password is incorrect." });
        return;
      }
      const { error: updateError } = await supabase.auth.updateUser({ password, data: { lang: mailLang } });
      if (updateError) {
        setError(authErrorPair(updateError, { es: "No se pudo cambiar la contraseña.", en: "Unable to change the password." }));
        return;
      }
      setCurrent("");
      setPassword("");
      setConfirm("");
      setMessage({ es: "Contraseña actualizada.", en: "Password updated." });
    } catch (err) {
      setError(authErrorPair(err, { es: "No se pudo cambiar la contraseña.", en: "Unable to change the password." }));
    } finally {
      setSaving(false);
    }
  }

  async function handleMailLang(value: Lang) {
    setMailLang(value);
    setLangSaved(false);
    const supabase = createSupabaseBrowserClient();
    const { error: updateError } = await supabase.auth.updateUser({ data: { lang: value } });
    if (!updateError) setLangSaved(true);
  }

  const inputClass = "h-11 w-full border border-borde bg-white px-3 text-sm outline-none focus-visible:border-marca";

  if (!authEnabled) {
    return (
      <main className="py-8">
        <div className="main-surface p-6">
          <h1 className="m-0 text-[40px] font-semibold leading-[1.1] tracking-[-0.02em]">{t("Mi cuenta", "My account")}</h1>
          <p className="mt-2 text-sm text-gris">
            {t("El inicio de sesión está apagado en este entorno.", "Sign-in is turned off in this environment.")}
          </p>
        </div>
      </main>
    );
  }

  return (
    <main className="space-y-8">
      <section className="flex flex-col gap-3.5">
        <h1 className="m-0 text-[40px] font-semibold leading-[1.1] tracking-[-0.02em]">{t("Mi cuenta", "My account")}</h1>
        <p className="m-0 font-serif text-[17px] text-prosa">{email ?? "…"}</p>
      </section>

      <section className="grid gap-6 lg:grid-cols-2">
        <form className="main-surface space-y-3 p-6" onSubmit={handlePassword}>
          <h2 className="m-0 text-[28px] font-medium leading-tight tracking-[-0.01em]">{t("Cambiar contraseña", "Change password")}</h2>
          <input
            type="password"
            autoComplete="current-password"
            className={inputClass}
            placeholder={t("Contraseña actual", "Current password")}
            value={current}
            onChange={(event) => setCurrent(event.target.value)}
          />
          <input
            type="password"
            autoComplete="new-password"
            className={inputClass}
            placeholder={t("Nueva contraseña (mínimo 8 caracteres)", "New password (at least 8 characters)")}
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />
          <input
            type="password"
            autoComplete="new-password"
            className={inputClass}
            placeholder={t("Confirma la nueva contraseña", "Confirm the new password")}
            value={confirm}
            onChange={(event) => setConfirm(event.target.value)}
          />
          <button
            type="submit"
            disabled={saving || !current || !password || !confirm}
            className="h-11 bg-marca px-[18px] text-sm font-medium text-white hover:bg-tinta disabled:opacity-60"
          >
            {saving ? t("Guardando…", "Saving…") : t("Cambiar contraseña", "Change password")}
          </button>
          {message ? <p className="m-0 text-sm text-marca">{show(message)}</p> : null}
          {error ? <p className="m-0 text-sm text-terracota">{show(error)}</p> : null}
          <p className="m-0 text-xs text-gris">
            {t(
              "¿Olvidaste la actual? Cierra sesión y usa «Recuperar contraseña» en la pantalla de acceso.",
              "Forgot the current one? Sign out and use “Recover password” on the sign-in screen."
            )}
          </p>
        </form>

        <div className="main-surface space-y-3 p-6">
          <h2 className="m-0 text-[28px] font-medium leading-tight tracking-[-0.01em]">{t("Idioma de los correos", "Email language")}</h2>
          <p className="m-0 text-sm text-prosa">
            {t(
              "Los correos de la plataforma (recuperar contraseña, avisos de acceso) te llegarán en este idioma.",
              "Platform emails (password recovery, access notices) will reach you in this language."
            )}
          </p>
          <select className={inputClass} value={mailLang} onChange={(event) => void handleMailLang(event.target.value as Lang)}>
            <option value="es">Español</option>
            <option value="en">English</option>
          </select>
          {langSaved ? <p className="m-0 text-sm text-marca">{t("Guardado.", "Saved.")}</p> : null}
        </div>
      </section>
    </main>
  );
}
