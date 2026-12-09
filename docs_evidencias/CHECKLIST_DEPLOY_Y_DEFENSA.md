# Checklist de Despliegue en Vercel y Guion de Defensa Oral — Queen Pizza Stock & Auditoría IA

---

## 1. Variables de Entorno en Vercel Dashboard (`Project Settings -> Environment Variables`)

Configurar las siguientes variables en los entornos **Production** y **Preview** sin comillas adicionales:

| Variable | Alcance | Valor Esperado | Advertencia Crítica |
| --- | --- | --- | --- |
| `VITE_SUPABASE_URL` | Frontend (Vite) | `https://<tu-proyecto>.supabase.co` | **NO agregar `/rest/v1` ni `/auth/v1` al final.** Debe ser exclusivamente la raíz HTTPS del proyecto. |
| `VITE_SUPABASE_ANON_KEY` | Frontend (Vite) | `sb_publishable_...` *(o anon JWT legado)* | Llave pública segura para el navegador. Nunca colocar aquí la `service_role`. |
| `SUPABASE_URL` | Backend Python (`/api/*.py`) | `https://<tu-proyecto>.supabase.co` | **NO agregar `/rest/v1` ni `/auth/v1` al final.** El cliente Python valida JWT contra `<SUPABASE_URL>/auth/v1/user` y consulta `<SUPABASE_URL>/rest/v1/...`. |
| `SUPABASE_SERVICE_ROLE_KEY` | Backend Python (`/api/*.py`) | `sb_secret_...` *(o service JWT legado)* | Secreto estricto de servidor; jamás usar prefijo `VITE_`. |
| `GEMINI_API_KEY` | Backend Python (`/api/*.py`) | Llave de Google AI Studio | Secreto estricto de servidor para `google-genai` (`gemini-2.5-flash`). |
| `ALERT_WEBHOOK_URL` | Backend Python (`/api/*.py`) | URL `/exec` de Google Apps Script Web App | Opcional si se usa solo Gmail Draft; recomendado dejar activo para HITL. |
| `ALERT_WEBHOOK_SECRET` | Backend Python (`/api/*.py`) | Secreto compartido con Apps Script | Debe coincidir con la propiedad `ALERT_WEBHOOK_SECRET` en Script Properties de Google Apps Script. |
| `TELEGRAM_BOT_TOKEN` | Backend Python (`/api/*.py`) | Token del bot de Telegram *(opcional)* | Dejar vacío si no se activa el canal Telegram. |
| `TELEGRAM_CHAT_ID` | Backend Python (`/api/*.py`) | ID del grupo de Gerencia *(opcional)* | Dejar vacío si no se activa el canal Telegram. |

### Regla de Build en Vercel
- **Framework Preset:** `Vite`
- **Build Command:** `npm run build`
- **Output Directory:** `dist`
- **Routing SPA + Serverless:** controlado por [`vercel.json`](../vercel.json), que redirige todo excepto `/api/*` hacia `/index.html`.
- **Dependencias Python:** Vercel instala automáticamente [`requirements.txt`](../requirements.txt) (`openpyxl`, `requests`, `google-genai`, `python-dotenv`, `pytest`), manteniendo el paquete por debajo de 250 MB.

---

## 2. Verificación Post-Deploy en la URL Pública de Vercel

Ejecutar en orden inmediatamente después de finalizar el despliegue en `https://<tu-app>.vercel.app`:

1. **Verificación de bloqueo sin autenticación (`401`):**
   - Abrir en navegador o `curl -i https://<tu-app>.vercel.app/api/export_excel?shift_id=00000000-0000-4000-8000-000000000001&mode=branch` -> debe devolver **`HTTP 401 Unauthorized`** con JSON (`MISSING_AUTH_HEADER`).
2. **Pre-carga demo con fechas de hoy en Bolivia (`America/La_Paz`):**
   - Ejecutar [`supabase/seed_demo_anon.sql`](../supabase/seed_demo_anon.sql) en Supabase SQL Editor antes de iniciar la demostración.
3. **Login rol Sucursal (`sky@queenpizza.bo`):**
   - Confirmar ingreso directo a Vista Cocina sin barra administrativa (`#admin-nav-bar`).
   - En un turno abierto (`PANA` o `QUILLA`), probar ingreso de `Peso bruto (g)` y edición manual de `Tara envase (g)` comprobando fórmula en vivo, alerta negativa y `"Guardar Pre-inventario"` con Toast verde.
4. **Login rol Almacén (`almacen@queenpizza.bo`):**
   - Confirmar carga de las 4 secciones (`Despachos Mañana`, `Cierres por Sucursal`, `Modo IZI Soluciones`, `Catálogo y Taras`).
   - Seleccionar sucursal `SKY` y hacer clic en **`Exportar Excel (.xlsx)`**: confirmar descarga válida (`HTTP 200`, `Content-Type: application/vnd.openxmlformats-officedocument.spreadsheetml.sheet`) y abrir el `.xlsx` en Excel verificando sus 4 hojas (`Resumen_Sucursal`, `Cierre_3_Planas`, `Orden_IZI_Soluciones`, `Auditoria_IA`).
   - Probar **`Copiar Columna para IZI`** verificando orden exacto de `izi_sort_order`.
5. **Login rol Gerencia (`admin@queenpizza.bo`):**
   - Seleccionar `LINCOLN` (`EN_REVISION`), inspeccionar merma `8.45%` en Queso Mozzarella y saldo `-30 g` (`PESO_NEGATIVO`) en Champiñón.
   - Ejecutar **`Ejecutar Auditoría IA`** o **`Re-auditar Turno`** verificando respuesta `HTTP 200 OK` desde `POST /api/audit_shift`, registro en `ai_audits` y creación del borrador en Gmail cuando corresponde (`EN_REVISION`).
   - Registrar una decisión Human-in-the-Loop (`Aprobar Cierre` / `Solicitar Ajuste` / `Marcar para Investigar`) y verificar persistencia en Supabase.

---

## 3. Guion Cronometrado de Defensa Oral Individual (4 Minutos Exactos)

### Minuto 0:00 – 0:50 | Problema Real y Objetivo Operativo
- "Queen Pizza opera 6 sucursales en Cochabamba. Cada noche, cocina pesaba sus 3 planas en hojas impresas y cada mañana Almacén transcribía manualmente esas cifras hacia IZI Soluciones."
- "Ese flujo manual generaba tres fallas frecuentes: contar en una hoja de sucursal o fecha equivocada, olvidar restar la tara real de cada tupper u ocultar errores con cero, y doble digitación diaria hacia IZI Soluciones sin trazabilidad de merma ni alerta temprana."
- "Nuestro objetivo fue reemplazar las hojas físicas por una web app operativa con cálculo determinista de taras, auditoría asistida por Gemini bajo rieles estrictos y alerta Human-in-the-Loop."

### Minuto 0:50 – 1:55 | Arquitectura y Demostración en Vivo de Cocina (`790x645`)
- Muestra la Vista Cocina en tamaño tablet (`790x645`):
  - "El diseño Flat Matte concentra `<header>` y `<footer>` en apenas `94.4 px` dejando área útil amplia en tablet, funciona offline respaldando en `localStorage` y usa la fecha de Bolivia UTC-4."
  - Ingresa en vivo en una tarjeta abierta: `Peso bruto = 1940`, `Tara envase = 245` -> muestra la fórmula en tiempo real `(1,940 − 245) g = 1,695 g neto` en verde.
  - Cambia `Peso bruto = 120` manteniendo `Tara envase = 245` -> muestra cómo el sistema **no oculta** el error: preserva `-125 g`, pinta la tarjeta en rojo y dispara `"Peso bruto menor a la tara del envase"`.

### Minuto 1:55 – 2:55 | Almacén Central, Modo IZI Soluciones y Excel `.xlsx`
- Cambia a Almacén Central:
  - "En `Modo IZI Soluciones`, las cifras ya vienen ordenadas exactamente según la secuencia de pantallas de IZI (`izi_sort_order`), permitiendo copiar la columna completa en un clic o descargar el libro Excel `.xlsx` de 4 hojas mediante petición autenticada con JWT."
  - Muestra la descarga en vivo y el Toast de confirmación.

### Minuto 2:55 – 4:00 | Auditoría IA Determinista + HITL y Cierre de Calidad
- Cambia a Gerencia IA sobre `LINCOLN`:
  - "Python ejecuta el 100% de las matemáticas (`fn_get_shift_balance`, consumo real vs. consumo teórico por receta y merma porcentual). Gemini 2.5 Flash nunca calcula ni redondea cifras: solo redacta el resumen ejecutivo, prioriza anomalías y sugiere una lista de verificación."
  - "Además, nuestro riel `enforce_audit_rails()` fuerza el estado `EN_REVISION` si existe merma > 8% o peso negativo aunque el modelo opinara lo contrario. Cuando hay anomalías, el webhook dispara un **borrador en Gmail** mediante Apps Script —nunca un correo automático— para que Gerencia decida y apruebe mediante Human-in-the-Loop."
  - Cierra resumiendo evidencias: `16` pruebas `pytest` aprobadas, `0` secretos en código y validación visual en móvil, tablet y escritorio.

---

## 4. 6 Preguntas Probables del Docente Evaluador y Respuestas Técnicas

### 1. ¿Por qué usaron Supabase (PostgreSQL + RLS) en lugar de Google Sheets?
- Google Sheets carece de aislamiento estricto por fila/sucursal, no soporta restricciones `CHECK` atómicas ni bloqueos transaccionales tras el cierre de turno, y sufre condiciones de carrera cuando 6 sucursales sincronizan inventarios simultáneamente. PostgreSQL en Supabase garantiza integridad referencial (`items`, `containers`, `recipes`), cálculos reproducibles en SQL (`fn_get_shift_balance`) y políticas RLS que impiden por base de datos que una sucursal modifique su conteo después de cerrar el turno.

### 2. ¿Por qué implementaron el Webhook en Google Apps Script en lugar de Make o n8n?
- Google Apps Script es 100% gratuito sin límite mensual de operaciones ni servidores pagos adicionales, se autentica nativamente con Gmail del operador y permite ejecutar `GmailApp.createDraft()` para cumplir el principio Human-in-the-Loop (el sistema prepara la evidencia pero un humano revisa y decide antes de enviar). Si mañana la empresa desea migrar a n8n o Slack, solo cambia `ALERT_WEBHOOK_URL` manteniendo el mismo contrato JSON en `webhook_notifier.py`.

### 3. ¿Cómo funciona exactamente RLS en la mañana vs. al cierre del turno?
- El perfil autenticado en `public.profiles` posee `role` (`sucursal`, `almacen`, `admin`) y `branch_id`. Durante el turno (`daily_shifts.status IN ('abierto', 'despacho_recibido', 'pre_inventario')`), la política `counts_write_sucursal` autoriza al usuario de esa sucursal a registrar recepciones de despacho y conteos. En el cierre, el frontend guarda primero ventas (`shift_sales`) e `inventory_counts (stage='cierre')` y luego actualiza `daily_shifts.status = 'cerrado'`. A partir de ese instante, cualquier escritura adicional desde sucursal es rechazada automáticamente por PostgreSQL RLS, quedando únicamente habilitada la revisión HITL de Gerencia (`admin`).

### 4. ¿Cómo evitan las alucinaciones matemáticas o falsas aprobaciones de Gemini?
- Aplicamos separación estricta entre cálculo determinista y síntesis cognitiva en `api/_core/gemini_auditor.py`. Primero, Python calcula todo (`consumo_real`, `consumo_teorico`, `variacion_qty`, `merma_pct` y banderas `PESO_NEGATIVO`, `CONSUMO_NEGATIVO`, `MERMA_ALTA`, `SIN_RECETA`). Gemini recibe esos hechos verificados con `temperature=0.1` y salida JSON restringida. Luego, `enforce_audit_rails()` verifica programáticamente que si `has_critical_anomaly` es `True`, el veredicto final sea obligatoriamente `EN_REVISION`, y si falla la API externa actúa `build_deterministic_fallback()` sin inventar datos.

### 5. ¿Cómo se demuestra paso a paso un cálculo real en vivo?
- Para un insumo dado (ej. Queso Mozzarella en `LINCOLN`):
  1. `inicio_hoy = fin_ayer + despacho_hoy` (ej. `5,120 g + 9,740 g recibidos = 14,860 g`).
  2. Al cierre, cocina ingresa enteros y pesajes en balanza: `1 tupper entero (5,120 g) + balanza (460 g bruto − 350 g tara = 110 g) = 5,230 g = fin_hoy`.
  3. `consumo_real = inicio_hoy − fin_hoy = 14,860 − 5,230 = 9,630 g`.
  4. `consumo_teorico` proviene de `shift_sales × recipe_ingredients` (ej. ventas IZI equivalentes a `8,880 g`).
  5. `variacion_qty = 9,630 − 8,880 = +750 g`; `merma_pct = (750 / 8,880) × 100 = 8.45%`. Como `8.45% > 8.0%`, Python asigna `MERMA_ALTA` y activa `EN_REVISION`.

### 6. ¿Cómo resuelven la integración con IZI Soluciones si no existe API pública?
- Resolvimos el cuello de botella de transcripción mediante un puente determinista ordenado: el catálogo `public.items` almacena el atributo `izi_sort_order` y `izi_name` replicando exactamente el orden de columnas/filas en la pantalla de IZI Soluciones. En Almacén Central, la vista `Modo IZI Soluciones` y la hoja `Orden_IZI_Soluciones` del `.xlsx` ordenan todos los saldos netos bajo ese mismo índice, permitiendo copiar la columna completa en un clic (`Copiar Columna para IZI`) y pegarla sin reordenar ni equivocarse de sucursal o insumo.
