"use client";

import { FormEvent, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { createSupabaseBrowserClient } from "../../lib/supabase/browser";
import { useLang } from "../../lib/i18n";
import { authErrorPair, type LocalizedText } from "../../lib/server-messages";

export default function AuthPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { t, lang } = useLang();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<LocalizedText | string | null>(null);
  const [loadingLogin, setLoadingLogin] = useState(false);
  const [loadingRecovery, setLoadingRecovery] = useState(false);
  const [enabled, setEnabled] = useState(true);

  const nextPath = useMemo(() => searchParams.get("next") || "/journey", [searchParams]);

  // El callback redirige aquí con ?error=invalid_or_expired_link si el enlace del correo no sirve.
  useEffect(() => {
    if (searchParams.get("error") === "invalid_or_expired_link") {
      setError({
        es: "El enlace venció o ya se usó. Pide uno nuevo con «Recuperar contraseña» o pide otra invitación.",
        en: "The link expired or was already used. Request a new one with “Recover password” or ask for another invitation.",
      });
    }
  }, [searchParams]);

  useEffect(() => {
    setEnabled((process.env.NEXT_PUBLIC_BBS_AUTH_MODE || "off").toLowerCase() === "supabase");
  }, []);

  useEffect(() => {
    if (!enabled) return;
    const supabase = createSupabaseBrowserClient();
    const hash = typeof window !== "undefined" ? window.location.hash.replace(/^#/, "") : "";
    const hashParams = new URLSearchParams(hash);
    const accessToken = hashParams.get("access_token");
    const refreshToken = hashParams.get("refresh_token");
    const tokenType = hashParams.get("type");

    if (accessToken && refreshToken) {
      supabase.auth
        .setSession({ access_token: accessToken, refresh_token: refreshToken })
        .then(() => {
          const isPasswordSetupFlow = tokenType === "invite" || tokenType === "recovery";
          if (isPasswordSetupFlow) {
            router.replace(`/auth/reset?next=${encodeURIComponent(nextPath)}`);
            return;
          }
          router.replace(nextPath);
        });
      return;
    }

    supabase.auth.getUser().then(({ data }) => {
      if (data.user) router.replace(nextPath);
    });
  }, [enabled, nextPath, router]);

  async function handleLogin(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setMessage(null);
    if (!email.trim() || !password.trim()) {
      setError(t("Escribe tu correo y contraseña.", "Enter your email and password."));
      return;
    }
    setLoadingLogin(true);
    try {
      const supabase = createSupabaseBrowserClient();
      const { error: signInError } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });
      if (signInError) {
        setError(authErrorPair(signInError, { es: "No se pudo iniciar sesión.", en: "Unable to sign in." }));
      } else {
        router.replace(nextPath);
      }
    } catch (err) {
      setError(authErrorPair(err, { es: "No se pudo iniciar sesión.", en: "Unable to sign in." }));
    } finally {
      setLoadingLogin(false);
    }
  }

  async function handleSendRecovery() {
    setError(null);
    setMessage(null);
    if (!email.trim()) {
      setError(
        t(
          "Escribe tu correo para enviarte el enlace de recuperación de contraseña.",
          "Enter your email to send password recovery link."
        )
      );
      return;
    }
    setLoadingRecovery(true);
    try {
      const supabase = createSupabaseBrowserClient();
      const redirectTo = `${window.location.origin}/auth/reset?next=${encodeURIComponent(nextPath)}`;
      const { error: recoveryError } = await supabase.auth.resetPasswordForEmail(email.trim(), {
        redirectTo,
      });
      if (recoveryError) {
        setError(authErrorPair(recoveryError, { es: "No se pudo enviar el enlace de recuperación.", en: "Unable to send recovery link." }));
      } else {
        setMessage(t("Enlace de recuperación enviado. Revisa tu correo.", "Recovery link sent. Check your email."));
      }
    } catch (err) {
      setError(authErrorPair(err, { es: "No se pudo enviar el enlace de recuperación.", en: "Unable to send recovery link." }));
    } finally {
      setLoadingRecovery(false);
    }
  }

  return (
    <div className="mx-auto mt-16 max-w-md border border-filete bg-white p-8">
      <div className="flex items-center gap-3 border-b border-filete pb-5">
        <img src="/brand/naawa-logo.svg" alt="naawa" width={64} height={21} className="block h-auto w-16" />
        <span className="text-sm font-semibold tracking-[0.08em] text-tinta">BBS</span>
      </div>
      <h1 className="m-0 mt-6 text-[28px] font-semibold leading-tight tracking-[-0.01em] text-tinta">
        {t("Iniciar sesión", "Sign in")}
      </h1>
      <p className="m-0 mt-2 font-serif text-[15px] leading-relaxed text-prosa">
        {t("Inicia sesión con tu correo y contraseña.", "Sign in with email and password.")}
      </p>

      {!enabled ? (
        <p className="m-0 mt-5 bg-niebla px-4 py-3 font-serif text-sm leading-relaxed text-prosa">
          {t(
            "El modo de autenticación está desactivado. Define `BBS_AUTH_MODE=supabase` y `NEXT_PUBLIC_BBS_AUTH_MODE=supabase`.",
            "Auth mode is disabled. Set `BBS_AUTH_MODE=supabase` and `NEXT_PUBLIC_BBS_AUTH_MODE=supabase`."
          )}
        </p>
      ) : (
        <form className="mt-6 space-y-3" onSubmit={handleLogin}>
          <input
            type="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            placeholder={t("tu@empresa.com", "you@company.com")}
            aria-label={t("Correo", "Email")}
            className="h-11 w-full border border-borde bg-white px-3 text-sm text-tinta outline-none focus-visible:border-marca"
          />
          <input
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            placeholder={t("Contraseña", "Password")}
            aria-label={t("Contraseña", "Password")}
            className="h-11 w-full border border-borde bg-white px-3 text-sm text-tinta outline-none focus-visible:border-marca"
          />
          <button
            type="submit"
            disabled={loadingLogin}
            className="h-11 w-full bg-marca px-[18px] text-sm font-medium text-white hover:bg-tinta disabled:opacity-60"
          >
            {loadingLogin ? t("Iniciando sesión...", "Signing in...") : t("Iniciar sesión", "Sign in")}
          </button>
          <button
            type="button"
            disabled={loadingRecovery}
            onClick={handleSendRecovery}
            className="h-11 w-full border border-borde bg-white px-4 text-sm font-medium text-marca hover:border-marca disabled:opacity-60"
          >
            {loadingRecovery ? t("Enviando...", "Sending...") : t("Recuperar contraseña", "Recover password")}
          </button>
          <p className="m-0 font-serif text-sm text-gris">
            {t(
              "Si es tu primer acceso, usa el correo de invitación. Usa esto solo para recuperar tu contraseña.",
              "First-time users should use the invitation email. Use this only for password recovery."
            )}
          </p>
          {message ? <p className="m-0 text-sm text-marca">{message}</p> : null}
          {error ? <p className="m-0 text-sm text-terracota">{typeof error === "string" ? error : error[lang]}</p> : null}
        </form>
      )}
    </div>
  );
}
