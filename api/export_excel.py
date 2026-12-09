"""Funcion serverless Vercel: GET /api/export_excel?shift_id=<uuid>&mode=branch|all."""

from __future__ import annotations

import sys
import traceback
from http.server import BaseHTTPRequestHandler
from pathlib import Path
from typing import Any
from urllib.parse import parse_qs, urlparse

_ROOT_DIR = str(Path(__file__).resolve().parent.parent)
if _ROOT_DIR not in sys.path:
    sys.path.insert(0, _ROOT_DIR)

from api._core.auth_guard import AuthError, assert_branch_access, verify_request_auth
from api._core.excel_builder import build_shift_workbook_bytes
from api._core.shift_loader import (
    is_valid_uuid,
    load_shift_bundle,
    send_cors_headers,
    send_error_response,
    send_options_response,
)
from api._core.supabase_rest import SupabaseRestClient, SupabaseRestError


def _load_latest_audit(client: SupabaseRestClient, shift_id: str) -> dict[str, Any]:
    rows = client.select(
        "ai_audits",
        params={
            "shift_id": f"eq.{shift_id}",
            "order": "created_at.desc",
            "limit": "1",
        },
    )
    return rows[0] if rows else {}


def execute_export_excel(
    headers: Any,
    query_string: str,
    client: SupabaseRestClient | None = None,
) -> tuple[int, bytes | dict[str, Any], str]:
    """Construye el archivo .xlsx o retorna payload de error JSON."""
    params = parse_qs(query_string or "", keep_blank_values=False)
    shift_id = str((params.get("shift_id") or [""])[0]).strip()
    mode = str((params.get("mode") or ["branch"])[0]).strip().lower()

    if not shift_id or not is_valid_uuid(shift_id):
        return (
            400,
            {
                "error": {
                    "code": "INVALID_SHIFT_ID",
                    "message": "El parametro shift_id es obligatorio y debe ser un UUID valido.",
                    "details": {},
                }
            },
            "",
        )

    if mode not in ("branch", "all"):
        return (
            400,
            {
                "error": {
                    "code": "INVALID_MODE",
                    "message": "El parametro mode debe ser 'branch' o 'all'.",
                    "details": {"mode": mode},
                }
            },
            "",
        )

    allowed_roles = ("admin", "almacen") if mode == "all" else None
    auth_ctx = verify_request_auth(headers, allowed_roles=allowed_roles, client=client)

    rest_client = client or SupabaseRestClient()
    items_rows = rest_client.select(
        "items",
        params={
            "active": "eq.true",
            "select": "id,code,name,plana,base_unit,paper_sort_order,izi_sort_order,izi_name,merma_threshold_pct",
        },
    )
    items_catalog = {str(item["id"]): item for item in items_rows if item.get("id")}
    recipe_ingredients = rest_client.select(
        "recipe_ingredients",
        params={"select": "recipe_id,item_id,theoretical_qty"},
    )
    branches_rows = rest_client.select("branches", params={"select": "id,code,name"})
    branches_map = {str(b["id"]): b for b in branches_rows if b.get("id")}

    base_bundle = load_shift_bundle(
        rest_client,
        shift_id,
        items_catalog=items_catalog,
        recipe_ingredients=recipe_ingredients,
        branches_map=branches_map,
    )
    if base_bundle is None:
        return (
            404,
            {
                "error": {
                    "code": "SHIFT_NOT_FOUND",
                    "message": "No existe el turno especificado.",
                    "details": {"shift_id": shift_id},
                }
            },
            "",
        )

    base_shift = base_bundle["shift"]
    if mode == "branch":
        assert_branch_access(auth_ctx, str(base_shift.get("branch_id") or ""))
        base_bundle["audit"] = _load_latest_audit(rest_client, shift_id)
        bundles = [base_bundle]
    else:
        shift_date = str(base_shift.get("shift_date") or "")
        same_date_shifts = rest_client.select(
            "daily_shifts",
            params={"shift_date": f"eq.{shift_date}", "select": "id"},
        )
        bundles = []
        for s_row in same_date_shifts:
            sid = str(s_row.get("id") or "")
            if not sid:
                continue
            b_data = load_shift_bundle(
                rest_client,
                sid,
                items_catalog=items_catalog,
                recipe_ingredients=recipe_ingredients,
                branches_map=branches_map,
            )
            if b_data:
                b_data["audit"] = _load_latest_audit(rest_client, sid)
                bundles.append(b_data)
        if not bundles:
            base_bundle["audit"] = _load_latest_audit(rest_client, shift_id)
            bundles = [base_bundle]
        bundles.sort(key=lambda item: str((item.get("shift") or {}).get("branch_code") or ""))

    xlsx_bytes = build_shift_workbook_bytes(bundles, mode=mode)
    fecha = str(base_shift.get("shift_date") or "sin_fecha")
    filename = f"queen_pizza_cierre_{fecha}.xlsx"
    return 200, xlsx_bytes, filename


class handler(BaseHTTPRequestHandler):
    """Manejador HTTP para Vercel Python Serverless Functions."""

    def do_OPTIONS(self) -> None:
        send_options_response(self)

    def do_GET(self) -> None:
        parsed = urlparse(self.path)
        try:
            status_code, result, filename = execute_export_excel(self.headers, parsed.query)
            if status_code != 200:
                err = result.get("error", {}) if isinstance(result, dict) else {}
                send_error_response(
                    self,
                    status_code,
                    err.get("code", "EXPORT_ERROR"),
                    err.get("message", "No se pudo generar el archivo Excel."),
                    err.get("details"),
                )
                return

            binary_data = result if isinstance(result, bytes) else b""
            if not binary_data.startswith(b"PK\x03\x04"):
                send_error_response(
                    self,
                    500,
                    "INVALID_XLSX_BINARY",
                    "El binario generado no corresponde a un libro .xlsx OOXML valido.",
                )
                return

            self.send_response(200)
            send_cors_headers(self)
            self.send_header(
                "Content-Type",
                "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            )
            self.send_header(
                "Content-Disposition",
                f'attachment; filename="{filename}"',
            )
            self.send_header("Cache-Control", "no-store")
            self.send_header("X-Content-Type-Options", "nosniff")
            self.send_header("Content-Length", str(len(binary_data)))
            self.end_headers()
            try:
                self.wfile.write(binary_data)
            except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
                return
        except AuthError as exc:
            send_error_response(self, exc.status_code, exc.code, exc.message)
        except SupabaseRestError as exc:
            sys.stderr.write(f"[export_excel] SupabaseRestError ({exc.status_code}): {exc.message}\n")
            safe_status = exc.status_code if exc.status_code in (400, 404, 429) else 502
            send_error_response(
                self,
                safe_status,
                "UPSTREAM_ERROR",
                "No se pudo obtener la información del turno para exportar.",
            )
        except Exception:
            traceback.print_exc(file=sys.stderr)
            send_error_response(
                self,
                500,
                "INTERNAL_ERROR",
                "Error interno del servidor al generar el archivo Excel.",
            )
