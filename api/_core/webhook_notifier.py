"""Notificador idempotente de auditorias hacia Apps Script/Webhook y Telegram."""

from __future__ import annotations

import os
from typing import Any, Callable, Mapping, Optional

import requests

from api._core.supabase_rest import SupabaseRestClient, SupabaseRestError


def _safe_log_insert(
    supabase_client: Optional[SupabaseRestClient],
    shift_id: str,
    audit_id: str,
    channel: str,
    http_status: Optional[int],
    payload_json: Any,
    response_text: str,
    status: str,
) -> None:
    if supabase_client is None:
        return
    try:
        supabase_client.insert(
            "automation_logs",
            {
                "shift_id": shift_id,
                "audit_id": audit_id,
                "channel": channel,
                "http_status": http_status,
                "payload_json": payload_json,
                "response_text": response_text[:2000],
                "status": status,
            },
            returning=False,
        )
    except SupabaseRestError:
        # El fallo al escribir bitacora no debe abortar la respuesta de auditoria.
        pass


def _get_already_sent_channels(
    supabase_client: Optional[SupabaseRestClient],
    audit_id: str,
) -> set[str]:
    if supabase_client is None or not audit_id:
        return set()
    try:
        rows = supabase_client.select(
            "automation_logs",
            params={
                "audit_id": f"eq.{audit_id}",
                "status": "eq.ok",
                "select": "channel",
            },
        )
        return {str(row.get("channel") or "") for row in rows if row.get("channel")}
    except SupabaseRestError:
        return set()


def _format_telegram_message(
    shift_info: Mapping[str, Any],
    python_metrics: Mapping[str, Any],
    audit_result: Mapping[str, Any],
) -> str:
    branch = shift_info.get("branch_name") or shift_info.get("branch_code") or "Sucursal"
    shift_date = shift_info.get("shift_date") or ""
    verdict = audit_result.get("ai_verdict") or "EN_REVISION"
    summary = audit_result.get("executive_summary") or ""
    anomalies = audit_result.get("prioritized_anomalies") or []
    max_merma = python_metrics.get("max_merma_pct")

    lines = [
        f"QUEEN PIZZA - ALERTA DE AUDITORIA ({verdict})",
        f"Sucursal: {branch} | Fecha: {shift_date}",
        f"Merma maxima: {max_merma if max_merma is not None else 'N/A'}%",
        f"Resumen: {summary}",
    ]
    if anomalies:
        lines.append("Anomalias priorizadas:")
        for entry in anomalies[:5]:
            lines.append(
                f"- [{entry.get('severity', 'media').upper()}] "
                f"{entry.get('title', entry.get('item_code', 'Insumo'))}"
            )
    return "\n".join(lines)


def notify_audit_result(
    supabase_client: Optional[SupabaseRestClient],
    audit_id: str,
    shift_info: Mapping[str, Any],
    python_metrics: Mapping[str, Any],
    audit_result: Mapping[str, Any],
    post_fn: Optional[Callable[..., Any]] = None,
    timeout: int = 10,
) -> dict[str, Any]:
    """Despacha alertas externas cuando ai_verdict == 'EN_REVISION'.

    Implementa idempotencia por audit_id + channel consultando automation_logs.
    """
    verdict = str(audit_result.get("ai_verdict") or "").strip().upper()
    shift_id = str(shift_info.get("shift_id") or shift_info.get("id") or "")

    if verdict == "APROBADO":
        skipped_entry = {
            "status": "skipped",
            "http_status": None,
            "detail": "Veredicto APROBADO: no requiere alerta.",
        }
        return {
            "status": "skipped",
            "reason": "APROBADO",
            "apps_script_gmail": dict(skipped_entry),
            "telegram": dict(skipped_entry),
            "webhook": dict(skipped_entry),
        }

    already_sent = _get_already_sent_channels(supabase_client, audit_id)
    http_post = post_fn or requests.post

    webhook_status: dict[str, Any] = {
        "apps_script_gmail": {
            "status": "skipped",
            "http_status": None,
            "detail": "ALERT_WEBHOOK_URL no configurado.",
        },
        "telegram": {
            "status": "skipped",
            "http_status": None,
            "detail": "TELEGRAM_BOT_TOKEN o TELEGRAM_CHAT_ID no configurado.",
        },
        "webhook": {
            "status": "skipped",
            "http_status": None,
            "detail": "Canal generico no utilizado.",
        },
    }

    # 1. Canal Apps Script / Gmail Webhook
    webhook_url = (os.getenv("ALERT_WEBHOOK_URL") or "").strip()
    webhook_secret = (os.getenv("ALERT_WEBHOOK_SECRET") or "").strip()
    if "apps_script_gmail" in already_sent:
        webhook_status["apps_script_gmail"] = {
            "status": "ok",
            "http_status": 200,
            "detail": "Notificacion ya enviada previamente (idempotente).",
        }
    elif webhook_url:
        public_payload = {
            "audit_id": audit_id,
            "shift_id": shift_id,
            "branch_code": shift_info.get("branch_code"),
            "branch_name": shift_info.get("branch_name"),
            "shift_date": shift_info.get("shift_date"),
            "ai_verdict": verdict,
            "executive_summary": audit_result.get("executive_summary"),
            "prioritized_anomalies": audit_result.get("prioritized_anomalies") or [],
            "python_metrics": {
                "has_critical_anomaly": python_metrics.get("has_critical_anomaly"),
                "max_merma_pct": python_metrics.get("max_merma_pct"),
                "negative_net_items": python_metrics.get("negative_net_items") or [],
                "counts_by_flag": python_metrics.get("counts_by_flag") or {},
            },
        }
        wire_payload = {**public_payload, "secret": webhook_secret}
        try:
            resp = http_post(webhook_url, json=wire_payload, timeout=timeout)
            code = int(getattr(resp, "status_code", 0) or 0)
            text = str(getattr(resp, "text", "") or "")
            ok = 200 <= code < 300
            status_label = "ok" if ok else "error"
            detail = "Notificacion enviada y registrada en automation_logs." if ok else f"HTTP {code} desde webhook."
            webhook_status["apps_script_gmail"] = {
                "status": status_label,
                "http_status": code,
                "detail": detail,
            }
            _safe_log_insert(
                supabase_client,
                shift_id=shift_id,
                audit_id=audit_id,
                channel="apps_script_gmail",
                http_status=code,
                payload_json=public_payload,
                response_text=text,
                status=status_label,
            )
        except Exception as exc:
            webhook_status["apps_script_gmail"] = {
                "status": "error",
                "http_status": None,
                "detail": f"Error de red enviando webhook: {exc}",
            }
            _safe_log_insert(
                supabase_client,
                shift_id=shift_id,
                audit_id=audit_id,
                channel="apps_script_gmail",
                http_status=None,
                payload_json=public_payload,
                response_text=str(exc),
                status="error",
            )

    # 2. Canal Telegram
    bot_token = (os.getenv("TELEGRAM_BOT_TOKEN") or "").strip()
    chat_id = (os.getenv("TELEGRAM_CHAT_ID") or "").strip()
    if "telegram" in already_sent:
        webhook_status["telegram"] = {
            "status": "ok",
            "http_status": 200,
            "detail": "Alerta Telegram ya enviada previamente (idempotente).",
        }
    elif bot_token and chat_id:
        tg_url = f"https://api.telegram.org/bot{bot_token}/sendMessage"
        tg_text = _format_telegram_message(shift_info, python_metrics, audit_result)
        tg_payload = {"chat_id": chat_id, "text": tg_text}
        try:
            resp = http_post(tg_url, json=tg_payload, timeout=timeout)
            code = int(getattr(resp, "status_code", 0) or 0)
            text = str(getattr(resp, "text", "") or "")
            ok = 200 <= code < 300
            status_label = "ok" if ok else "error"
            detail = "Alerta enviada al chat de Gerencia." if ok else f"HTTP {code} desde Telegram API."
            webhook_status["telegram"] = {
                "status": status_label,
                "http_status": code,
                "detail": detail,
            }
            _safe_log_insert(
                supabase_client,
                shift_id=shift_id,
                audit_id=audit_id,
                channel="telegram",
                http_status=code,
                payload_json={"chat_id": chat_id, "text": tg_text},
                response_text=text,
                status=status_label,
            )
        except Exception as exc:
            webhook_status["telegram"] = {
                "status": "error",
                "http_status": None,
                "detail": f"Error de red enviando Telegram: {exc}",
            }
            _safe_log_insert(
                supabase_client,
                shift_id=shift_id,
                audit_id=audit_id,
                channel="telegram",
                http_status=None,
                payload_json={"chat_id": chat_id, "text": tg_text},
                response_text=str(exc),
                status="error",
            )

    return webhook_status
