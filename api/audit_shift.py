"""Funcion serverless Vercel: POST /api/audit_shift."""

from __future__ import annotations

import sys
import traceback
from http.server import BaseHTTPRequestHandler
from pathlib import Path
from typing import Any

_ROOT_DIR = str(Path(__file__).resolve().parent.parent)
if _ROOT_DIR not in sys.path:
    sys.path.insert(0, _ROOT_DIR)

from api._core.auth_guard import AuthError, assert_branch_access, verify_request_auth
from api._core.gemini_auditor import audit_shift_with_gemini
from api._core.shift_loader import (
    PayloadTooLargeError,
    is_valid_uuid,
    load_shift_bundle,
    read_json_body,
    send_error_response,
    send_json_response,
    send_options_response,
)
from api._core.supabase_rest import SupabaseRestClient, SupabaseRestError
from api._core.webhook_notifier import notify_audit_result


def execute_audit_shift(
    headers: Any,
    body: dict[str, Any],
    client: SupabaseRestClient | None = None,
) -> tuple[int, dict[str, Any]]:
    """Logica principal desacoplada del transporte HTTP para facilitar pruebas."""
    shift_id = str(body.get("shift_id") or "").strip()
    if not shift_id or not is_valid_uuid(shift_id):
        return (
            400,
            {
                "error": {
                    "code": "INVALID_SHIFT_ID",
                    "message": "El campo shift_id es obligatorio y debe ser un UUID válido.",
                    "details": {},
                }
            },
        )

    auth_ctx = verify_request_auth(headers, client=client)

    rest_client = client or SupabaseRestClient()
    bundle = load_shift_bundle(rest_client, shift_id)
    if bundle is None:
        return (
            404,
            {
                "error": {
                    "code": "SHIFT_NOT_FOUND",
                    "message": "No existe el turno especificado.",
                    "details": {"shift_id": shift_id},
                }
            },
        )

    shift = bundle["shift"]
    assert_branch_access(auth_ctx, str(shift.get("branch_id") or ""))

    cierre_counts = bundle["cierre_counts"]
    python_metrics = bundle["python_metrics"]
    has_any_fin_hoy = any(
        item.get("fin_hoy") is not None for item in (python_metrics.get("items_audit") or [])
    )
    if not cierre_counts and not has_any_fin_hoy:
        return (
            409,
            {
                "error": {
                    "code": "MISSING_CIERRE_COUNT",
                    "message": "El turno aún no tiene conteo de cierre registrado para auditar.",
                    "details": {"shift_id": shift_id},
                }
            },
        )

    shift_context = {
        "shift_id": shift_id,
        "branch_id": shift.get("branch_id"),
        "branch_code": shift.get("branch_code"),
        "branch_name": shift.get("branch_name"),
        "shift_date": str(shift.get("shift_date") or ""),
        "status": shift.get("status"),
        "notes": shift.get("notes"),
    }

    audit_result = audit_shift_with_gemini(
        shift_context=shift_context,
        python_metrics=python_metrics,
        dispatches=bundle["dispatches"],
        replenishment_requests=bundle["replenishment_requests"],
    )

    inserted = rest_client.insert(
        "ai_audits",
        {
            "shift_id": shift_id,
            "branch_id": shift.get("branch_id"),
            "model_used": audit_result["model_used"],
            "prompt_version": audit_result["prompt_version"],
            "python_metrics_json": python_metrics,
            "ai_verdict": audit_result["ai_verdict"],
            "anomalies_json": audit_result["prioritized_anomalies"],
            "ai_summary": audit_result["executive_summary"],
        },
        returning=True,
    )
    audit_id = str((inserted[0] if inserted else {}).get("id") or "")

    next_shift_status = (
        "en_revision" if audit_result["ai_verdict"] == "EN_REVISION" else "cerrado"
    )
    rest_client.update(
        "daily_shifts",
        params={"id": f"eq.{shift_id}"},
        payload={"status": next_shift_status},
        returning=False,
    )

    webhook_status = notify_audit_result(
        supabase_client=rest_client,
        audit_id=audit_id,
        shift_info=shift_context,
        python_metrics=python_metrics,
        audit_result=audit_result,
    )

    response_payload = {
        "audit_id": audit_id,
        "ai_verdict": audit_result["ai_verdict"],
        "executive_summary": audit_result["executive_summary"],
        "items_audit": python_metrics["items_audit"],
        "prioritized_anomalies": audit_result["prioritized_anomalies"],
        "human_review_checklist": audit_result["human_review_checklist"],
        "replenishment_alert": audit_result["replenishment_alert"],
        "webhook_status": webhook_status,
    }
    return 200, response_payload


class handler(BaseHTTPRequestHandler):
    """Manejador HTTP para Vercel Python Serverless Functions."""

    def do_OPTIONS(self) -> None:
        send_options_response(self)

    def do_POST(self) -> None:
        try:
            body = read_json_body(self)
        except PayloadTooLargeError:
            send_error_response(
                self,
                413,
                "PAYLOAD_TOO_LARGE",
                "El tamaño de la solicitud excede el límite permitido de 64 KB.",
            )
            return
        except ValueError:
            send_error_response(self, 400, "INVALID_JSON", "Cuerpo JSON inválido.")
            return

        try:
            status_code, payload = execute_audit_shift(self.headers, body)
            send_json_response(self, status_code, payload)
        except AuthError as exc:
            send_error_response(self, exc.status_code, exc.code, exc.message)
        except SupabaseRestError as exc:
            sys.stderr.write(f"[audit_shift] SupabaseRestError ({exc.status_code}): {exc.message}\n")
            safe_status = exc.status_code if exc.status_code in (400, 404, 409, 429) else 502
            send_error_response(
                self,
                safe_status,
                "UPSTREAM_ERROR",
                "No se pudo completar la consulta de datos del turno.",
            )
        except Exception:
            traceback.print_exc(file=sys.stderr)
            send_error_response(
                self,
                500,
                "INTERNAL_ERROR",
                "Error interno del servidor al ejecutar la auditoría.",
            )
