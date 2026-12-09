# Reporte de Verificación, Pruebas y Seguridad — Queen Pizza Stock & Auditoría IA (Criterio 9)

**Fecha de cierre:** 2026-12-08  
**Alcance evaluado:** Frontend Vite + Tailwind CSS (`src/`), Backend Serverless Python (`api/`), Base de datos y políticas RLS (`supabase/`), Servidor puente local (`scripts/local_api_server.py`), Automatización HITL (`automation/`) y Suite automatizada (`tests/test_reconciliation.py`).

---

## 1. Auditoría de Seguridad y Cumplimiento Técnico del Repositorio

Se inspeccionaron los 65 archivos del proyecto (excluyendo `.env.local`, aislado en [`.gitignore`](../.gitignore), y las maquetas HTML estáticas de referencia en `stitch_reference/`). Resultados obtenidos:

| Control Auditado | Regla Exigida | Resultado Verificado | Evidencia / Archivo |
| --- | --- | --- | --- |
| **Exposición de secretos reales** | `0` llaves reales (`sb_secret_`, `AIza`, JWT reales, contraseñas) en archivos versionables | **Cumple (`0` hallazgos reales)** *(en `tests/test_reconciliation.py` únicamente existen cadenas sintéticas ficticias para pruebas unitarias)* | [`.gitignore`](../.gitignore), [`.env.example`](../.env.example) |
| **Separación de prefijo `VITE_`** | Ninguna clave sensible (`SERVICE_ROLE`, `GEMINI_API_KEY`, `WEBHOOK_SECRET`, `TELEGRAM_BOT_TOKEN`) expuesta con prefijo `VITE_` | **Cumple (`0` hallazgos)** — solo `VITE_SUPABASE_URL` y `VITE_SUPABASE_ANON_KEY` llegan al bundle cliente | [`src/lib/supabaseClient.js`](../src/lib/supabaseClient.js) |
| **Regla estética Flat Matte e iconos** | `0` emojis, `0` `#FACC15`, `0` `#0D0E12`, `0` CDN Tailwind en código de aplicación | **Cumple (`0` hallazgos en `src/`)** — iconos exclusivamente SVG (`stroke-width="1.75"`) | [`src/lib/icons.js`](../src/lib/icons.js), [`src/styles/main.css`](../src/styles/main.css) |
| **Autenticación obligatoria en `/api/`** | Todo endpoint serverless exige `Authorization: Bearer <supabase_jwt>` válido y devuelve `401` ante ausencia o invalidez | **Cumple** — verificado con `test_16` (`401`) y prueba en navegador con descarga `200 OK` | [`api/_core/auth_guard.py`](../api/_core/auth_guard.py) |
| **Autorización por rol y sucursal** | Rol `sucursal` restringido a su `branch_id`; `mode=all` denegado con `403` para sucursal | **Cumple** — `assert_branch_access` y `allowed_roles=("admin", "almacen")` | [`api/audit_shift.py`](../api/audit_shift.py), [`api/export_excel.py`](../api/export_excel.py) |

---

## 2. Matriz de Casos de Prueba Reproducibles

### 2.1 Suite Automatizada Backend (`python -m pytest -v`)

Ejecución verificada tras el ajuste final: **`16 passed in 3.58s`** sobre [`tests/test_reconciliation.py`](../tests/test_reconciliation.py).

| ID Caso | Función / Escenario | Resultado Esperado | Resultado Observado | Estado |
| --- | --- | --- | --- | --- |
| `PY-01` | `test_01_tupper_mozzarella_plus_loose_weighing_with_tare` | 2 tuppers (5,120 g) + 2,350 bruto − 350 tara = 12,240.0 g neto sin error | `whole_net=10240.0`, `weighings_net=2000.0`, `net_qty=12240.0`, `has_negative_tare_error=False` | **PASS** |
| `PY-02` | `test_02_multiple_weighings_champinon_and_tuppers` | Suma de múltiples pesajes en `weighings_json` descontando cada tara | Neto exacto acumulado por envase sin pérdida de decimales | **PASS** |
| `PY-03` | `test_03_half_dough_and_fractional_toppings` | Soporte de medias masas (`0.5`) y toppings fraccionarios (`4.5`) | Cantidades decimales preservadas sin redondeo entero | **PASS** |
| `PY-04` | `test_04_negative_tare_error_preserves_negative_and_flags` | Si `gross_g < tare_g` (`120 < 350`), conservar negativo `-230.0` y activar `PESO_NEGATIVO` | `net_qty=-230.0`, bandera `PESO_NEGATIVO`, `has_critical_anomaly=True` | **PASS** |
| `PY-05` | `test_05_high_merma_over_threshold` | Merma de `8.4%` (> umbral `8.0%`) dispara `MERMA_ALTA` y `has_critical_anomaly=True` | `python_flag="MERMA_ALTA"`, `has_critical_anomaly=True` | **PASS** |
| `PY-06` | `test_06_merma_within_tolerance_ok` | Merma de `2.5%` (<= `8.0%`) marca bandera `OK` | `python_flag="OK"`, sin anomalía crítica | **PASS** |
| `PY-07` | `test_07_zero_theoretical_consumption_division_protection` | Consumo teórico = `0` evita `ZeroDivisionError` y etiqueta `SIN_RECETA` | `merma_pct=None`, `python_flag="SIN_RECETA"` | **PASS** |
| `PY-08` | `test_08_negative_real_consumption` | Cuando `FIN_hoy > INICIO_hoy`, `consumo_real < 0` y etiqueta `CONSUMO_NEGATIVO` | `consumo_real < 0`, `python_flag="CONSUMO_NEGATIVO"` | **PASS** |
| `PY-09` | `test_09_gemini_auditor_rail_forces_en_revision_on_critical_anomaly` | Aunque el mock Gemini devuelva `APROBADO`, el riel Python fuerza `EN_REVISION` | `ai_verdict == "EN_REVISION"` impuesto por `enforce_audit_rails()` | **PASS** |
| `PY-10` | `test_10_excel_generation_four_sheets_and_izi_sort_order` | Libro `.xlsx` en memoria con 4 hojas y `Orden_IZI_Soluciones` ordenado | 4 hojas válidas con `izi_sort_order` ascendente | **PASS** |
| `PY-11` | `test_11_supabase_admin_headers_sb_secret_vs_legacy_jwt` | Con `sb_secret_...` solo envía `apikey` sin `Authorization: Bearer`; con `eyJ...` envía ambos | Encabezados emitidos según tipo de llave | **PASS** |
| `PY-12` | `test_12_gemini_fallback_deterministic_when_api_fails` | Ante excepción/timeout de Gemini API, genera auditoría determinista segura | Dictamen `APROBADO`/`EN_REVISION` completo sin caída del endpoint | **PASS** |
| `PY-13` | `test_13_heterogeneous_tares_per_weighing` | Distintas taras personalizadas dentro de un mismo `weighings_json` | Cada fila descuenta su propia `tare_g` exacta | **PASS** |
| `PY-14` | `test_14_excel_ooxml_signature_and_xml_sanitization` | Binario inicia con firma ZIP/OOXML `PK\x03\x04` y limpia caracteres de control XML | `xlsx_bytes[:4] == b"PK\x03\x04"` y celdas XML saneadas | **PASS** |
| `PY-15` | `test_15_supabase_url_normalization_strips_rest_and_auth_suffixes` | `normalize_supabase_url` y `get_supabase_url` eliminan `/rest/v1` y `/auth/v1` | Retorna raíz limpia `https://demo.supabase.co` | **PASS** |
| `PY-16` | `test_16_api_endpoints_reject_missing_jwt_with_401` | `execute_audit_shift` y `execute_export_excel` sin JWT lanzan `AuthError(401)` | `exc.status_code == 401` en ambos endpoints | **PASS** |

### 2.2 Pruebas Funcionales y Responsivas en Navegador Interno

Ejecutadas sobre `http://localhost:5174/` conectado al puente Python local (`http://127.0.0.1:8000`) y Supabase real en los viewports **Celular (`390x844`)**, **Tablet Cocina (`790x645`)** y **PC Escritorio (`1366x768`)**:

| ID Caso | Vista / Viewport | Escenario Probado | Resultado Esperado | Resultado Observado | Estado |
| --- | --- | --- | --- | --- | --- |
| `UI-01` | Login (`390x844`, `790x645`, `1366x768`) | Render de formulario e imagen local `/images/horno-queen-pizza.jpg` | Split 2 col desde `md:`, sin overflow ni emojis | `0` overflow, `0` `console.error`, tildes correctas | **PASS** |
| `UI-02` | Cocina `790x645` (`PANA`) | Altura de `<header>` y `<footer>`, grilla 2 columnas, búsqueda y progreso | `header + footer <= 112 px`, `html.width <= 790 px`, exactamente 3 sub-tabs de conteo | `header=48.0 px`, `footer=46.4 px` (**`94.4 px`**), `html.width=775.2 px`, ambas columnas encajadas en `755.2 px` | **PASS** |
| `UI-03` | Cocina `790x645` (Tara editable) | Editar `Peso bruto = 1940` y `Tara envase = 245` sin perder foco | Fórmula en vivo `(1,940 − 245) g = 1,695 g neto` y borde verde `Contado` | Fórmula, neto `1,695 g` y borde `border-l-success` actualizados en vivo | **PASS** |
| `UI-04` | Cocina `790x645` (Tara negativa) | Editar `Peso bruto = 120` y `Tara envase = 245` | Conservar **`-125 g`** (nunca 0), borde rojo y alerta | Conservó `-125 g` y mostró `"Peso bruto menor a la tara del envase"` | **PASS** |
| `UI-05` | Cocina `390x844` y `1366x768` | Disposición adaptativa y `"Guardar Pre-inventario"` | 1 col (`390px`), 3 col (`1366px`) y Toast verde en Supabase | `375.2 <= 390` (1 col), `1351.2 <= 1366` (3 col), Toast verde `"Pre-inventario guardado correctamente en Supabase."` | **PASS** |
| `UI-06` | Almacén Central (`1366x768`, `790x645`, `390x844`) | Click en `"Exportar Excel (.xlsx)"` (`SKY`) + tabs móviles `< 1024 px` | `HTTP 200`, `Content-Type` `spreadsheetml`, descarga `.xlsx` y 4 secciones | `HTTP 200 OK`, `application/vnd.openxmlformats-officedocument.spreadsheetml.sheet`, `queen_pizza_cierre_2026-12-08.xlsx` (`13.5 kB`) + Toast verde | **PASS** |
| `UI-07` | Gerencia IA (`1366x768`, `790x645`, `390x844`) | KPIs ejecutivos, selector de sucursales y tabla comparativa HITL | Cero desbordamiento de página, scroll interno de tabla y `0` errores | `0` overflow (`htmlW <= viewport`), `0` `console.error`, tildes íntegras | **PASS** |

---

## 3. Controles de Seguridad, Privacidad y Gobernanza

1. **Control de Acceso en Base de Datos (Supabase Auth + RLS):** Todas las tablas operativas en [`supabase/schema.sql`](../supabase/schema.sql) tienen Row Level Security habilitado. El rol `sucursal` solo lee/escribe registros de su `branch_id`, y la política `counts_write_sucursal` bloquea ediciones sobre `inventory_counts` en cuanto `daily_shifts.status` abandona `('abierto', 'despacho_recibido', 'pre_inventario')`.
2. **Validación Backend en Vercel Python:** [`api/_core/auth_guard.py`](../api/_core/auth_guard.py) verifica el JWT en `/auth/v1/user` y consulta `public.profiles.active`. Además, [`api/_core/supabase_rest.py`](../api/_core/supabase_rest.py) implementa `normalize_supabase_url()` para impedir que sufijos `/rest/v1` o `/auth/v1` en variables de entorno rompan la validación de sesión con `401`.
3. **Descarga Segura de Reportes:** `downloadAuthenticatedExcel()` en [`src/lib/utils.js`](../src/lib/utils.js) jamás expone tokens en la URL (`window.open`); envía el JWT por encabezado `Authorization: Bearer`, valida que el `Content-Type` no sea `text/html` y verifica la firma OOXML (`PK\x03\x04`) en servidor.
4. **Automatización Human-in-the-Loop (HITL) sin Envío Autónomo:** [`automation/apps_script_alert.gs`](../automation/apps_script_alert.gs) lee el destinatario fijo `ADMIN_ALERT_EMAIL` desde `PropertiesService`, valida el secreto compartido (`ALERT_WEBHOOK_SECRET`) y crea exclusivamente un **borrador en Gmail** (`GmailApp.createDraft`) cuando el dictamen es `EN_REVISION`, requiriendo revisión y envío manual por Gerencia.
5. **Privacidad y Anonimización:** Alineado con la Constitución Política del Estado de Bolivia (Arts. 21 y 130) y el D.S. 1793, los datasets de prueba y [`supabase/seed_demo_anon.sql`](../supabase/seed_demo_anon.sql) emplean códigos anónimos (`SKY`, `LINCOLN`, `PANA`, `QUILLA`, etc.) sin datos personales reales de trabajadores.

---

## 4. Limitaciones Conocidas y Mitigaciones Implementadas

1. **Ausencia de API pública en IZI Soluciones:** El sistema POS IZI Soluciones no expone API REST abierta para leer ventas o actualizar stock automáticamente.
   - *Mitigación*: Al cierre de cocina se capturan unidades vendidas por receta (`shift_sales`) y Almacén Central dispone de la vista `Modo IZI Soluciones` con botón de un clic (`Copiar Columna para IZI`) más la hoja `Orden_IZI_Soluciones` en el Excel `.xlsx` ordenadas por `items.izi_sort_order`.
2. **Conectividad requerida al cierre definitivo e invocación IA:** El conteo de las 3 Planas funciona sin conexión gracias al respaldo en `localStorage` ([`src/lib/offlineQueue.js`](../src/lib/offlineQueue.js)), pero el cierre final y la auditoría Gemini (`POST /api/audit_shift`) requieren internet.
   - *Mitigación*: Badge de estado de sincronización en vivo (`Guardado local (Sin red)` -> `Sincronizado` al recuperar señal) antes de ejecutar el cierre.
3. **Límites de cuota gratuita o latencia de Gemini API:** Ante errores `429` o timeouts externos, el modelo generativo podría no responder a tiempo.
   - *Mitigación*: `build_deterministic_fallback()` en [`api/_core/gemini_auditor.py`](../api/_core/gemini_auditor.py) garantiza un resumen determinista estructurado y `enforce_audit_rails()` impide que Gemini recalcule métricas o apruebe cierres con anomalías críticas.
