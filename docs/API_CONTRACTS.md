# Contratos de API Serverless — Queen Pizza Stock & Auditoria IA

Documento de referencia para las funciones serverless en Python desplegadas bajo `/api/*.py` en Vercel y consumidas por el frontend Vite mediante Supabase Auth.

Fuente de verdad del esquema de base de datos: [`supabase/schema.sql`](../supabase/schema.sql).

---

## 1. Autenticacion, Autorizacion y Formato de Errores

### Encabezado obligatorio en todos los endpoints

```http
Authorization: Bearer <supabase_jwt>
```

El backend valida el token JWT contra Supabase Auth (`SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY`), consulta el registro correspondiente en `public.profiles` (`id`, `role`, `branch_id`, `active`) y rechaza usuarios inactivos o sin sesion valida.

### Matriz de permisos por rol (`profiles.role`)

| Endpoint | `admin` | `almacen` | `sucursal` |
| --- | --- | --- | --- |
| `POST /api/audit_shift` | Permitido en cualquier sucursal | Permitido en cualquier sucursal | Permitido solo si `daily_shifts.branch_id == profiles.branch_id` |
| `GET /api/export_excel?mode=branch` | Permitido en cualquier sucursal | Permitido en cualquier sucursal | Permitido solo si `daily_shifts.branch_id == profiles.branch_id` |
| `GET /api/export_excel?mode=all` | Permitido | Permitido | Denegado (`403 Forbidden`) |

### Estructura estandar de error JSON

```json
{
  "error": {
    "code": "STRING_ERROR_CODE",
    "message": "Descripcion legible del error en espanol.",
    "details": {}
  }
}
```

---

## 2. `POST /api/audit_shift`

Ejecuta el motor de auditoria hibrida para un turno diario (`public.daily_shifts`):

1. Obtiene el balance determinista mediante `public.fn_get_shift_balance(p_shift_id)`.
2. Cruza `consumo_real` contra el consumo teorico calculado a partir de `public.shift_sales` + `public.recipe_ingredients` + `public.items`.
3. Invoca Gemini (`google-genai`) con los calculos deterministas de Python para generar veredicto, resumen ejecutivo, anomalias priorizadas y lista de verificacion humana (HITL).
4. Persiste el resultado en `public.ai_audits`, actualiza el estado del turno si corresponde y despacha notificaciones configuradas registrando cada canal en `public.automation_logs`.

### Request

```http
POST /api/audit_shift
Authorization: Bearer <supabase_jwt>
Content-Type: application/json
```

```json
{
  "shift_id": "a7b4f512-3c89-4d2e-9a10-55d1c0c9e101"
}
```

| Campo | Tipo | Obligatorio | Descripcion |
| --- | --- | --- | --- |
| `shift_id` | `string (uuid)` | Si | Identificador del turno en `public.daily_shifts.id`. |

### Response `200 OK`

```json
{
  "audit_id": "9f2a1d44-6b28-4f63-91b7-2c81c920a301",
  "ai_verdict": "EN_REVISION",
  "executive_summary": "Se detecto una merma superior al umbral permitido en Queso Mozzarella (+11.4%) y un faltante de Masa Grande frente a las ventas reportadas en IZI. Se recomienda revision puntual antes de aprobar el cierre.",
  "items_audit": [
    {
      "item_id": "11111111-1111-1111-1111-111111111111",
      "item_code": "QUESO_MUZZA",
      "item_name": "Queso Mozzarella",
      "plana": 2,
      "base_unit": "g",
      "fin_ayer": 12400.0,
      "despacho_hoy": 10240.0,
      "inicio_hoy": 22640.0,
      "fin_hoy": 8100.0,
      "consumo_real": 14540.0,
      "consumo_teorico": 13050.0,
      "variacion_qty": 1490.0,
      "variacion": 1490.0,
      "merma_pct": 11.42,
      "variacion_pct": 11.42,
      "merma_threshold_pct": 8.0,
      "has_negative_tare_error": false,
      "python_flag": "MERMA_ALTA",
      "flags": ["MERMA_ALTA"]
    }
  ],
  "prioritized_anomalies": [
    {
      "severity": "alta",
      "code": "MERMA_SOBRE_UMBRAL",
      "item_code": "QUESO_MUZZA",
      "item_name": "Queso Mozzarella",
      "plana": 2,
      "title": "Merma sobre umbral en Queso Mozzarella",
      "detail": "Consumo real de 14,540 g frente a 13,050 g teoricos (+11.42%, umbral 8.00%).",
      "recommended_action": "Verificar pesaje de cierre y tara aplicada al Tupper Grande Mozzarella (350 g).",
      "metric_snapshot": {
        "consumo_real": 14540.0,
        "consumo_teorico": 13050.0,
        "variacion": 1490.0,
        "variacion_pct": 11.42
      }
    }
  ],
  "human_review_checklist": [
    {
      "id": "chk-01",
      "item_code": "QUESO_MUZZA",
      "question": "Confirmar si se desconto correctamente la tara de 350 g en todos los tuppers pesados al cierre.",
      "expected_evidence": "Detalle de weighings_json en inventory_counts (stage = 'cierre').",
      "priority": "alta"
    }
  ],
  "webhook_status": {
    "apps_script_gmail": {
      "status": "ok",
      "http_status": 200,
      "detail": "Notificacion registrada en automation_logs."
    },
    "telegram": {
      "status": "ok",
      "http_status": 200,
      "detail": "Alerta enviada al grupo de Gerencia."
    },
    "webhook": {
      "status": "skipped",
      "http_status": null,
      "detail": "ALERT_WEBHOOK_URL no configurado."
    }
  }
}
```

### Definicion de campos de respuesta

- `audit_id` (`string | uuid`): UUID generado en `public.ai_audits.id`.
- `ai_verdict` (`"APROBADO" | "EN_REVISION"`): Veredicto estricto restringido por el `CHECK` de `public.ai_audits`.
- `executive_summary` (`string`): Sintesis ejecutiva guardada en `public.ai_audits.ai_summary`.
- `items_audit` (`array<object>`): Arreglo por insumo retornado por `fn_get_shift_balance` enriquecido con `consumo_teorico`, `variacion` (`consumo_real - consumo_teorico`), `variacion_pct`, `merma_threshold_pct` y `flags`.
- `prioritized_anomalies` (`array<object>`): Lista ordenada por severidad (`"alta" | "media" | "baja"`) almacenada en `public.ai_audits.anomalies_json`.
- `human_review_checklist` (`array<object>`): Puntos accionables para revision Human-in-the-Loop en Gerencia (`human_status` en `ai_audits`: `'PENDIENTE'`, `'APROBADO'`, `'AJUSTADO'`, `'INVESTIGAR'`).
- `webhook_status` (`object`): Estado por cada canal definido en `public.automation_logs.channel` (`apps_script_gmail`, `telegram`, `webhook`), con `status` (`"ok" | "error" | "skipped"`), `http_status` (`number | null`) y `detail` (`string`).

### Codigos de estado HTTP

| Codigo | Causa |
| --- | --- |
| `200 OK` | Auditoria completada, persistida en `ai_audits` y retornada correctamente. |
| `400 Bad Request` | JSON invalido o `shift_id` ausente / sin formato UUID valido. |
| `401 Unauthorized` | Token JWT faltante, expirado o invalido. |
| `403 Forbidden` | Usuario inactivo o rol `sucursal` intentando auditar otra sucursal. |
| `404 Not Found` | El `shift_id` especificado no existe en `public.daily_shifts`. |
| `409 Conflict` | El turno aun no tiene conteo de cierre (`stage = 'cierre'`) para ejecutar auditoria. |
| `422 Unprocessable Entity` | Datos inconsistentes que impiden el calculo determinista. |
| `500 Internal Server Error` | Fallo inesperado en base de datos o servicio externo. |

---

## 3. `GET /api/export_excel?shift_id=<uuid>&mode=branch|all`

Genera y descarga un libro Excel (`.xlsx`) estructurado para control de inventario, auditoria y carga operativa en IZI Soluciones.

### Request

```http
GET /api/export_excel?shift_id=a7b4f512-3c89-4d2e-9a10-55d1c0c9e101&mode=branch
Authorization: Bearer <supabase_jwt>
```

| Parametro Query | Tipo | Obligatorio | Valores | Descripcion |
| --- | --- | --- | --- | --- |
| `shift_id` | `string (uuid)` | Si | UUID valido | Turno base de referencia (`daily_shifts.id`). |
| `mode` | `string` | No | `branch` (default) \| `all` | `branch`: exporta solo la sucursal del turno. `all`: consolida las 6 sucursales para la misma `shift_date` (solo `admin` y `almacen`). |

### Response `200 OK`

- **Tipo de contenido**: binario `.xlsx`.
- **Encabezados HTTP esperados**:

```http
HTTP/1.1 200 OK
Content-Type: application/vnd.openxmlformats-officedocument.spreadsheetml.sheet
Content-Disposition: attachment; filename="queen_pizza_cierre_<YYYY-MM-DD>.xlsx"
Cache-Control: no-store
```

### Estructura minima del archivo `.xlsx`

1. Hoja `Resumen_Sucursal`: indicadores globales del turno (sucursal, fecha, estado, conteo de criticos, merma maxima, veredicto IA y estado humano).
2. Hoja `Cierre_3_Planas`: columnas de `fn_get_shift_balance` (`fin_ayer`, `despacho_hoy`, `inicio_hoy`, `fin_hoy`, `consumo_real`, `consumo_teorico`, `python_flag`) ordenadas por `plana` y `paper_sort_order`.
3. Hoja `Orden_IZI_Soluciones`: listado ordenado por `items.izi_sort_order` con columnas `Orden_IZI`, `Nombre_IZI`, `Stock_Final_Neto`, `Consumo_Real`, `Unidad` (y `Sucursal` en `mode=all`) para captura en IZI Soluciones.
4. Hoja `Auditoria_IA`: dictamen `ai_verdict`, `human_status`, `ai_summary` y tabla detallada con `consumo_real`, `consumo_teorico`, `variacion_qty`, `merma_pct` y `python_flag`.

### Codigos de estado HTTP (respuestas JSON de error)

| Codigo | Causa |
| --- | --- |
| `400 Bad Request` | `shift_id` invalido/ausente o `mode` distinto de `branch` \| `all`. |
| `401 Unauthorized` | Token JWT faltante o invalido. |
| `403 Forbidden` | Rol `sucursal` solicitando `mode=all` o consultando un turno ajeno a su `branch_id`. |
| `404 Not Found` | No existe el turno indicado por `shift_id`. |
| `500 Internal Server Error` | Error al consultar datos o construir el binario `.xlsx`. |
