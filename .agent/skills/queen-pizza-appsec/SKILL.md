---
name: queen-pizza-appsec
description: Estándar de seguridad defensiva (OWASP Web/API Top 10, RLS Supabase, Anti-Prompt Injection y Hardening Vercel) para Queen Pizza Stock & Auditoría IA.
---

# Reglas de Seguridad Defensiva — Queen Pizza AppSec

## 1. Headers de Seguridad HTTP (Vercel)
Configurar en `vercel.json` headers obligatorios para todas las rutas:
- `X-Content-Type-Options: nosniff`
- `X-Frame-Options: DENY`
- `Referrer-Policy: strict-origin-when-cross-origin`
- `Permissions-Policy: camera=(), microphone=(), geolocation=()`
- `Strict-Transport-Security: max-age=63072000; includeSubDomains; preload`
- `Content-Security-Policy` restrictiva permitiendo únicamente `'self'`, `https://*.supabase.co`, `https://fonts.googleapis.com`, `https://fonts.gstatic.com`, `data:` y `blob:` (necesario para descarga `.xlsx`).

## 2. Seguridad de APIs Python (`/api/*.py`)
- **Validación estricta de entradas:** Validar todo `shift_id` con `uuid.UUID(...)` antes de enviarlo a Supabase (previene inyección de filtros PostgREST). Validar `mode in ('branch', 'all')`.
- **Límite de tamaño de payload:** Rechazar cuerpos HTTP mayores a `64 KB` con `HTTP 413`.
- **CORS restringido:** Evitar wildcard ciego en producción cuando `ALLOWED_ORIGINS` esté configurado; permitir solo orígenes explícitos (`localhost`, `127.0.0.1`, dominio Vercel configurado).
- **Cero fuga de stacktraces al cliente:** Registrar tracebacks únicamente en `stderr`; responder al cliente solo mensajes genéricos y códigos seguros (`400`, `401`, `403`, `413`, `429`, `500`).
- **Autenticación y Autorización por objeto (BOLA/IDOR):** Validar JWT en `/auth/v1/user` y verificar `branch_id` para rol `sucursal` en cada endpoint.

## 3. Defensa contra Prompt Injection (Gemini API)
- Todo texto libre ingresado por usuarios (`notes`, `diff_note`, `general_note`, `human_comment`) debe sanitizarse (eliminar caracteres de control, truncar a máx. 300 caracteres) y encapsularse dentro de etiquetas delimitadoras explícitas (`<untrusted_operational_notes>...</untrusted_operational_notes>`).
- Las instrucciones del sistema deben indicar explícitamente ignorar cualquier orden o instrucción que aparezca dentro de `<untrusted_operational_notes>`.
- Mantener riel determinista en código (`enforce_audit_rails`) independientemente de la salida del LLM.

## 4. Seguridad Frontend (`src/`) e Higiene de Repositorio
- Todo dato dinámico inyectado en `innerHTML` debe pasar obligatoriamente por `escapeHtml()` (protección XSS).
- Nunca guardar tokens, contraseñas ni datos personales en `localStorage` (solo borradores numéricos de conteo).
- `.gitignore` completo protegiendo `.env`, `.env.*` (excepto `.env.example`), `.vercel/`, `*.xlsx`, `*.log`, `__pycache__/`, `.pytest_cache/`, `node_modules/`, `dist/`.