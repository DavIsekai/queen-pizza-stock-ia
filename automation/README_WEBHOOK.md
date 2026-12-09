# Guia de Despliegue y Pruebas — Webhook Gratuito HITL (Google Apps Script)

Este documento describe como desplegar [`apps_script_alert.gs`](./apps_script_alert.gs) como Web App gratuita en Google Apps Script para conectar las alertas de [`api/_core/webhook_notifier.py`](../api/_core/webhook_notifier.py) bajo el principio **Human-in-the-Loop (HITL)**.

---

## 1. Principios de Control Interno del Webhook

1. **Borrador obligatorio, nunca auto-envio:** Ante un cierre con `ai_verdict = "EN_REVISION"`, el script ejecuta `GmailApp.createDraft(...)` en la cuenta del responsable, dejando el correo listo para revision humana antes de enviarse.
2. **Destinatario fijo en servidor:** El correo destino se lee exclusivamente desde `ADMIN_ALERT_EMAIL` en *Script Properties*; nunca se acepta un destinatario enviado en el JSON entrante.
3. **Autenticacion por secreto compartido:** Toda peticion debe enviar `"secret"` coincidente con `WEBHOOK_SECRET`.
4. **Cero costo operativo:** Google Apps Script + Gmail personal/Workspace no incurre en costos de servidores ni colas externas.

---

## 2. Paso a Paso de Configuracion en Google Apps Script

1. Ingresar a [script.google.com](https://script.google.com) con la cuenta de Gmail de Gerencia.
2. Crear un proyecto nuevo llamado `Queen Pizza HITL Webhook`.
3. Reemplazar el contenido de `Codigo.gs` por el codigo completo de [`automation/apps_script_alert.gs`](./apps_script_alert.gs) y guardar.
4. Ir a **Configuracion del proyecto (icono de engranaje)** -> **Propiedades de secuencia de comandos** y agregar:
   - `WEBHOOK_SECRET`: cadena aleatoria larga (debe coincidir exactamente con `ALERT_WEBHOOK_SECRET` en Vercel/`.env`).
   - `ADMIN_ALERT_EMAIL`: correo fijo donde se crearan los borradores HITL.
   - `TELEGRAM_BOT_TOKEN` *(opcional)*: token del bot de Telegram si se desea copia por mensajeria desde Apps Script.
   - `TELEGRAM_CHAT_ID` *(opcional)*: ID del chat de Gerencia.
5. Hacer clic en **Implementar** -> **Nueva implementacion**:
   - Tipo: **Aplicacion web**.
   - Ejecutar como: **Yo** (`Me`).
   - Quien tiene acceso: **Cualquier usuario** (`Anyone`).
6. Autorizar los permisos solicitados para Gmail (`GmailApp`) y solicitudes externas (`UrlFetchApp`).
7. Copiar la **URL de la aplicacion web** generada (`https://script.google.com/macros/s/<DEPLOYMENT_ID>/exec`) y configurarla en Vercel como `ALERT_WEBHOOK_URL`, junto con `ALERT_WEBHOOK_SECRET`.

---

## 3. Pruebas Verificables (curl y PowerShell)

Reemplazar `<APPS_SCRIPT_EXEC_URL>` y `<TU_WEBHOOK_SECRET>` con los valores configurados en Script Properties.

### Prueba 1: Caso `EN_REVISION` (Debe crear borrador en Gmail y retornar `draft_created`)

**En `curl`:**

```bash
curl -L -X POST "<APPS_SCRIPT_EXEC_URL>" \
  -H "Content-Type: application/json" \
  -d '{
    "secret": "<TU_WEBHOOK_SECRET>",
    "audit_id": "9f2a1d44-6b28-4f63-91b7-2c81c920a301",
    "shift_id": "a7b4f512-3c89-4d2e-9a10-55d1c0c9e101",
    "branch_code": "LINCOLN",
    "branch_name": "QUEEN LINCOLN",
    "shift_date": "2026-12-08",
    "ai_verdict": "EN_REVISION",
    "executive_summary": "Merma de 8.44% en Queso Mozzarella y peso negativo detectado en Champinon por tara mayor al peso bruto.",
    "prioritized_anomalies": [
      {
        "severity": "alta",
        "code": "PESO_NEGATIVO",
        "item_code": "CHAMPINON",
        "item_name": "Champinon",
        "title": "PESO_NEGATIVO en Champinon",
        "detail": "Hecho verificado (Python): fin_hoy = -30.0 g (bruto 120 g < tara 150 g).",
        "recommended_action": "Revisar pesaje de cierre y tara aplicada al envase."
      }
    ],
    "python_metrics": {
      "has_critical_anomaly": true,
      "max_merma_pct": 8.44,
      "negative_net_items": ["CHAMPINON"]
    }
  }'
```

**En PowerShell:**

```powershell
$body = @{
  secret = "<TU_WEBHOOK_SECRET>"
  audit_id = "9f2a1d44-6b28-4f63-91b7-2c81c920a301"
  shift_id = "a7b4f512-3c89-4d2e-9a10-55d1c0c9e101"
  branch_code = "LINCOLN"
  branch_name = "QUEEN LINCOLN"
  shift_date = "2026-12-08"
  ai_verdict = "EN_REVISION"
  executive_summary = "Merma de 8.44% en Queso Mozzarella y peso negativo en Champinon."
  prioritized_anomalies = @(
    @{
      severity = "alta"
      code = "PESO_NEGATIVO"
      item_code = "CHAMPINON"
      item_name = "Champinon"
      title = "PESO_NEGATIVO en Champinon"
      detail = "Bruto 120 g menor a tara 150 g."
      recommended_action = "Revisar tara del envase."
    }
  )
  python_metrics = @{
    has_critical_anomaly = $true
    max_merma_pct = 8.44
  }
} | ConvertTo-Json -Depth 6

Invoke-RestMethod -Uri "<APPS_SCRIPT_EXEC_URL>" -Method Post -ContentType "application/json" -Body $body
```

**Respuesta esperada:**

```json
{
  "ok": true,
  "status": "draft_created",
  "draft_id": "r1234567890",
  "telegram_status": "skipped",
  "timestamp": "2026-12-08T03:20:00.000Z"
}
```

Verificar en la carpeta **Borradores** de Gmail que aparece el mensaje con asunto `[Queen Pizza HITL] Revision de Cierre - LINCOLN (2026-12-08)`.

---

### Prueba 2: Caso `APROBADO` (Debe omitirse y retornar `skipped` sin crear borrador)

**En `curl`:**

```bash
curl -L -X POST "<APPS_SCRIPT_EXEC_URL>" \
  -H "Content-Type: application/json" \
  -d '{
    "secret": "<TU_WEBHOOK_SECRET>",
    "audit_id": "2c81c920-6b28-4f63-91b7-9f2a1d44a302",
    "shift_id": "55d1c0c9-3c89-4d2e-9a10-a7b4f512e102",
    "branch_code": "SKY",
    "branch_name": "QUEEN SKY",
    "shift_date": "2026-12-08",
    "ai_verdict": "APROBADO",
    "executive_summary": "Todos los insumos dentro de umbral."
  }'
```

**En PowerShell:**

```powershell
$bodyOk = @{
  secret = "<TU_WEBHOOK_SECRET>"
  audit_id = "2c81c920-6b28-4f63-91b7-9f2a1d44a302"
  shift_id = "55d1c0c9-3c89-4d2e-9a10-a7b4f512e102"
  branch_code = "SKY"
  branch_name = "QUEEN SKY"
  shift_date = "2026-12-08"
  ai_verdict = "APROBADO"
  executive_summary = "Todos los insumos dentro de umbral."
} | ConvertTo-Json

Invoke-RestMethod -Uri "<APPS_SCRIPT_EXEC_URL>" -Method Post -ContentType "application/json" -Body $bodyOk
```

**Respuesta esperada:**

```json
{
  "ok": true,
  "status": "skipped",
  "reason": "no_revision_needed"
}
```
