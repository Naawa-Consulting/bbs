"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { createSupabaseBrowserClient } from "../../lib/supabase/browser";
import { useLang, type Lang } from "../../lib/i18n";

type NavItem = {
  label: { es: string; en: string };
  href: string;
  group: "analisis" | "gestion";
};

type AuthzMe = {
  role?: "owner" | "admin" | "analyst" | "viewer";
  is_admin_module_allowed?: boolean;
  is_agent_module_allowed?: boolean;
};

const NAV_ITEMS: NavItem[] = [
  { label: { es: "Journey", en: "Journey" }, href: "/journey", group: "analisis" },
  { label: { es: "Network", en: "Network" }, href: "/demand-network", group: "analisis" },
  { label: { es: "Tendencias", en: "Trends" }, href: "/tracking", group: "analisis" },
  { label: { es: "Agente", en: "Agent" }, href: "/agent", group: "analisis" },
  { label: { es: "Datos", en: "Data" }, href: "/data", group: "gestion" },
  { label: { es: "Admin", en: "Admin" }, href: "/admin", group: "gestion" },
];

// Pestaña sobre Verde Marca: activa en blanco con filete Liquen de 2 px; inactiva en Liquen claro.
function NavTab({ item, active }: { item: NavItem; active: boolean }) {
  const { lang } = useLang();
  return (
    <Link
      href={item.href}
      className={`flex h-16 shrink-0 items-center border-b-2 px-3.5 pt-0.5 text-[15px] leading-none transition-colors focus-visible:outline-liquen ${
        active
          ? "border-liquen font-semibold text-white"
          : "border-transparent font-medium text-liquen-claro hover:text-white"
      }`}
      aria-current={active ? "page" : undefined}
    >
      {item.label[lang]}
    </Link>
  );
}

// Selector de idioma: dos opciones, la activa en Liquen sobre Verde Marca.
function LangSwitch() {
  const { lang, setLang, t } = useLang();
  const options: Lang[] = ["es", "en"];
  return (
    <div role="group" aria-label={t("Idioma", "Language")} className="flex h-9 shrink-0 border border-calor-3">
      {options.map((option) => (
        <button
          key={option}
          type="button"
          lang={option}
          aria-pressed={lang === option}
          title={option === "es" ? "Español" : "English"}
          onClick={() => setLang(option)}
          className={`w-10 text-[13px] font-semibold uppercase tracking-[0.08em] transition-colors focus-visible:outline-liquen ${
            lang === option ? "bg-liquen text-tinta" : "bg-transparent text-liquen-claro hover:text-white"
          }`}
        >
          {option}
        </button>
      ))}
    </div>
  );
}

function Logo() {
  const { t } = useLang();
  return (
    <Link
      href="/journey"
      aria-label={t("BBS, Brand Benchmark Suite, inicio", "BBS, Brand Benchmark Suite, home")}
      className="flex shrink-0 items-center gap-3.5 py-3 focus-visible:outline-liquen"
    >
      <span className="pt-[3px] text-[26px] font-bold leading-none tracking-[-0.04em] text-white">BBS</span>
      <span className="h-[26px] w-0.5 bg-liquen" aria-hidden="true" />
      <span className="hidden pt-0.5 text-base font-normal leading-none text-humo sm:inline">Brand Benchmark Suite</span>
    </Link>
  );
}

export default function TopNav() {
  const pathname = usePathname();
  const router = useRouter();
  const { t } = useLang();
  const authEnabled = (process.env.NEXT_PUBLIC_BBS_AUTH_MODE || "off").toLowerCase() === "supabase";
  const [role, setRole] = useState<AuthzMe["role"]>();
  const [loggingOut, setLoggingOut] = useState(false);

  useEffect(() => {
    if (!authEnabled) {
      setRole(undefined);
      return;
    }
    let active = true;
    const loadRole = async () => {
      for (let i = 0; i < 3; i += 1) {
        try {
          const response = await fetch("/api/auth/me", { cache: "no-store" });
          if (!response.ok) throw new Error(`auth me failed ${response.status}`);
          const data = (await response.json()) as AuthzMe;
          if (active && data?.role) {
            setRole(data.role);
            return;
          }
        } catch {
          // Retry a couple of times to avoid session propagation race on fresh login.
        }
        await new Promise((resolve) => setTimeout(resolve, 250 * (i + 1)));
      }
      if (active) setRole(undefined);
    };
    loadRole();
    return () => {
      active = false;
    };
  }, [authEnabled]);

  const navItems = useMemo(() => {
    const agentEnabledRaw = (process.env.NEXT_PUBLIC_BBS_AGENT_ENABLED || "on").trim().toLowerCase();
    const agentEnabled = agentEnabledRaw !== "off" && agentEnabledRaw !== "false" && agentEnabledRaw !== "0";
    const ownerOnlyRaw = (process.env.NEXT_PUBLIC_BBS_AGENT_OWNER_ONLY || "true").trim().toLowerCase();
    const ownerOnly = ownerOnlyRaw !== "off" && ownerOnlyRaw !== "false" && ownerOnlyRaw !== "0";

    const filteredByAgent = NAV_ITEMS.filter((item) => {
      if (item.href !== "/agent") return true;
      if (!agentEnabled) return false;
      if (!authEnabled) return true;
      if (ownerOnly) return role === "owner";
      return true;
    });

    if (!authEnabled) return filteredByAgent;
    if (!role) return filteredByAgent.filter((item) => item.href !== "/data" && item.href !== "/admin");
    if (role === "viewer") return filteredByAgent.filter((item) => item.href !== "/data" && item.href !== "/admin");
    if (role === "analyst") return filteredByAgent.filter((item) => item.href !== "/admin");
    return filteredByAgent;
  }, [authEnabled, role]);

  async function handleLogout() {
    if (!authEnabled || loggingOut) return;
    setLoggingOut(true);
    try {
      const supabase = createSupabaseBrowserClient();
      await supabase.auth.signOut();
      setRole(undefined);
      router.replace("/auth");
      router.refresh();
    } finally {
      setLoggingOut(false);
    }
  }

  const analysisItems = navItems.filter((item) => item.group === "analisis");
  const managementItems = navItems.filter((item) => item.group === "gestion");
  const isActive = (href: string) => Boolean(pathname?.startsWith(href));

  return (
    <header className="fixed inset-x-0 top-0 z-40 bg-marca text-humo">
      <div className="mx-auto flex h-16 w-full max-w-[1440px] items-center gap-7 px-4 sm:px-6 lg:px-8">
        <Logo />

        <nav aria-label={t("Módulos", "Modules")} className="flex min-w-0 flex-1 items-center gap-1 self-stretch overflow-x-auto">
          {analysisItems.map((item) => (
            <NavTab key={item.href} item={item} active={isActive(item.href)} />
          ))}
          {managementItems.length > 0 ? (
            <>
              <span className="mx-2 h-5 w-px shrink-0 bg-calor-4" aria-hidden="true" />
              {managementItems.map((item) => (
                <NavTab key={item.href} item={item} active={isActive(item.href)} />
              ))}
            </>
          ) : null}
        </nav>

        <LangSwitch />

        <div className="hidden shrink-0 items-center gap-3 md:flex">
          <button
            type="button"
            className="h-9 border border-calor-3 bg-transparent px-3.5 text-sm font-medium text-humo transition-colors hover:bg-white/10 focus-visible:outline-liquen"
          >
            {t("Ayuda", "Help")}
          </button>
          {authEnabled ? (
            <Link
              href="/account"
              aria-label={t("Mi cuenta", "My account")}
              title={t("Mi cuenta", "My account")}
              className={`flex h-9 items-center border border-calor-3 px-3.5 text-sm font-medium text-humo transition-colors hover:bg-white/10 focus-visible:outline-liquen ${
                isActive("/account") ? "bg-white/10" : "bg-transparent"
              }`}
            >
              {t("Mi cuenta", "My account")}
            </Link>
          ) : null}
          {authEnabled ? (
            <button
              type="button"
              onClick={handleLogout}
              disabled={loggingOut}
              className="h-9 border border-calor-3 bg-transparent px-3.5 text-sm font-medium text-humo transition-colors hover:bg-white/10 focus-visible:outline-liquen disabled:opacity-60"
            >
              {loggingOut ? t("Cerrando sesión…", "Signing out…") : t("Cerrar sesión", "Sign out")}
            </button>
          ) : (
            <button
              type="button"
              aria-label={t("Cuenta", "Account")}
              title={t("Cuenta", "Account")}
              className="h-9 w-9 border border-calor-3 bg-transparent text-[13px] font-semibold text-humo transition-colors hover:bg-white/10 focus-visible:outline-liquen"
            >
              U
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
