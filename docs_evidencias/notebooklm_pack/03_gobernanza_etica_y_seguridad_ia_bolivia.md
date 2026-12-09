# Gobernanza, Etica de IA y Seguridad Operativa en Bolivia — Queen Pizza

Documento fuente para consulta en **Gemini Notebook (NotebookLM)**. Establece el marco normativo, etico y tecnico de la plataforma Queen Pizza Stock & Auditoria IA.

---

## 1. Marco Normativo Boliviano Aplicado

1. **Constitucion Politica del Estado (CPE), Articulos 21 y 130:** Garantia de privacidad, intimidad y accion de proteccion de privacidad sobre datos almacenados en soportes fisicos o electronicos. En aplicacion de este principio, los datasets historicos de entrenamiento/prueba y el seed de demostracion (`seed_demo_anon.sql`) operan exclusivamente con codigos de sucursal anonimizados (`SKY`, `LINCOLN`, `PANA`, `QUILLA`, `PACHA`, `HUPER`), sin nombres ni datos personales sensibles de trabajadores.
2. **Decreto Supremo N.o 1793 (Reglamento a la Ley N.o 164):** Exige confidencialidad, trazabilidad de accesos y responsabilidad institucional en el tratamiento digital de informacion. Cada decision de auditoria registra `reviewed_by`, `reviewed_at` y `human_comment` en `public.ai_audits`, asi como cada notificacion externa en `public.automation_logs`.

---

## 2. Principios Eticos de Auditoria IA y Human-in-the-Loop (HITL)

1. **Presuncion operativa, prohibicion de imputar fraude o robo:** El Prompt Maestro (`api/_core/gemini_auditor.py`, version `v1.0`) prohibe explicitamente a Gemini inferir o acusar robo, hurto o fraude. Toda desviacion debe formularse como hipotesis operativa verificable: tara mal aplicada, tupper no descontado, despacho pendiente de confirmacion, porcionamiento en cocina o registro incompleto en IZI.
2. **Separacion Hecho vs. Hipotesis:** Toda anomalia reportada separa el hecho matematico verificado por Python de la causa operativa sugerida.
3. **Aprobacion Humana Obligatoria (HITL):**
   - La IA nunca aprueba contablemente un cierre de forma definitiva; solo Gerencia (`role = 'admin'`) puede emitir `human_status` (`APROBADO`, `AJUSTADO`, `INVESTIGAR`).
   - El webhook gratuito en Google Apps Script (`automation/apps_script_alert.gs`) crea exclusivamente un **borrador en Gmail (`GmailApp.createDraft`)** dirigido al correo fijo en `ADMIN_ALERT_EMAIL`, sin enviar correos automaticos ni aceptar destinatarios dinamicos.

---

## 3. Controles Tecnicos de Seguridad (OWASP API & Supabase RLS)

1. **Row Level Security (RLS) en PostgreSQL:** Todas las 14 tablas del esquema tienen RLS activado. Un usuario con rol `sucursal` solo lee y modifica turnos e inventarios de su propia `branch_id`, y unicamente mientras `daily_shifts.status` permanezca en `('abierto', 'despacho_recibido', 'pre_inventario')`.
2. **Autenticacion JWT en Endpoints Python:** `/api/audit_shift` y `/api/export_excel` validan el token Bearer contra Supabase Auth (`/auth/v1/user`) y verifican perfil activo en `public.profiles`.
3. **Gestion Segura de Llaves:** `SUPABASE_SERVICE_ROLE_KEY`, `GEMINI_API_KEY` y `ALERT_WEBHOOK_SECRET` residen unicamente en el entorno servidor; el cliente frontend (`VITE_*`) solo usa la llave publica (`sb_publishable_...`) y descarga Excel mediante `fetch` autenticado + `Blob` (nunca `window.open`).
4. **Sanitizacion y Zona Horaria:** Toda entrada renderizada en DOM pasa por `escapeHtml()`, y todas las fechas operativas (`shift_date`) se calculan en `America/La_Paz` (UTC-4).
