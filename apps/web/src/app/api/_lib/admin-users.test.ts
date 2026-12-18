import { describe, expect, it } from "vitest";
import { adminUserStatus, emailLang, isEmailConfirmed } from "./admin-users";

const now = Date.parse("2026-12-18T12:00:00Z");

describe("adminUserStatus", () => {
  it("invitado sin confirmar", () => {
    expect(adminUserStatus({ invited_at: "2026-12-01T00:00:00Z" }, now)).toBe("invited");
  });
  it("activo solo si ya entró; confirmado sin entrar sigue pendiente", () => {
    expect(adminUserStatus({ email_confirmed_at: "2026-12-02T00:00:00Z" }, now)).toBe("invited");
    expect(adminUserStatus({ last_sign_in_at: "2026-12-02T00:00:00Z" }, now)).toBe("active");
    expect(isEmailConfirmed({ email_confirmed_at: "2026-12-02T00:00:00Z" })).toBe(true);
    expect(isEmailConfirmed({ invited_at: "2026-12-02T00:00:00Z" })).toBe(false);
  });
  it("deshabilitado solo si el bloqueo sigue vigente", () => {
    expect(adminUserStatus({ email_confirmed_at: "x", banned_until: "2126-01-01T00:00:00Z" }, now)).toBe("disabled");
    expect(adminUserStatus({ last_sign_in_at: "x", banned_until: "2026-01-01T00:00:00Z" }, now)).toBe("active");
  });
});

describe("emailLang", () => {
  it("inglés por defecto", () => {
    expect(emailLang("es")).toBe("es");
    expect(emailLang("fr")).toBe("en");
    expect(emailLang(undefined)).toBe("en");
  });
});
