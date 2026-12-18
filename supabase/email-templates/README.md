# Plantillas de correo de Supabase Auth (B-021)

Se pegan a mano en Supabase → Authentication → Emails → Templates. Son bilingües: eligen idioma con
`user_metadata.lang` (`{{ .Data.lang }}`), que guardan la invitación de Admin, «Mi cuenta» y el reenvío.
Sin `lang`, inglés (el idioma por defecto de la plataforma).

| Plantilla en Supabase | Archivo | Asunto |
|---|---|---|
| Invite user | `invite.html` | `{{ if and .Data.lang (eq .Data.lang "es") }}Te invitaron a BBS{{ else }}You're invited to BBS{{ end }}` |
| Reset password | `recovery.html` | `{{ if and .Data.lang (eq .Data.lang "es") }}Restablece tu contraseña de BBS{{ else }}Reset your BBS password{{ end }}` |

Los enlaces usan `token_hash` hacia `/auth/callback` (verificación del lado del servidor), así que funcionan
aunque el correo se abra en otro navegador. `{{ .SiteURL }}` es el *Site URL* de Supabase:
`https://bbs.naawaconsulting.com`.

Envío: SMTP de Resend (`smtp.resend.com`, puerto 465, usuario `resend`), remitente
`noreply@bbs.naawaconsulting.com`. Las respuestas van a `hello@naawaconsulting.com`: Supabase no deja fijar
Reply-To, así que se indica en el texto del correo.
