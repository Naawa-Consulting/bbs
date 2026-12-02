"use client";

import { useEffect, useMemo, useState } from "react";
import {
  createAdminUserDetailed,
  deleteAdminUserDetailed,
  getAdminUserAccessDetailed,
  getAdminUsersDetailed,
  patchAdminUserAccessDetailed,
  patchAdminUserRoleDetailed,
} from "../../lib/api";
import type { AdminUserItem, BbsRole, UserAccessPayload } from "../../lib/types";
import { pick, useLang, type Lang } from "../../lib/i18n";

type AuthzMe = {
  role: BbsRole;
  is_admin_module_allowed?: boolean;
};

const ROLE_OPTIONS: BbsRole[] = ["owner", "admin", "analyst", "viewer"];
const MARKET_SCOPE_TYPES = ["market_sector", "market_subsector", "market_category"] as const;
const MARKET_SCOPE_LABELS: Record<(typeof MARKET_SCOPE_TYPES)[number], { es: string; en: string }> = {
  market_sector: { es: "Macrosector", en: "Macrosector" },
  market_subsector: { es: "Segmento", en: "Segment" },
  market_category: { es: "Categoría comercial", en: "Commercial category" },
};

function roleLabel(role: BbsRole, lang: Lang) {
  if (role === "owner") return pick(lang, "propietario", "owner");
  if (role === "admin") return pick(lang, "administrador", "administrator");
  if (role === "analyst") return pick(lang, "analista", "analyst");
  return pick(lang, "lector", "viewer");
}

function toggleValue(values: string[], value: string) {
  if (values.includes(value)) return values.filter((item) => item !== value);
  return [...values, value].sort((a, b) => a.localeCompare(b));
}

export default function AdminUsersPage() {
  const { t, lang } = useLang();
  const [authz, setAuthz] = useState<AuthzMe | null>(null);
  const [users, setUsers] = useState<AdminUserItem[]>([]);
  const [selectedUserId, setSelectedUserId] = useState<string>("");
  const [access, setAccess] = useState<UserAccessPayload | null>(null);
  const [loadingUsers, setLoadingUsers] = useState(false);
  const [loadingAccess, setLoadingAccess] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [newEmail, setNewEmail] = useState("");
  const [newRole, setNewRole] = useState<BbsRole>("viewer");

  const selectedUser = useMemo(
    () => users.find((item) => item.id === selectedUserId) || null,
    [selectedUserId, users]
  );

  useEffect(() => {
    let active = true;
    fetch("/api/auth/me", { cache: "no-store" })
      .then((response) => response.json())
      .then((data: AuthzMe) => {
        if (!active) return;
        setAuthz(data);
      })
      .catch(() => {
        if (!active) return;
        setAuthz({ role: "viewer" });
      });
    return () => {
      active = false;
    };
  }, []);

  async function loadUsers() {
    setLoadingUsers(true);
    setError(null);
    const result = await getAdminUsersDetailed();
    if (!result.ok || !result.data || typeof result.data !== "object") {
      setError(t("No se pudieron cargar los usuarios.", "Could not load users."));
      setLoadingUsers(false);
      return;
    }
    const data = result.data as { items?: AdminUserItem[] };
    const items = Array.isArray(data.items) ? data.items : [];
    setUsers(items);
    setSelectedUserId((prev) => (prev && items.some((item) => item.id === prev) ? prev : items[0]?.id || ""));
    setLoadingUsers(false);
  }

  async function loadAccess(userId: string) {
    if (!userId) {
      setAccess(null);
      return;
    }
    setLoadingAccess(true);
    setError(null);
    const result = await getAdminUserAccessDetailed(userId);
    if (!result.ok || !result.data || typeof result.data !== "object") {
      setError(t("No se pudieron cargar los accesos del usuario.", "Could not load the user's access."));
      setLoadingAccess(false);
      return;
    }
    setAccess(result.data as UserAccessPayload);
    setLoadingAccess(false);
  }

  useEffect(() => {
    if (!authz?.is_admin_module_allowed) return;
    void loadUsers();
  }, [authz?.is_admin_module_allowed]);

  useEffect(() => {
    if (!selectedUserId) {
      setAccess(null);
      return;
    }
    void loadAccess(selectedUserId);
  }, [selectedUserId]);

  if (!authz) {
    return <main className="py-8 text-sm text-gris">{t("Cargando…", "Loading...")}</main>;
  }

  if (!authz.is_admin_module_allowed) {
    return (
      <main className="py-8">
        <div className="main-surface p-6">
          <h1 className="m-0 text-[40px] font-semibold leading-[1.1] tracking-[-0.02em]">Admin</h1>
          <p className="mt-2 text-sm text-gris">{t("No tienes permisos para gestionar usuarios.", "You do not have permission to manage users.")}</p>
        </div>
      </main>
    );
  }

  const selectedUserRole: BbsRole = selectedUser?.role || "viewer";
  const extractError = (result: { error: string | null; data: unknown }) => {
    const parts: string[] = [];
    if (result.data && typeof result.data === "object") {
      const data = result.data as { detail?: string; error?: unknown };
      if (typeof data.detail === "string" && data.detail.trim()) parts.push(data.detail);
      if (typeof data.error === "string" && data.error.trim()) {
        parts.push(data.error);
      } else if (data.error) {
        parts.push(JSON.stringify(data.error));
      }
    }
    if (result.error) parts.push(result.error);
    return parts.join(" ") || t("Error inesperado", "Unexpected error");
  };

  return (
    <main className="space-y-8">
      <section className="flex flex-col gap-3.5">
        <h1 className="m-0 text-[40px] font-semibold leading-[1.1] tracking-[-0.02em]">Admin</h1>
        <p className="m-0 max-w-[760px] font-serif text-[17px] leading-relaxed text-prosa">
          {t(
            "Alta de usuarios, asignación de rol y control de visibilidad por sector/subsector/categoría.",
            "Add users, assign roles and control visibility by sector/subsector/category."
          )}
        </p>
        {message && <p className="m-0 text-sm text-marca">{message}</p>}
        {error && <p className="m-0 text-sm text-terracota">{error}</p>}
      </section>

      <section className="grid gap-6 lg:grid-cols-[1.2fr_1.8fr]">
        <div className="main-surface p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="m-0 text-[28px] font-medium leading-tight tracking-[-0.01em]">{t("Usuarios", "Users")}</h2>
            <button
              type="button"
              className="h-11 border border-borde bg-white px-4 text-sm font-medium text-marca hover:border-marca disabled:opacity-60"
              onClick={() => void loadUsers()}
              disabled={loadingUsers}
            >
              {t("Actualizar", "Refresh")}
            </button>
          </div>

          <div className="space-y-2 max-h-[420px] overflow-auto pr-1">
            {users.map((user) => (
              <button
                key={user.id}
                type="button"
                onClick={() => setSelectedUserId(user.id)}
                className={`w-full border px-3 py-2 text-left text-sm ${
                  selectedUserId === user.id
                    ? "border-marca bg-niebla"
                    : "border-filete bg-white hover:bg-humo"
                }`}
              >
                <p className="m-0 font-medium text-tinta">{user.email || user.id}</p>
              <p className="m-0 text-xs text-gris">
                  {t("Rol", "Role")}: {roleLabel(user.role, lang)} {user.disabled ? t("· Deshabilitado", "· Disabled") : t("· Habilitado", "· Enabled")} · {t("Alcances", "Scopes")}: MS:{user.scope_counts.market_sector} SEG:
                  {user.scope_counts.market_subsector} CAT:{user.scope_counts.market_category}
                </p>
              </button>
            ))}
            {!users.length && <p className="m-0 font-serif text-sm text-gris">{t("No se encontraron usuarios.", "No users found.")}</p>}
          </div>

          <div className="border border-filete bg-white p-3 space-y-3">
            <h3 className="m-0 text-xl font-medium">{t("Alta de usuario", "Add user")}</h3>
            <input
              className="h-11 w-full border border-borde bg-white px-3 text-sm outline-none focus-visible:border-marca"
              placeholder={t("email@dominio.com", "email@domain.com")}
              value={newEmail}
              onChange={(event) => setNewEmail(event.target.value)}
            />
            <select
              className="h-11 w-full border border-borde bg-white px-3 text-sm outline-none focus-visible:border-marca"
              value={newRole}
              onChange={(event) => setNewRole(event.target.value as BbsRole)}
            >
              {ROLE_OPTIONS.map((role) => (
                <option key={role} value={role}>
                  {roleLabel(role, lang)}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="h-11 bg-marca px-[18px] text-sm font-medium text-white hover:bg-tinta disabled:opacity-60"
              disabled={saving || !newEmail.trim()}
              onClick={async () => {
                setSaving(true);
                setMessage(null);
                setError(null);
                const result = await createAdminUserDetailed({ email: newEmail.trim(), role: newRole });
                if (!result.ok) {
                  setError(`${t("No se pudo crear el usuario.", "Could not create the user.")} ${extractError(result)}`);
                  setSaving(false);
                  return;
                }
                const data = (result.data || {}) as {
                  invite?: { sent?: boolean; manual_link?: string | null; error?: unknown };
                };
                if (data.invite?.sent) {
                  setMessage(t("Usuario creado y correo de invitación enviado.", "User created and invitation email sent."));
                } else if (typeof data.invite?.manual_link === "string" && data.invite.manual_link.trim()) {
                  setMessage(
                    t(
                      `Usuario creado. No se pudo enviar el correo automático; usa este link manual: ${data.invite.manual_link}`,
                      `User created. The automatic email could not be sent; use this manual link: ${data.invite.manual_link}`
                    )
                  );
                } else {
                  setMessage(t("Usuario creado. No se pudo enviar el correo automático.", "User created. The automatic email could not be sent."));
                }
                setNewEmail("");
                setNewRole("viewer");
                await loadUsers();
                setSaving(false);
              }}
            >
              {t("Crear usuario", "Create user")}
            </button>
          </div>
        </div>

        <div className="main-surface p-6 space-y-4">
          <h2 className="m-0 text-[28px] font-medium leading-tight tracking-[-0.01em]">{t("Detalle y accesos", "Details and access")}</h2>
          {!selectedUser && <p className="m-0 font-serif text-sm text-gris">{t("Selecciona un usuario para editar.", "Select a user to edit.")}</p>}

          {selectedUser && (
            <>
              <div className="border border-filete bg-white p-4 space-y-3">
                <p className="text-sm">
                  <span className="font-semibold">{t("Correo", "Email")}:</span> {selectedUser.email || selectedUser.id}
                </p>
                <p className="m-0 text-xs text-gris">
                  {t("Creado", "Created")}: {selectedUser.created_at || "-"} · {t("Último acceso", "Last sign in")}: {selectedUser.last_sign_in_at || "-"}
                </p>
                <p className="m-0 text-xs text-gris">
                  {t("Estado", "Status")}: {selectedUser.disabled ? t("Deshabilitado", "Disabled") : t("Habilitado", "Enabled")}
                </p>
                <div className="flex items-center gap-2">
                  <span className="text-sm font-medium">{t("Rol", "Role")}</span>
                  <select
                    className="h-11 border border-borde bg-white px-3 text-sm outline-none focus-visible:border-marca"
                    value={selectedUserRole}
                    onChange={async (event) => {
                      const role = event.target.value as BbsRole;
                      setSaving(true);
                      setError(null);
                      const result = await patchAdminUserRoleDetailed(selectedUser.id, { role });
                      if (!result.ok) {
                        setError(`${t("No se pudo actualizar el rol.", "Could not update the role.")} ${extractError(result)}`);
                        setSaving(false);
                        return;
                      }
                      setMessage(t("Rol actualizado.", "Role updated."));
                      await loadUsers();
                      setSaving(false);
                    }}
                  >
                    {ROLE_OPTIONS.map((role) => (
                      <option key={role} value={role}>
                        {roleLabel(role, lang)}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    className="h-11 border border-borde bg-white px-4 text-sm font-medium text-marca hover:border-marca disabled:opacity-60"
                    disabled={saving}
                    onClick={async () => {
                      setSaving(true);
                      setError(null);
                      const result = await patchAdminUserRoleDetailed(selectedUser.id, {
                        disabled: !Boolean(selectedUser.disabled),
                      });
                      if (!result.ok) {
                        setError(`${t("No se pudo actualizar el estado del usuario.", "Could not update the user's status.")} ${extractError(result)}`);
                        setSaving(false);
                        return;
                      }
                      setMessage(
                        !Boolean(selectedUser.disabled)
                          ? t("Usuario deshabilitado.", "User disabled.")
                          : t("Usuario habilitado.", "User enabled.")
                      );
                      await loadUsers();
                      setSaving(false);
                    }}
                  >
                    {selectedUser.disabled ? t("Habilitar usuario", "Enable user") : t("Deshabilitar usuario", "Disable user")}
                  </button>
                  <button
                    type="button"
                    className="h-11 border border-borde bg-white px-4 text-sm font-medium text-terracota hover:border-terracota disabled:opacity-60"
                    disabled={saving}
                    onClick={async () => {
                      const confirmed = window.confirm(
                        t(
                          "¿Eliminar este usuario? Esta acción borra accesos/roles y no se puede deshacer.",
                          "Delete this user? This removes access/roles and cannot be undone."
                        )
                      );
                      if (!confirmed) return;
                      setSaving(true);
                      setError(null);
                      const result = await deleteAdminUserDetailed(selectedUser.id);
                      if (!result.ok) {
                        setError(`${t("No se pudo eliminar el usuario.", "Could not delete the user.")} ${extractError(result)}`);
                        setSaving(false);
                        return;
                      }
                      setMessage(t("Usuario eliminado.", "User deleted."));
                      setSelectedUserId("");
                      setAccess(null);
                      await loadUsers();
                      setSaving(false);
                    }}
                  >
                    {t("Eliminar usuario", "Delete user")}
                  </button>
                </div>
              </div>

              <div className="border border-filete bg-white p-4 space-y-3">
                <h3 className="m-0 text-xl font-medium">{t("Permisos adicionales (lector)", "Additional permissions (Viewer)")}</h3>
                {loadingAccess && <p className="m-0 text-xs text-gris">{t("Cargando accesos…", "Loading access...")}</p>}
                {access && (
                  <>
                    <label className="flex items-center gap-2 text-sm">
                      <input
                        type="checkbox"
                        checked={access.can_toggle_brands}
                        onChange={(event) =>
                          setAccess((prev) =>
                            prev
                              ? { ...prev, can_toggle_brands: event.target.checked }
                              : prev
                          )
                        }
                      />
                      {t("Habilitar marcas (brands.toggle)", "Enable Brands (brands.toggle)")}
                    </label>

                    <div className="grid gap-4 md:grid-cols-3">
                      {MARKET_SCOPE_TYPES.map((scopeType) => (
                        <div key={scopeType} className="space-y-2">
                          <p className="etiqueta m-0">
                            {MARKET_SCOPE_LABELS[scopeType][lang]}
                          </p>
                          <div className="max-h-48 overflow-auto space-y-1 border border-filete p-2">
                            {access.available[scopeType].map((value) => (
                              <label key={`${scopeType}-${value}`} className="flex items-center gap-2 text-xs">
                                <input
                                  type="checkbox"
                                  checked={access.scopes[scopeType].includes(value)}
                                  onChange={() =>
                                    setAccess((prev) =>
                                      prev
                                        ? {
                                            ...prev,
                                            scopes: {
                                              ...prev.scopes,
                                              [scopeType]: toggleValue(prev.scopes[scopeType], value),
                                            },
                                          }
                                        : prev
                                    )
                                  }
                                />
                                <span>{value}</span>
                              </label>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>

                    <button
                      type="button"
                      className="h-11 bg-marca px-[18px] text-sm font-medium text-white hover:bg-tinta disabled:opacity-60"
                      disabled={saving}
                      onClick={async () => {
                        if (!access) return;
                        setSaving(true);
                        setError(null);
                        const result = await patchAdminUserAccessDetailed(selectedUser.id, {
                          can_toggle_brands: access.can_toggle_brands,
                          scopes: access.scopes,
                        });
                        if (!result.ok) {
                          setError(`${t("No se pudieron guardar los accesos.", "Could not save access.")} ${extractError(result)}`);
                          setSaving(false);
                          return;
                        }
                        setMessage(t("Accesos guardados correctamente.", "Access saved."));
                        await loadUsers();
                        await loadAccess(selectedUser.id);
                        setSaving(false);
                      }}
                    >
                      {t("Guardar accesos", "Save access")}
                    </button>
                  </>
                )}
              </div>
            </>
          )}
        </div>
      </section>
    </main>
  );
}

