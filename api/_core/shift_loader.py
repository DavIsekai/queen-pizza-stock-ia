"""Utilidades HTTP compartidas y carga de datos de turno desde Supabase."""

from __future__ import annotations

import json
import os
import re
import uuid
from typing import Any, Mapping, Optional

from api._core.reconciliation import (
    calculate_net_qty,
    compute_theoretical_consumption,
    reconcile_shift,
)
from api._core.supabase_rest import SupabaseRestClient

MAX_JSON_BODY_BYTES = 65536  # 64 KB
_LOCAL_ORIGIN_RE = re.compile(r"^https?://(localhost|127\.0\.0\.1)(:\d{1,5})?$")


class PayloadTooLargeError(ValueError):
    """Error lanzado cuando el cuerpo HTTP excede MAX_JSON_BODY_BYTES."""


def is_valid_uuid(value: Any) -> bool:
    """Valida si una cadena tiene formato UUID estandar."""
    try:
        uuid.UUID(str(value).strip())
        return True
    except (ValueError, AttributeError, TypeError):
        return False


def resolve_cors_origin(request_origin: Optional[str]) -> Optional[str]:
    """Determina si el origen HTTP esta permitido segun ALLOWED_ORIGINS y entorno."""
    origin = (request_origin or "").strip().rstrip("/")
    if not origin:
        return None

    if _LOCAL_ORIGIN_RE.match(origin):
        return origin

    allowed_raw = (os.getenv("ALLOWED_ORIGINS") or "").strip()
    allowed: set[str] = set()
    if allowed_raw:
        for item in allowed_raw.split(","):
            cleaned = item.strip().rstrip("/")
            if cleaned and cleaned != "*":
                allowed.add(cleaned)

    for vercel_env in ("VERCEL_URL", "VERCEL_PROJECT_PRODUCTION_URL", "VERCEL_BRANCH_URL"):
        host = (os.getenv(vercel_env) or "").strip().rstrip("/")
        if host:
            if not host.startswith(("http://", "https://")):
                host = f"https://{host}"
            allowed.add(host)

    if origin in allowed:
        return origin
    return None


def send_cors_headers(handler: Any) -> None:
    """Agrega encabezados CORS controlados y headers basicos de seguridad."""
    req_headers = getattr(handler, "headers", None)
    request_origin = req_headers.get("Origin") if req_headers is not None else None
    allowed_origin = resolve_cors_origin(request_origin)
    if allowed_origin:
        handler.send_header("Access-Control-Allow-Origin", allowed_origin)
    handler.send_header("Vary", "Origin")
    handler.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
    handler.send_header("Access-Control-Allow-Headers", "Authorization, Content-Type")
    handler.send_header("X-Content-Type-Options", "nosniff")
    handler.send_header("X-Frame-Options", "DENY")
    handler.send_header("Referrer-Policy", "strict-origin-when-cross-origin")


def send_options_response(handler: Any) -> None:
    """Responde preflight CORS OPTIONS con 204 No Content."""
    handler.send_response(204)
    send_cors_headers(handler)
    handler.end_headers()


def send_json_response(handler: Any, status_code: int, payload: Mapping[str, Any]) -> None:
    """Serializa y envia una respuesta JSON con encabezados CORS."""
    body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
    handler.send_response(status_code)
    send_cors_headers(handler)
    handler.send_header("Content-Type", "application/json; charset=utf-8")
    handler.send_header("Cache-Control", "no-store")
    handler.send_header("Content-Length", str(len(body)))
    handler.end_headers()
    try:
        handler.wfile.write(body)
    except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
        return


def send_error_response(
    handler: Any,
    status_code: int,
    code: str,
    message: str,
    details: Optional[Mapping[str, Any]] = None,
) -> None:
    """Envia error siguiendo la estructura estandar de docs/API_CONTRACTS.md."""
    send_json_response(
        handler,
        status_code,
        {
            "error": {
                "code": code,
                "message": message,
                "details": dict(details or {}),
            }
        },
    )


def read_json_body(handler: Any, max_bytes: int = MAX_JSON_BODY_BYTES) -> dict[str, Any]:
    """Lee y parsea el cuerpo JSON de una peticion HTTP POST con limite de 64 KB."""
    raw_len = handler.headers.get("Content-Length") or "0"
    try:
        content_length = int(raw_len)
    except ValueError as exc:
        raise ValueError("Encabezado Content-Length invalido.") from exc

    if content_length < 0:
        raise ValueError("Encabezado Content-Length negativo.")
    if content_length > max_bytes:
        raise PayloadTooLargeError("El tamaño del payload excede el límite permitido de 64 KB.")
    if content_length == 0:
        return {}

    raw = handler.rfile.read(content_length)
    if len(raw) > max_bytes:
        raise PayloadTooLargeError("El tamaño del payload excede el límite permitido de 64 KB.")
    parsed = json.loads(raw.decode("utf-8"))
    if not isinstance(parsed, dict):
        raise ValueError("El cuerpo debe ser un objeto JSON.")
    return parsed


def _detect_negative_tare_items(
    cierre_counts: list[dict[str, Any]],
) -> dict[str, dict[str, Any]]:
    """Analiza weighings_json de cada item en cierre para detectar taras negativas."""
    meta_by_item: dict[str, dict[str, Any]] = {}
    for row in cierre_counts:
        item_id = str(row.get("item_id") or "").strip()
        if not item_id:
            continue
        weighings = row.get("weighings_json") or []
        calc = calculate_net_qty(
            whole_units=row.get("whole_units") or 0,
            unit_weight_g=row.get("unit_weight_snapshot") or 0,
            weighings_list=weighings if isinstance(weighings, list) else [],
        )
        net_saved = float(row.get("net_qty_calculated") or 0)
        has_neg = bool(calc["has_negative_tare_error"] or net_saved < 0)
        meta_by_item[item_id] = {
            "has_negative_tare_error": has_neg,
            "weighings_json": weighings,
        }
    return meta_by_item


def load_shift_bundle(
    client: SupabaseRestClient,
    shift_id: str,
    items_catalog: Optional[dict[str, dict[str, Any]]] = None,
    recipe_ingredients: Optional[list[dict[str, Any]]] = None,
    branches_map: Optional[dict[str, dict[str, Any]]] = None,
) -> Optional[dict[str, Any]]:
    """Carga un turno completo y ejecuta su reconciliacion determinista."""
    if not is_valid_uuid(shift_id):
        raise ValueError("El parametro shift_id debe ser un UUID valido.")

    shifts = client.select(
        "daily_shifts",
        params={"id": f"eq.{shift_id}", "select": "*", "limit": "1"},
    )
    if not shifts:
        return None
    shift = shifts[0]
    branch_id = str(shift.get("branch_id") or "")

    if branches_map is None:
        branches = client.select("branches", params={"id": f"eq.{branch_id}", "select": "id,code,name", "limit": "1"})
        branch = branches[0] if branches else {}
    else:
        branch = branches_map.get(branch_id, {})

    shift_enriched = {
        **shift,
        "shift_id": shift.get("id"),
        "branch_code": branch.get("code") or "",
        "branch_name": branch.get("name") or "",
    }

    if items_catalog is None:
        items_rows = client.select(
            "items",
            params={"active": "eq.true", "select": "id,code,name,plana,base_unit,paper_sort_order,izi_sort_order,izi_name,merma_threshold_pct"},
        )
        items_catalog = {str(item["id"]): item for item in items_rows if item.get("id")}

    if recipe_ingredients is None:
        recipe_ingredients = client.select(
            "recipe_ingredients",
            params={"select": "recipe_id,item_id,theoretical_qty"},
        )

    balance_rows = client.rpc("fn_get_shift_balance", {"p_shift_id": shift_id}) or []
    shift_sales = client.select(
        "shift_sales",
        params={"shift_id": f"eq.{shift_id}", "select": "recipe_id,qty_sold"},
    )
    cierre_counts = client.select(
        "inventory_counts",
        params={
            "shift_id": f"eq.{shift_id}",
            "stage": "eq.cierre",
            "select": "item_id,whole_units,unit_weight_snapshot,gross_weight_grams,tare_snapshot_grams,net_qty_calculated,weighings_json",
        },
    )
    dispatches = client.select(
        "dispatches",
        params={"shift_id": f"eq.{shift_id}", "select": "id,dispatch_type,status,general_note,received_at"},
    )
    replenishment_requests = client.select(
        "replenishment_requests",
        params={"shift_id": f"eq.{shift_id}", "select": "id,item_label,urgency,status"},
    )

    cierre_meta = _detect_negative_tare_items(cierre_counts)
    merged_meta: dict[str, dict[str, Any]] = {}
    for item_id, item_row in items_catalog.items():
        merged_meta[item_id] = {
            **item_row,
            **cierre_meta.get(item_id, {}),
        }

    theoretical_map = compute_theoretical_consumption(shift_sales, recipe_ingredients)
    python_metrics = reconcile_shift(balance_rows, theoretical_map, items_meta=merged_meta)

    return {
        "shift": shift_enriched,
        "balance_rows": balance_rows,
        "cierre_counts": cierre_counts,
        "dispatches": dispatches,
        "replenishment_requests": replenishment_requests,
        "python_metrics": python_metrics,
    }
