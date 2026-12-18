import { NextRequest, NextResponse } from "next/server";
import { getRequestAuthz } from "../../../../_lib/authz";
import { supabaseAuthAdmin, supabaseAuthService } from "../../../../_lib/supabase-admin";
import { adminUserStatus, emailLang, isEmailConfirmed, type AuthAdminUser } from "../../../../_lib/admin-users";

export const dynamic = "force-dynamic";

// B-020/B-021: reenvía el correo de acceso de un usuario. Si su correo no está confirmado, la invitación otra
// vez; si ya lo está (Supabase no reinvita confirmados), un enlace para fijar contraseña (recuperación). `lang` cambia antes el idioma de
// sus correos (user_metadata.lang, que leen las plantillas).
export async function POST(request: NextRequest, context: { params: Promise<{ userId: string }> }) {
  const authz = await getRequestAuthz(request);
  if (!authz.is_admin_module_allowed) {
    return NextResponse.json({ detail: "Forbidden: insufficient permissions" }, { status: 403 });
  }
  const userId = (await context.params).userId;
  const payload = (await request.json().catch(() => ({}))) as { lang?: string };

  const found = await supabaseAuthAdmin(`users/${encodeURIComponent(userId)}`);
  const user = (found.data || {}) as AuthAdminUser;
  if (!found.response.ok || !user.email) {
    return NextResponse.json({ detail: "User not found." }, { status: 404 });
  }
  const status = adminUserStatus(user);
  if (status === "disabled") {
    return NextResponse.json({ detail: "User is disabled. Enable it first." }, { status: 409 });
  }

  const lang = emailLang(payload.lang ?? user.user_metadata?.lang);
  if (lang !== user.user_metadata?.lang) {
    await supabaseAuthAdmin(`users/${encodeURIComponent(userId)}`, {
      method: "PUT",
      body: { user_metadata: { lang } },
    });
  }

  const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL || request.nextUrl.origin).replace(/\/+$/, "");
  const redirectTo = `${siteUrl}/auth/callback?next=${encodeURIComponent("/auth/reset")}`;
  const reinvite = !isEmailConfirmed(user);
  const sent =
    reinvite
      ? await supabaseAuthService("invite", { email: user.email, data: { lang }, redirect_to: redirectTo })
      : await supabaseAuthService(`recover?redirect_to=${encodeURIComponent(redirectTo)}`, { email: user.email });

  if (!sent.response.ok) {
    const data = sent.data as { msg?: string; message?: string; error_code?: string } | null;
    const rateLimited = sent.response.status === 429 || data?.error_code === "over_email_send_rate_limit";
    return NextResponse.json(
      {
        detail: rateLimited ? "Email rate limit reached. Try again later." : "Failed to send the email.",
        error: sent.data,
      },
      { status: rateLimited ? 429 : 500 }
    );
  }
  return NextResponse.json({ ok: true, kind: reinvite ? "invite" : "recovery", lang });
}
