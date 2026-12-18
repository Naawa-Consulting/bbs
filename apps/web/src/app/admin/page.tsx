"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  createAdminUserDetailed,
  deleteAdminUserDetailed,
  getAdminUserAccessDetailed,
  getAdminUsersDetailed,
  patchAdminUserAccessDetailed,
  patchAdminUserRoleDetailed,
  resendAdminUserInviteDetailed,
} from "../../lib/api";
import type { AdminUserItem, BbsRole, UserAccessPayload } from "../../lib/types";
import { pick, useLang, type Lang } from "../../lib/i18n";
import ScopeTree from "../../components/admin/ScopeTree";
import { buildScopeTree, normalizeSelection, selectionCount, type ScopeSelection } from "../../lib/scope-tree";

// Centro de usuarios (B-020): lista con búsqueda y filtros, invitación completa en un paso (rol, idioma del
// correo, marcas y alcances), reenvío de invitación y alcances en árbol.

type AuthzMe = { role: BbsRole; user_id?: string | null; is_admin_module_allowed?: boolean };
type UserStatus = "invited" | "active" | "disabled";
type Taxonomy = Array<{ sector: string; subsector: string; category: string }>;

const ROLE_OPTIONS: BbsRole[] = ["owner", "admin", "analyst", "viewer"];
const EMPTY_SCOPES: ScopeSelection = { market_sector: [], market_subsector: [], market_category: [] };

function roleLabel(role: BbsRole, lang: Lang) {
  if (role === "owner") return pick(lang, "Propietario", "Owner");
  if (role === "admin") return pick(lang, "Administrador", "Administrator");
  if (role === "analyst") return pick(lang, "Analista", "Analyst");
  return pick(lang, "Lector", "Viewer");
}

function roleDescription(role: BbsRole, lang: Lang) {
  if (role === "owner")
    return pick(
      lang,
      "Acceso total: análisis de todos los estudios con marcas, Datos, Admin y el Agente.",
      "Full access: analysis of every study with brands, Data, Admin and the Agent."
    );
  if (role === "admin")
    return pick(
      lang,
      "Análisis de todos los estudios con marcas, carga de datos (Datos) y gestión de usuarios (Admin).",
      "Analysis of every study with brands, data loading (Data) and user management (Admin)."
    );
  if (role === "analyst")
    return pick(
      lang,
      "Análisis de todos los estudios y carga de datos (Datos). Ve marcas solo con el permiso de marcas. Sin Admin.",
      "Analysis of every study and data loading (Data). Sees brands only with the brands permission. No Admin."
    );
  return pick(
    lang,
    "Solo análisis, limitado a los sectores, subsectores o categorías que se le asignen. Ve marcas solo con el permiso de marcas.",
    "Analysis only, limited to the sectors, subsectors or categories assigned. Sees brands only with the brands permission."
  );
}

function statusOf(user: AdminUserItem): UserStatus {
  if (user.status) return user.status;
  if (user.disabled) return "disabled";
  return user.email_confirmed_at || user.last_sign_in_at ? "active" : "invited";
}

function statusLabel(status: UserStatus, lang: Lang) {
  if (status === "invited") return pick(lang, "Invitación pendiente", "Invitation pending");
  if (status === "disabled") return pick(lang, "Deshabilitado", "Disabled");
  return pick(lang, "Activo", "Active");
}

const STATUS_STYLES: Record<UserStatus, string> = {
  invited: "border-liquen bg-liquen-claro/40 text-tinta",
  active: "border-calor-2 bg-niebla text-marca",
  disabled: "border-borde bg-humo text-gris",
};

function StatusBadge({ status }: { status: UserStatus }) {
  const { lang } = useLang();
  return (
    <span className={`inline-block border px-1.5 py-0.5 text-[11px] font-medium leading-none ${STATUS_STYLES[status]}`}>
      {statusLabel(status, lang)}
    </span>
  );
}

function extractError(result: { error: string | null; data: unknown }, fallback: string) {
  const parts: string[] = [];
  if (result.data && typeof result.data === "object") {
    const data = result.data as { detail?: string };
    if (typeof data.detail === "string" && data.detail.trim()) parts.push(data.detail);
  }
  if (!parts.length && result.error) parts.push(result.error);
  return parts.join(" ") || fallback;
}

const inputClass = "h-11 w-full border border-borde bg-white px-3 text-sm outline-none focus-visible:border-marca";
const secondaryButton =
  "h-11 border border-borde bg-white px-4 text-sm font-medium text-marca hover:border-marca disabled:opacity-60";
const primaryButton = "h-11 bg-marca px-[18px] text-sm font-medium text-white hover:bg-tinta disabled:opacity-60";

function RoleHelp({ role }: { role: BbsRole }) {
  const { lang } = useLang();
  return <p className="m-0 text-xs leading-relaxed text-gris">{roleDescription(role, lang)}</p>;
}

function AccessEditor({
  role,
  tree,
  brands,
  scopes,
  onBrands,
  onScopes,
  disabled,
}: {
  role: BbsRole;
  tree: ReturnType<typeof buildScopeTree>;
  brands: boolean;
  scopes: ScopeSelection;
  onBrands: (value: boolean) => void;
  onScopes: (value: ScopeSelection) => void;
  disabled?: boolean;
}) {
  const { t } = useLang();
  const brandsByRole = role === "owner" || role === "admin";
  return (
    <div className="space-y-4">
      <label className="flex items-start gap-2 text-sm">
        <input
          type="checkbox"
          className="mt-0.5 h-4 w-4 accent-[#455F51]"
          checked={brandsByRole || brands}
          disabled={disabled || brandsByRole}
          onChange={(event) => onBrands(event.target.checked)}
        />
        <span>
          {t("Puede ver marcas", "Can see brands")}
          <span className="block text-xs text-gris">
            {brandsByRole
              ? t("Incluido en su rol.", "Included in the role.")
              : t(
                  "Sin este permiso ve solo cifras agregadas por categoría, sin nombres de marca.",
                  "Without it, figures are aggregated by category, with no brand names."
                )}
          </span>
        </span>
      </label>
      {role === "viewer" ? (
        <div className="space-y-2">
          <p className="etiqueta m-0">{t("Qué puede ver", "What they can see")}</p>
          <ScopeTree tree={tree} value={scopes} onChange={onScopes} disabled={disabled} />
          {selectionCount(scopes) === 0 ? (
            <p className="m-0 text-xs text-terracota">
              {t(
                "Sin alcances asignados un lector no ve ningún estudio.",
                "With no scopes assigned, a viewer sees no studies."
              )}
            </p>
          ) : null}
        </div>
      ) : (
        <p className="m-0 text-xs text-gris">
          {t(
            "Este rol ve todos los estudios; los alcances solo limitan a lectores.",
            "This role sees every study; scopes only limit viewers."
          )}
        </p>
      )}
    </div>
  );
}

export default function AdminUsersPage() {
  const { t, lang, locale } = useLang();
  const [authz, setAuthz] = useState<AuthzMe | null>(null);
  const [users, setUsers] = useState<AdminUserItem[]>([]);
  const [taxonomy, setTaxonomy] = useState<Taxonomy>([]);
  const [selectedUserId, setSelectedUserId] = useState<string>("");
  const [access, setAccess] = useState<UserAccessPayload | null>(null);
  const [loadingUsers, setLoadingUsers] = useState(false);
  const [loadingAccess, setLoadingAccess] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [query, setQuery] = useState("");
  const [roleFilter, setRoleFilter] = useState<BbsRole | "all">("all");
  const [statusFilter, setStatusFilter] = useState<UserStatus | "all">("all");

  const [inviteOpen, setInviteOpen] = useState(false);
  const [newEmail, setNewEmail] = useState("");
  const [newRole, setNewRole] = useState<BbsRole>("viewer");
  const [newLang, setNewLang] = useState<Lang>(lang);
  const [newBrands, setNewBrands] = useState(false);
  const [newScopes, setNewScopes] = useState<ScopeSelection>(EMPTY_SCOPES);
  const [resendLang, setResendLang] = useState<Lang>("en");

  const tree = useMemo(() => buildScopeTree(access?.taxonomy?.length ? access.taxonomy : taxonomy), [access, taxonomy]);
  const selectedUser = useMemo(() => users.find((item) => item.id === selectedUserId) || null, [selectedUserId, users]);

  const formatDate = useCallback(
    (value: string | null | undefined) => {
      if (!value) return t("nunca", "never");
      const date = new Date(value);
      if (Number.isNaN(date.getTime())) return "—";
      return date.toLocaleDateString(locale, { day: "numeric", month: "short", year: "numeric" });
    },
    [locale, t]
  );

  const filteredUsers = useMemo(() => {
    const q = query.trim().toLowerCase();
    return users.filter(
      (user) =>
        (!q || (user.email || "").toLowerCase().includes(q)) &&
        (roleFilter === "all" || user.role === roleFilter) &&
        (statusFilter === "all" || statusOf(user) === statusFilter)
    );
  }, [users, query, roleFilter, statusFilter]);

  useEffect(() => {
    let active = true;
    fetch("/api/auth/me", { cache: "no-store" })
      .then((response) => response.json())
      .then((data: AuthzMe) => active && setAuthz(data))
      .catch(() => active && setAuthz({ role: "viewer" }));
    return () => {
      active = false;
    };
  }, []);

  const loadUsers = useCallback(async () => {
    setLoadingUsers(true);
    const result = await getAdminUsersDetailed();
    if (!result.ok || !result.data || typeof result.data !== "object") {
      setError(t("No se pudieron cargar los usuarios.", "Could not load users."));
      setLoadingUsers(false);
      return;
    }
    const data = result.data as { items?: AdminUserItem[]; taxonomy?: Taxonomy };
    const items = Array.isArray(data.items) ? data.items : [];
    setUsers(items);
    if (Array.isArray(data.taxonomy)) setTaxonomy(data.taxonomy);
    setSelectedUserId((prev) => (prev && items.some((item) => item.id === prev) ? prev : items[0]?.id || ""));
    setLoadingUsers(false);
  }, [t]);

  const loadAccess = useCallback(
    async (userId: string) => {
      setLoadingAccess(true);
      const result = await getAdminUserAccessDetailed(userId);
      if (!result.ok || !result.data || typeof result.data !== "object") {
        setError(t("No se pudieron cargar los accesos del usuario.", "Could not load the user's access."));
        setAccess(null);
      } else {
        setAccess(result.data as UserAccessPayload);
      }
      setLoadingAccess(false);
    },
    [t]
  );

  useEffect(() => {
    if (authz?.is_admin_module_allowed) void loadUsers();
  }, [authz?.is_admin_module_allowed, loadUsers]);

  useEffect(() => {
    setResendLang(selectedUser?.lang === "es" ? "es" : "en");
  }, [selectedUser?.id, selectedUser?.lang]);

  useEffect(() => {
    if (!selectedUserId) {
      setAccess(null);
      return;
    }
    void loadAccess(selectedUserId);
  }, [selectedUserId, loadAccess]);

  if (!authz) return <main className="py-8 text-sm text-gris">{t("Cargando…", "Loading...")}</main>;

  if (!authz.is_admin_module_allowed) {
    return (
      <main className="py-8">
        <div className="main-surface p-6">
          <h1 className="m-0 text-[40px] font-semibold leading-[1.1] tracking-[-0.02em]">Admin</h1>
          <p className="mt-2 text-sm text-gris">
            {t("No tienes permisos para gestionar usuarios.", "You do not have permission to manage users.")}
          </p>
        </div>
      </main>
    );
  }

  const begin = () => {
    setSaving(true);
    setMessage(null);
    setError(null);
  };

  async function handleInvite() {
    begin();
    const result = await createAdminUserDetailed({
      email: newEmail.trim(),
      role: newRole,
      lang: newLang,
      can_toggle_brands: newBrands,
      scopes: newRole === "viewer" ? normalizeSelection(tree, newScopes) : EMPTY_SCOPES,
    });
    if (!result.ok) {
      const status = (result as { status?: number }).status;
      setError(
        status === 409
          ? t(
              "Ese correo ya tiene cuenta. Búscalo en la lista y usa «Enviar enlace de contraseña».",
              "That email already has an account. Find it in the list and use “Send password link”."
            )
          : `${t("No se pudo enviar la invitación.", "Could not send the invitation.")} ${extractError(result, "")}`
      );
      setSaving(false);
      return;
    }
    const data = (result.data || {}) as { warnings?: string[]; user?: { id?: string } };
    setMessage(
      data.warnings?.length
        ? t(
            "Invitación enviada, pero no se guardaron todos los accesos. Revísalos en el detalle del usuario.",
            "Invitation sent, but not all access was saved. Check it in the user's details."
          )
        : t(`Invitación enviada a ${newEmail.trim()}.`, `Invitation sent to ${newEmail.trim()}.`)
    );
    setNewEmail("");
    setNewRole("viewer");
    setNewBrands(false);
    setNewScopes(EMPTY_SCOPES);
    setInviteOpen(false);
    await loadUsers();
    if (data.user?.id) setSelectedUserId(data.user.id);
    setSaving(false);
  }

  async function handleResend(user: AdminUserItem) {
    begin();
    const result = await resendAdminUserInviteDetailed(user.id, { lang: resendLang });
    if (!result.ok) {
      const status = (result as { status?: number }).status;
      setError(
        status === 429
          ? t("Se alcanzó el límite de correos por hora. Intenta más tarde.", "Hourly email limit reached. Try again later.")
          : `${t("No se pudo enviar el correo.", "Could not send the email.")} ${extractError(result, "")}`
      );
    } else {
      const kind = (result.data as { kind?: string } | null)?.kind;
      await loadUsers();
      setMessage(
        kind === "invite"
          ? t(`Invitación reenviada a ${user.email}.`, `Invitation resent to ${user.email}.`)
          : t(`Enlace para fijar contraseña enviado a ${user.email}.`, `Password link sent to ${user.email}.`)
      );
    }
    setSaving(false);
  }

  async function handleRoleChange(user: AdminUserItem, role: BbsRole) {
    if (role === user.role) return;
    const ok = window.confirm(
      t(
        `¿Cambiar el rol de ${user.email} de ${roleLabel(user.role, lang)} a ${roleLabel(role, lang)}?\n\n${roleDescription(role, lang)}`,
        `Change ${user.email}'s role from ${roleLabel(user.role, lang)} to ${roleLabel(role, lang)}?\n\n${roleDescription(role, lang)}`
      )
    );
    if (!ok) return;
    begin();
    const result = await patchAdminUserRoleDetailed(user.id, { role });
    if (!result.ok) {
      setError(`${t("No se pudo actualizar el rol.", "Could not update the role.")} ${extractError(result, "")}`);
    } else {
      setMessage(t("Rol actualizado.", "Role updated."));
      await loadUsers();
    }
    setSaving(false);
  }

  async function handleToggleDisabled(user: AdminUserItem) {
    begin();
    const disable = statusOf(user) !== "disabled";
    const result = await patchAdminUserRoleDetailed(user.id, { disabled: disable });
    if (!result.ok) {
      setError(
        `${t("No se pudo actualizar el estado del usuario.", "Could not update the user's status.")} ${extractError(result, "")}`
      );
    } else {
      setMessage(disable ? t("Usuario deshabilitado.", "User disabled.") : t("Usuario habilitado.", "User enabled."));
      await loadUsers();
    }
    setSaving(false);
  }

  async function handleDelete(user: AdminUserItem) {
    const ok = window.confirm(
      t(
        `¿Eliminar a ${user.email}? Se borran su cuenta, rol y accesos, y no se puede deshacer. Si solo quieres quitarle el acceso, usa «Deshabilitar».`,
        `Delete ${user.email}? Their account, role and access are removed and this cannot be undone. To only remove access, use “Disable”.`
      )
    );
    if (!ok) return;
    begin();
    const result = await deleteAdminUserDetailed(user.id);
    if (!result.ok) {
      setError(`${t("No se pudo eliminar el usuario.", "Could not delete the user.")} ${extractError(result, "")}`);
    } else {
      setMessage(t("Usuario eliminado.", "User deleted."));
      setSelectedUserId("");
      setAccess(null);
      await loadUsers();
    }
    setSaving(false);
  }

  async function handleSaveAccess(user: AdminUserItem) {
    if (!access) return;
    begin();
    const result = await patchAdminUserAccessDetailed(user.id, {
      can_toggle_brands: access.can_toggle_brands,
      scopes: normalizeSelection(tree, access.scopes),
    });
    if (!result.ok) {
      setError(`${t("No se pudieron guardar los accesos.", "Could not save access.")} ${extractError(result, "")}`);
    } else {
      setMessage(t("Accesos guardados.", "Access saved."));
      await loadUsers();
      await loadAccess(user.id);
    }
    setSaving(false);
  }

  const counts = {
    total: users.length,
    invited: users.filter((user) => statusOf(user) === "invited").length,
  };
  const selectedStatus = selectedUser ? statusOf(selectedUser) : null;
  const isSelf = Boolean(selectedUser && authz.user_id && selectedUser.id === authz.user_id);

  return (
    <main className="space-y-8">
      <section className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-3.5">
          <h1 className="m-0 text-[40px] font-semibold leading-[1.1] tracking-[-0.02em]">Admin</h1>
          <p className="m-0 max-w-[760px] font-serif text-[17px] leading-relaxed text-prosa">
            {t(
              "Invita usuarios, asigna su rol y define qué sectores, subsectores o categorías pueden ver.",
              "Invite users, assign their role and define which sectors, subsectors or categories they can see."
            )}
          </p>
        </div>
        <button type="button" className={primaryButton} onClick={() => setInviteOpen((v) => !v)}>
          {inviteOpen ? t("Cerrar invitación", "Close invitation") : t("Invitar usuario", "Invite user")}
        </button>
      </section>

      {message ? <p className="m-0 border border-calor-2 bg-niebla px-3 py-2 text-sm text-marca">{message}</p> : null}
      {error ? <p className="m-0 border border-terracota px-3 py-2 text-sm text-terracota">{error}</p> : null}

      {inviteOpen ? (
        <section className="main-surface space-y-5 p-6">
          <div>
            <h2 className="m-0 text-[28px] font-medium leading-tight tracking-[-0.01em]">{t("Invitar usuario", "Invite user")}</h2>
            <p className="m-0 mt-1 font-serif text-[15px] text-prosa">
              {t(
                "Recibirá un correo para fijar su contraseña. El enlace vence en 24 horas; puedes reenviarlo desde su detalle.",
                "They will get an email to set their password. The link expires in 24 hours; you can resend it from their details."
              )}
            </p>
          </div>
          <div className="grid gap-4 md:grid-cols-[2fr_1fr_1fr]">
            <label className="space-y-1.5">
              <span className="etiqueta block">{t("Correo", "Email")}</span>
              <input
                type="email"
                className={inputClass}
                placeholder={t("nombre@empresa.com", "name@company.com")}
                value={newEmail}
                onChange={(event) => setNewEmail(event.target.value)}
              />
            </label>
            <label className="space-y-1.5">
              <span className="etiqueta block">{t("Rol", "Role")}</span>
              <select className={inputClass} value={newRole} onChange={(event) => setNewRole(event.target.value as BbsRole)}>
                {ROLE_OPTIONS.map((role) => (
                  <option key={role} value={role}>
                    {roleLabel(role, lang)}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1.5">
              <span className="etiqueta block">{t("Idioma del correo", "Email language")}</span>
              <select className={inputClass} value={newLang} onChange={(event) => setNewLang(event.target.value as Lang)}>
                <option value="es">Español</option>
                <option value="en">English</option>
              </select>
            </label>
          </div>
          <RoleHelp role={newRole} />
          <AccessEditor
            role={newRole}
            tree={tree}
            brands={newBrands}
            scopes={newScopes}
            onBrands={setNewBrands}
            onScopes={setNewScopes}
            disabled={saving}
          />
          <div className="flex gap-2">
            <button
              type="button"
              className={primaryButton}
              disabled={saving || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(newEmail.trim())}
              onClick={() => void handleInvite()}
            >
              {saving ? t("Enviando…", "Sending…") : t("Enviar invitación", "Send invitation")}
            </button>
            <button type="button" className={secondaryButton} onClick={() => setInviteOpen(false)}>
              {t("Cancelar", "Cancel")}
            </button>
          </div>
        </section>
      ) : null}

      <section className="grid gap-6 lg:grid-cols-[1.1fr_1.9fr]">
        <div className="main-surface space-y-4 p-6">
          <div className="flex items-baseline justify-between gap-2">
            <h2 className="m-0 text-[28px] font-medium leading-tight tracking-[-0.01em]">{t("Usuarios", "Users")}</h2>
            <span className="text-xs text-gris">
              {counts.total} {t("en total", "total")}
              {counts.invited ? ` · ${counts.invited} ${t("pendientes", "pending")}` : ""}
            </span>
          </div>
          <input
            type="search"
            className={inputClass}
            placeholder={t("Buscar por correo", "Search by email")}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
          <div className="grid grid-cols-2 gap-2">
            <select
              aria-label={t("Filtrar por rol", "Filter by role")}
              className={inputClass}
              value={roleFilter}
              onChange={(event) => setRoleFilter(event.target.value as BbsRole | "all")}
            >
              <option value="all">{t("Todos los roles", "All roles")}</option>
              {ROLE_OPTIONS.map((role) => (
                <option key={role} value={role}>
                  {roleLabel(role, lang)}
                </option>
              ))}
            </select>
            <select
              aria-label={t("Filtrar por estado", "Filter by status")}
              className={inputClass}
              value={statusFilter}
              onChange={(event) => setStatusFilter(event.target.value as UserStatus | "all")}
            >
              <option value="all">{t("Todos los estados", "All statuses")}</option>
              {(["active", "invited", "disabled"] as UserStatus[]).map((status) => (
                <option key={status} value={status}>
                  {statusLabel(status, lang)}
                </option>
              ))}
            </select>
          </div>

          <div className="max-h-[520px] space-y-2 overflow-auto pr-1">
            {filteredUsers.map((user) => (
              <button
                key={user.id}
                type="button"
                onClick={() => setSelectedUserId(user.id)}
                className={`w-full border px-3 py-2.5 text-left ${
                  selectedUserId === user.id ? "border-marca bg-niebla" : "border-filete bg-white hover:bg-humo"
                }`}
              >
                <span className="flex items-center justify-between gap-2">
                  <span className="truncate text-sm font-medium text-tinta">{user.email || user.id}</span>
                  <StatusBadge status={statusOf(user)} />
                </span>
                <span className="mt-1 block text-xs text-gris">
                  {roleLabel(user.role, lang)} · {t("Último acceso", "Last sign-in")}: {formatDate(user.last_sign_in_at)}
                </span>
              </button>
            ))}
            {loadingUsers && !users.length ? <p className="m-0 text-sm text-gris">{t("Cargando…", "Loading...")}</p> : null}
            {!loadingUsers && !filteredUsers.length ? (
              <p className="m-0 font-serif text-sm text-gris">{t("No hay usuarios con esos filtros.", "No users match these filters.")}</p>
            ) : null}
          </div>
        </div>

        <div className="main-surface space-y-5 p-6">
          {!selectedUser ? (
            <p className="m-0 font-serif text-sm text-gris">{t("Selecciona un usuario.", "Select a user.")}</p>
          ) : (
            <>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="m-0 truncate text-[24px] font-medium leading-tight tracking-[-0.01em]">
                    {selectedUser.email || selectedUser.id}
                  </h2>
                  <p className="m-0 mt-1.5 text-xs text-gris">
                    {t("Alta", "Created")}: {formatDate(selectedUser.created_at)} · {t("Último acceso", "Last sign-in")}:{" "}
                    {formatDate(selectedUser.last_sign_in_at)} · {t("Correos en", "Emails in")}{" "}
                    {selectedUser.lang === "es" ? "español" : "English"}
                  </p>
                </div>
                {selectedStatus ? <StatusBadge status={selectedStatus} /> : null}
              </div>

              <div className="space-y-2 border border-filete bg-white p-4">
                <div className="flex flex-wrap items-center gap-3">
                  <span className="etiqueta">{t("Rol", "Role")}</span>
                  <select
                    className="h-11 border border-borde bg-white px-3 text-sm outline-none focus-visible:border-marca"
                    value={selectedUser.role}
                    disabled={saving || isSelf}
                    onChange={(event) => void handleRoleChange(selectedUser, event.target.value as BbsRole)}
                  >
                    {ROLE_OPTIONS.map((role) => (
                      <option key={role} value={role}>
                        {roleLabel(role, lang)}
                      </option>
                    ))}
                  </select>
                  {isSelf ? <span className="text-xs text-gris">{t("No puedes cambiar tu propio rol.", "You cannot change your own role.")}</span> : null}
                </div>
                <RoleHelp role={selectedUser.role} />
              </div>

              <div className="flex flex-wrap gap-2">
                {selectedStatus !== "disabled" ? (
                  <span className="flex">
                    <button type="button" className={secondaryButton} disabled={saving} onClick={() => void handleResend(selectedUser)}>
                      {selectedStatus === "invited"
                        ? t("Reenviar invitación", "Resend invitation")
                        : t("Enviar enlace de contraseña", "Send password link")}
                    </button>
                    <select
                      aria-label={t("Idioma del correo", "Email language")}
                      title={t("Idioma del correo", "Email language")}
                      className="h-11 border border-l-0 border-borde bg-white px-2 text-sm outline-none focus-visible:border-marca"
                      value={resendLang}
                      onChange={(event) => setResendLang(event.target.value as Lang)}
                      disabled={saving}
                    >
                      <option value="es">ES</option>
                      <option value="en">EN</option>
                    </select>
                  </span>
                ) : null}
                {!isSelf ? (
                  <>
                    <button type="button" className={secondaryButton} disabled={saving} onClick={() => void handleToggleDisabled(selectedUser)}>
                      {selectedStatus === "disabled" ? t("Habilitar", "Enable") : t("Deshabilitar", "Disable")}
                    </button>
                    <button
                      type="button"
                      className="h-11 border border-borde bg-white px-4 text-sm font-medium text-terracota hover:border-terracota disabled:opacity-60"
                      disabled={saving}
                      onClick={() => void handleDelete(selectedUser)}
                    >
                      {t("Eliminar", "Delete")}
                    </button>
                  </>
                ) : null}
              </div>

              <div className="space-y-4 border border-filete bg-white p-4">
                <h3 className="m-0 text-xl font-medium">{t("Accesos", "Access")}</h3>
                {loadingAccess && !access ? <p className="m-0 text-xs text-gris">{t("Cargando accesos…", "Loading access...")}</p> : null}
                {access ? (
                  <>
                    <AccessEditor
                      role={selectedUser.role}
                      tree={tree}
                      brands={access.can_toggle_brands}
                      scopes={access.scopes}
                      onBrands={(value) => setAccess((prev) => (prev ? { ...prev, can_toggle_brands: value } : prev))}
                      onScopes={(value) => setAccess((prev) => (prev ? { ...prev, scopes: value } : prev))}
                      disabled={saving || loadingAccess}
                    />
                    <button type="button" className={primaryButton} disabled={saving} onClick={() => void handleSaveAccess(selectedUser)}>
                      {t("Guardar accesos", "Save access")}
                    </button>
                  </>
                ) : null}
              </div>
            </>
          )}
        </div>
      </section>
    </main>
  );
}
