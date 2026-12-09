# Borrador Técnico de Informe Final — Queen Pizza Stock & Auditoría IA

**Programa:** Posgrado FCE-UMSS  
**Proyecto:** Plataforma Web de Control de Inventarios 3 Planas, Conciliación IZI Soluciones y Auditoría IA Human-in-the-Loop  
**Versión de cierre:** `v1.0` (2026-12-08)

---

## 1. Descripción del Proyecto

### 1.1 Problemática Operativa Real
Queen Pizza opera 6 sucursales en Cochabamba con un flujo diario de abastecimiento matutino desde Almacén Central y cierre nocturno de inventarios por sucursal. En la operación previa basada en papel:
- El personal de cocina registraba los conteos nocturnos sobre tres planillas impresas ("3 Planas": Toppings, Bases y Refrescos) mediante pesaje en balanza digital, anotando tuppers enteros, pesos brutos y fracciones.
- Con frecuencia se producían errores de registro al escribir sobre la hoja de otra sucursal o fecha, omitir el descuento exacto de la tara variable de cada envase (o enmascarar pesos negativos con cero), y perder consistencia cuando los turnos cerraban pasadas las 23:00 hora local.
- A la mañana siguiente, Almacén Central debía interpretar manualmente las anotaciones en papel, calcular consumos reales y volver a digitar uno por uno cada insumo dentro de **IZI Soluciones** siguiendo un orden distinto al de las hojas de cocina, generando retrasos operativos y mermas no auditadas a tiempo.

### 1.2 Objetivo General
Diseñar e implementar una aplicación web operativa, segura y auditable para unificar la recepción matutina, el pesaje guiado con taras editables, la conciliación matemática de inventarios frente a ventas de IZI Soluciones y la auditoría ejecutiva asistida por IA bajo control Human-in-the-Loop (HITL).

### 1.3 Cuatro Funcionalidades Clave
1. **Recepción y Cierre Guiado en Cocina (3 Planas + Taras Editables):** Confirmación matutina de despachos (`1. Llegada Mañana`), buscador instantáneo, filtros por estado, progreso de conteo y cálculo en vivo por envase con tara editable (`Tara envase (g)`), preservación estricta de pesos negativos (`PESO_NEGATIVO`) y respaldo offline en `localStorage`.
2. **Motor Determinista de Conciliación:** Cálculo exacto en PostgreSQL (`fn_get_shift_balance`) y Python (`reconciliation.py`) de `inicio_hoy = fin_ayer + despacho_hoy`, `consumo_real = inicio_hoy − fin_hoy`, `consumo_teorico` según recetas vendidas y `merma_pct`.
3. **Almacén Central y Puente Ordenado IZI Soluciones:** Emisión de despachos matutinos, monitoreo consolidado de cierres por sucursal, vista `Modo IZI Soluciones` ordenada por `izi_sort_order` para copia en un clic y exportación `.xlsx` autenticada de 4 hojas.
4. **Auditoría Cognitiva con Rieles + Alerta HITL:** Evaluación mediante `gemini-2.5-flash` protegida por rieles programáticos anti-alucinación, revisión humana en panel de Gerencia y generación de borradores de alerta en Gmail vía Google Apps Script cuando el dictamen es `EN_REVISION`.

- **Referencia Control 1:** `[Enlace al Control 1 — Definir enlace de entrega en Moodle/Drive]`

---

## 2. Diseño de la Solución

La solución separa estrictamente el **núcleo determinista** (cálculos matemáticos y reglas de control interno en PostgreSQL/Python) de la **capa cognitiva** (síntesis ejecutiva y lista de verificación generada por Gemini API) y somete toda acción crítica a **aprobación humana (HITL)**.

```mermaid
flowchart LR
  C["Cocina (Tablet / Móvil)"] -->|"Recepción + 3 Planas + Ventas IZI"| S[("Supabase PostgreSQL + Auth + RLS")]
  A["Almacén Central"] -->|"Despachos Mañana"| S
  A -->|"Exportar .xlsx / Copiar IZI"| API["Vercel Python /api/*.py"]
  C -->|"POST /api/audit_shift (JWT)"| API
  S <-->|"fn_get_shift_balance + CRUD"| API
  API -->|"Hechos Python Verificados"| G["Gemini 2.5 Flash + Rieles Python"]
  G -->|"EN_REVISION -> ai_audits"| W["Webhook Google Apps Script"]
  W -->|"GmailApp.createDraft (HITL)"| M["Gerencia (AdminAudit)"]
  S <-->|"Aprobar / Ajustar / Investigar"| M
```

### Flujo Operativo Diario (Hora Bolivia `America/La_Paz`, UTC-4)
1. **Mañana (Almacén -> Cocina):** Almacén registra el despacho por sucursal; cocina confirma recepción o reporta diferencias (`received_qty`, `diff_note`).
2. **Tarde / Cierre (Cocina):** El encargado captura las 3 planas con taras personalizadas por contenedor y las unidades vendidas en IZI (`shift_sales`), pudiendo guardar un pre-inventario intermedio o cerrar el turno.
3. **Auditoría Híbrida (`/api/audit_shift`):** Tras cerrar conteos y bloquear edición de sucursal mediante RLS, Python calcula variaciones y mermas, invoca Gemini bajo salida JSON estructurada, aplica `enforce_audit_rails()` y registra un borrador en Gmail si detecta anomalías (`MERMA_ALTA`, `PESO_NEGATIVO` o `CONSUMO_NEGATIVO`).
4. **Revisión y Carga IZI (Gerencia y Almacén):** Gerencia audita y registra su decisión (`APROBADO`, `AJUSTADO`, `INVESTIGAR`), mientras Almacén copia la columna ordenada o descarga el reporte `.xlsx`.

- **Referencia Control 2:** `[Enlace al Control 2 — Definir enlace de diseño/arquitectura]`

---

## 3. Herramientas y Recursos Utilizados

- **Stack Tecnológico (Camino B):** Frontend en **Vite + JavaScript Vanilla + Tailwind CSS compilado localmente** (sin CDN, paleta Flat Matte oscura); Base de datos, autenticación y autorización en **Supabase (PostgreSQL + Auth + RLS)**; Backend serverless en **Python 3 (`BaseHTTPRequestHandler`) sobre Vercel** con `openpyxl`, `requests` y `google-genai`; Automatización gratuita HITL con **Google Apps Script + Gmail Draft**.
- **Ingeniería de Prompts (4 Pilares):** Todos los prompts maestros del proyecto ([`docs_evidencias/prompts_maestros.md`](prompts_maestros.md)) siguen la estructura explícita `ROL`, `CONTEXTO`, `TAREA` y `RESTRICCIONES`. En [`api/_core/gemini_auditor.py`](../api/_core/gemini_auditor.py), la restricción principal prohíbe al modelo recalcular o redondear métricas producidas por Python.
- **Fuentes Curadas y Normativa:** Sistematizadas en [`docs_evidencias/matriz_fuentes.md`](matriz_fuentes.md), contrastando la Constitución Política del Estado de Bolivia (Arts. 21 y 130 sobre privacidad), el D.S. 1793 sobre tratamiento seguro de datos, la documentación oficial de Supabase RLS y llaves `sb_secret_` / `sb_publishable_`, los límites de despliegue Python en Vercel (`< 250 MB`), salidas estructuradas de Gemini API y OWASP API Security Top 10.
- **Curación de Datos (`bruto/curado`) y Pack Gemini Notebook (NotebookLM):** El pipeline [`docs_evidencias/bruto_curado/clean_paper_data.py`](bruto_curado/clean_paper_data.py) procesa 20 registros brutos simulados de hojas físicas y genera 27 filas atómicas curadas (desagregando celdas compuestas, normalizando fracciones `1/2 -> 0.5`, deduplicando 2 registros y preservando `-230.0 g` como `PESO_NEGATIVO`). Además se prepararon 4 documentos de conocimiento en [`docs_evidencias/notebooklm_pack/`](notebooklm_pack/) para trazabilidad operativa.

---

## 4. Implementación del Proyecto

### 4.1 Frontend Operativo (`src/`)
- **Sistema Visual Flat Matte y Componentes:** Configurado en [`tailwind.config.js`](../tailwind.config.js) y [`src/styles/main.css`](../src/styles/main.css) sobre `#121316`, `#1B1D22`, `#23262E`, `#D4A017`, `#15803D` y `#B91C1C`. Iconografía exclusivamente vectorial en [`src/lib/icons.js`](../src/lib/icons.js) y notificaciones no intrusivas en [`src/components/Toast.js`](../src/components/Toast.js).
- **Vista Cocina ([`src/pages/KitchenInventory.js`](../src/pages/KitchenInventory.js)):** Diseño responsivo optimizado para tablet (`790x645`: `<header>` de `48.0 px` y `<footer>` de `46.4 px`), buscador instantáneo, filtros (`Todos`, `Pendientes`, `Con alerta`), barra de progreso, cálculo espejo en [`src/lib/tareCalculator.js`](../src/lib/tareCalculator.js) (`calculateNetQty` y `formatNetFormula`) con campo editable `Tara envase (g)`, cola offline en [`src/lib/offlineQueue.js`](../src/lib/offlineQueue.js) y fecha operativa en Bolivia (`getBoliviaDateISO()`).
- **Almacén Central y Gerencia ([`src/pages/WarehouseCentral.js`](../src/pages/WarehouseCentral.js), [`src/pages/AdminAudit.js`](../src/pages/AdminAudit.js)):** Navegación adaptativa por rol en [`src/router.js`](../src/router.js), barra horizontal sin scrollbars visibles en móvil/tablet (`< 1024 px`), `Modo IZI Soluciones`, descarga autenticada `fetch + Blob` ([`src/lib/utils.js`](../src/lib/utils.js)) y consola HITL de Gerencia.

### 4.2 Base de Datos (`supabase/`)
- **Esquema Único ([`supabase/schema.sql`](../supabase/schema.sql)):** 13 tablas operativas, políticas RLS por `branch_id` y etapa del turno, y la función `fn_get_shift_balance(p_shift_id)` que consolida inventario inicial, fin del turno y consumo real.
- **Seed Anonimizado ([`supabase/seed_demo_anon.sql`](../supabase/seed_demo_anon.sql)):** Crea datos dinámicos relativos a `(NOW() AT TIME ZONE 'America/La_Paz')::date` con estados `aprobado` (`SKY`), `en_revision` con merma `8.45%` y peso negativo `-30 g` (`LINCOLN`), y turnos `abierto` (`PANA`, `QUILLA`).

### 4.3 Backend Serverless Python (`api/`) y Puente Local
- **Endpoints:** `POST /api/audit_shift` ([`api/audit_shift.py`](../api/audit_shift.py)) y `GET /api/export_excel` ([`api/export_excel.py`](../api/export_excel.py)), desplegados junto a [`vercel.json`](../vercel.json).
- **Módulos Nucleares:** `auth_guard.py` (JWT + rol/sucursal), `supabase_rest.py` (soporte `sb_secret_` / JWT legado + `normalize_supabase_url()`), `reconciliation.py`, `gemini_auditor.py`, `excel_builder.py` (4 pestañas OOXML validado) y `webhook_notifier.py` (idempotente sobre `automation_logs`).
- **Desarrollo Local:** [`scripts/local_api_server.py`](../scripts/local_api_server.py) junto al proxy de [`vite.config.js`](../vite.config.js) replica localmente las rutas `/api/*` de Vercel.
- **Automatización HITL:** [`automation/apps_script_alert.gs`](../automation/apps_script_alert.gs) y su guía [`automation/README_WEBHOOK.md`](../automation/README_WEBHOOK.md).

---

## 5. Pruebas y Seguridad

Los controles detallados constan en [`docs_evidencias/reporte_verificacion_y_seguridad.md`](reporte_verificacion_y_seguridad.md):
- **Suite Backend (`python -m pytest -v`):** **`16 passed in 3.58s`** cubriendo cálculo de tuppers, fracciones, preservación de negativos (`PESO_NEGATIVO`), umbrales de merma (`> 8.0%`), división entre cero (`SIN_RECETA`), rieles `enforce_audit_rails()` y fallback determinista Gemini, generación OOXML `PK\x03\x04` de 4 hojas, compatibilidad `sb_secret_`, normalización de `SUPABASE_URL` y rechazo `HTTP 401` sin JWT.
- **Build de Producción (`npm.cmd run build`):** `59 modules transformed`, compilación limpia sin errores ni dependencias CDN.
- **Auditoría en Navegador Interno:** Verificada en `390x844` (Celular), `790x645` (Tablet Cocina) y `1366x768` (PC Escritorio) con `0` errores de consola, `0` desbordamiento horizontal, prueba interactiva de tara editable (`1,940 − 245 = 1,695 g` y `120 − 245 = -125 g`) y descarga real de `queen_pizza_cierre_2026-12-08.xlsx` (`HTTP 200 OK`, `13.5 kB`, `spreadsheetml`).
- **Seguridad y Privacidad:** Separación estricta de secretos servidor vs. variables `VITE_`, `0` llaves reales expuestas en archivos versionables, aislamiento de sucursales por RLS y datos completamente anonimizados sin nombres ni correos personales en los sets de prueba.

---

## 6. Ciclos de Mejora

La evolución completa se documenta en [`docs_evidencias/bitacora_5_ciclos.md`](bitacora_5_ciclos.md). En síntesis, se ejecutaron 5 ciclos funcionales comprobados:
1. **`v0.2` Integridad de Taras Negativas y Heterogéneas:** Preservación de `PESO_NEGATIVO` y tara editable por contenedor con fórmula en vivo.
2. **`v0.3` Autenticación `sb_secret_`, URL Base y Bundle Vercel `< 250 MB`:** Headers condicionales, `normalize_supabase_url()` y aislamiento de `pandas` en `requirements-dev.txt`.
3. **`v0.4` Exportación `.xlsx` Local y Flujo IZI:** Servidor puente Python local, validación de `Content-Type` en cliente y hoja `Orden_IZI_Soluciones`.
4. **`v0.5` Resiliencia Cocina (UTC-4, Offline y Tablet `790x645`):** Fecha Bolivia, cola `localStorage`, layout fluido de 2 columnas sin overflow (`94.4 px` entre header y footer), `Toast.js` y depuración de navegación.
5. **`v1.0` Anti-Alucinación Gemini + Webhook Idempotente HITL:** Rieles `enforce_audit_rails()`, fallback determinista y Borrador Gmail en Apps Script.

---

## 7. Conclusiones

### 7.1 Logros Medibles
- Eliminación del riesgo de contar en hojas de sucursal o fecha equivocadas mediante sesión autenticada por rol/sucursal y fecha automática de Bolivia (`America/La_Paz`).
- Transparencia total en el pesaje de balanza al restar taras editables por contenedor y exponer de inmediato errores de tara negativa (`-125 g`) en lugar de ocultarlos.
- Reducción de la fricción hacia IZI Soluciones mediante copiado en un clic y exportación `.xlsx` de 4 hojas ordenada por `izi_sort_order`.
- Auditoría nocturna determinista complementada con IA explicativa bajo rieles programáticos verificados por 16 pruebas automatizadas y pruebas funcionales en 3 resoluciones reales.

### 7.2 Limitaciones Conocidas
- **Integración con IZI Soluciones:** Al no existir API pública en el POS, la carga final hacia IZI sigue asistida mediante portapapeles ordenado y archivo `.xlsx` en lugar de sincronización API directa.
- **Conectividad al cierre:** Aunque el conteo de cocina resiste desconexiones temporales en `localStorage`, el cierre definitivo y la ejecución de Gemini requieren acceso a red.
- **Cuotas externas de IA:** Sujetas a disponibilidad y límites del plan de Gemini API, mitigados mediante fallback determinista.

### 7.3 Evolución Futura
1. Conector automático con IZI Soluciones en caso de habilitarse API oficial o importador CSV/webhook desde el POS.
2. Análisis histórico semanal de merma por insumo, sucursal y turno para detectar tendencias estacionales.
3. Escaneo opcional por código QR en envases estándar para autocompletar instantáneamente su peso tara en balanza.
