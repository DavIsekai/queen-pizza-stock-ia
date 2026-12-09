/**
 * Queen Pizza Stock & Auditoria IA - Webhook Gratuito HITL (Google Apps Script)
 *
 * Recibe notificaciones desde api/_core/webhook_notifier.py cuando un turno
 * obtiene ai_verdict === 'EN_REVISION'.
 *
 * Regla Human-in-the-Loop (HITL):
 * - Crea un BORRADOR en Gmail (GmailApp.createDraft), NUNCA auto-envia correos.
 * - El destinatario se lee estrictamente de Script Properties (ADMIN_ALERT_EMAIL).
 * - Cero emojis y cero credenciales hardcodeadas.
 */

function jsonResponse_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function doGet() {
  return jsonResponse_({
    ok: true,
    service: 'queen-pizza-hitl-webhook',
    timestamp: new Date().toISOString(),
  });
}

function buildFallbackChecklist_(anomalies) {
  var list = [];
  var items = Array.isArray(anomalies) ? anomalies : [];

  for (var i = 0; i < items.length && list.length < 3; i++) {
    var a = items[i] || {};
    var code = a.item_code || 'INSUMO';
    var name = a.item_name || code;
    list.push({
      id: 'chk-0' + (list.length + 1),
      item_code: code,
      question: 'Verificar pesajes de cierre, tara aplicada y ventas IZI para ' + name + '.',
      priority: a.severity || 'alta',
    });
  }

  var defaults = [
    {
      item_code: 'GENERAL_DESPACHO',
      question: 'Confirmar que todos los despachos matutinos fueron conciliados sin diferencias pendientes.',
      priority: 'media',
    },
    {
      item_code: 'GENERAL_VENTAS_IZI',
      question: 'Validar que las unidades vendidas en shift_sales coincidan con el cierre de caja IZI.',
      priority: 'media',
    },
    {
      item_code: 'GENERAL_REPOSICION',
      question: 'Revisar solicitudes de reposicion urgentes antes del despacho del dia siguiente.',
      priority: 'baja',
    },
  ];

  for (var j = 0; j < defaults.length && list.length < 3; j++) {
    list.push({
      id: 'chk-0' + (list.length + 1),
      item_code: defaults[j].item_code,
      question: defaults[j].question,
      priority: defaults[j].priority,
    });
  }

  return list;
}

function buildDraftBody_(payload) {
  var branch = payload.branch_name || payload.branch_code || 'Sucursal';
  var shiftDate = payload.shift_date || 'Sin fecha';
  var metrics = payload.python_metrics || {};
  var anomalies = Array.isArray(payload.prioritized_anomalies) ? payload.prioritized_anomalies : [];
  var checklist = Array.isArray(payload.human_review_checklist) && payload.human_review_checklist.length > 0
    ? payload.human_review_checklist
    : buildFallbackChecklist_(anomalies);

  var lines = [
    'QUEEN PIZZA - REPORTE DE AUDITORIA IA (HUMAN-IN-THE-LOOP)',
    '============================================================',
    'Sucursal: ' + branch + ' (' + (payload.branch_code || 'N/A') + ')',
    'Fecha Operativa (Bolivia): ' + shiftDate,
    'Veredicto IA: ' + (payload.ai_verdict || 'EN_REVISION'),
    'ID Turno: ' + (payload.shift_id || 'N/A'),
    'ID Auditoria: ' + (payload.audit_id || 'N/A'),
    'Merma maxima detectada (Python): ' + (metrics.max_merma_pct !== null && metrics.max_merma_pct !== undefined ? metrics.max_merma_pct + '%' : 'N/A'),
    '',
    '1. RESUMEN EJECUTIVO (GEMINI)',
    '------------------------------------------------------------',
    payload.executive_summary || 'Sin resumen ejecutivo disponible.',
    '',
    '2. ANOMALIAS PRIORIZADAS (HECHOS PYTHON)',
    '------------------------------------------------------------',
  ];

  if (anomalies.length === 0) {
    lines.push('- Sin anomalias detalladas en el payload.');
  } else {
    for (var i = 0; i < anomalies.length; i++) {
      var item = anomalies[i] || {};
      var sev = String(item.severity || 'media').toUpperCase();
      lines.push((i + 1) + '. [' + sev + '] ' + (item.title || item.item_name || item.code || 'Anomalia'));
      if (item.detail) {
        lines.push('   Detalle: ' + item.detail);
      }
      if (item.recommended_action) {
        lines.push('   Accion sugerida: ' + item.recommended_action);
      }
    }
  }

  lines.push('');
  lines.push('3. CHECKLIST DE VERIFICACION HUMANA (3 PUNTOS)');
  lines.push('------------------------------------------------------------');
  for (var k = 0; k < checklist.length && k < 3; k++) {
    var chk = checklist[k] || {};
    lines.push((k + 1) + '. [' + (chk.item_code || 'GENERAL') + '] ' + (chk.question || ''));
  }

  lines.push('');
  lines.push('Nota de control interno: Este mensaje fue generado como borrador para revision y aprobacion de Gerencia.');
  return lines.join('\n');
}

function sendTelegramSummary_(props, payload) {
  var token = String(props.getProperty('TELEGRAM_BOT_TOKEN') || '').trim();
  var chatId = String(props.getProperty('TELEGRAM_CHAT_ID') || '').trim();
  if (!token || !chatId) {
    return 'skipped';
  }

  var branch = payload.branch_name || payload.branch_code || 'Sucursal';
  var metrics = payload.python_metrics || {};
  var anomalies = Array.isArray(payload.prioritized_anomalies) ? payload.prioritized_anomalies : [];

  var lines = [
    'QUEEN PIZZA - ALERTA HITL (' + (payload.ai_verdict || 'EN_REVISION') + ')',
    'Sucursal: ' + branch + ' | Fecha: ' + (payload.shift_date || 'N/A'),
    'Merma max: ' + (metrics.max_merma_pct !== null && metrics.max_merma_pct !== undefined ? metrics.max_merma_pct + '%' : 'N/A'),
    'Resumen: ' + (payload.executive_summary || ''),
  ];

  for (var i = 0; i < anomalies.length && i < 3; i++) {
    var a = anomalies[i] || {};
    lines.push('- [' + String(a.severity || 'media').toUpperCase() + '] ' + (a.title || a.item_code || 'Insumo'));
  }

  try {
    var url = 'https://api.telegram.org/bot' + token + '/sendMessage';
    var resp = UrlFetchApp.fetch(url, {
      method: 'post',
      contentType: 'application/json',
      payload: JSON.stringify({
        chat_id: chatId,
        text: lines.join('\n'),
      }),
      muteHttpExceptions: true,
    });
    var code = resp.getResponseCode();
    return code >= 200 && code < 300 ? 'ok' : 'error_http_' + code;
  } catch (err) {
    return 'error';
  }
}

function doPost(e) {
  try {
    if (!e || !e.postData || !e.postData.contents) {
      return jsonResponse_({ ok: false, error: 'empty_body' });
    }

    var payload;
    try {
      payload = JSON.parse(e.postData.contents);
    } catch (parseErr) {
      return jsonResponse_({ ok: false, error: 'invalid_json' });
    }

    var props = PropertiesService.getScriptProperties();
    var expectedSecret = String(props.getProperty('WEBHOOK_SECRET') || '').trim();
    var incomingSecret = String((payload && payload.secret) || '').trim();

    if (!expectedSecret || incomingSecret !== expectedSecret) {
      return jsonResponse_({ ok: false, error: 'unauthorized' });
    }

    var verdict = String((payload && payload.ai_verdict) || '').trim().toUpperCase();
    if (verdict !== 'EN_REVISION') {
      return jsonResponse_({
        ok: true,
        status: 'skipped',
        reason: 'no_revision_needed',
      });
    }

    var adminEmail = String(props.getProperty('ADMIN_ALERT_EMAIL') || '').trim();
    if (!adminEmail) {
      return jsonResponse_({ ok: false, error: 'missing_admin_alert_email' });
    }

    var branchLabel = payload.branch_code || payload.branch_name || 'SUCURSAL';
    var shiftDate = payload.shift_date || '';
    var subject = '[Queen Pizza HITL] Revision de Cierre - ' + branchLabel + ' (' + shiftDate + ')';
    var body = buildDraftBody_(payload);

    // Regla HITL estricta: crear borrador para aprobacion humana, nunca auto-enviar.
    var draft = GmailApp.createDraft(adminEmail, subject, body);
    var telegramStatus = sendTelegramSummary_(props, payload);

    return jsonResponse_({
      ok: true,
      status: 'draft_created',
      draft_id: draft.getId(),
      telegram_status: telegramStatus,
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    return jsonResponse_({
      ok: false,
      error: 'internal_error',
      detail: String(err && err.message ? err.message : err),
    });
  }
}
