"""Generador de reportes Excel (.xlsx) en memoria con openpyxl (estilo Flat Matte)."""

from __future__ import annotations

import io
from decimal import Decimal
from typing import Any, Mapping, Sequence

from openpyxl import Workbook
from openpyxl.cell.cell import ILLEGAL_CHARACTERS_RE
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter

_FILL_TITLE = PatternFill(start_color="121316", end_color="121316", fill_type="solid")
_FILL_HEADER = PatternFill(start_color="1B1D22", end_color="1B1D22", fill_type="solid")
_FILL_SUBHEADER = PatternFill(start_color="23262E", end_color="23262E", fill_type="solid")
_FILL_ROW_ALT = PatternFill(start_color="F3F4F6", end_color="F3F4F6", fill_type="solid")
_FILL_ALERT = PatternFill(start_color="FEE2E2", end_color="FEE2E2", fill_type="solid")
_FILL_OK = PatternFill(start_color="DCFCE7", end_color="DCFCE7", fill_type="solid")

_FONT_TITLE = Font(name="Calibri", size=13, bold=True, color="D4A017")
_FONT_SUBTITLE = Font(name="Calibri", size=10, bold=False, color="F3F4F6")
_FONT_HEADER = Font(name="Calibri", size=10, bold=True, color="F3F4F6")
_FONT_GOLD_HEADER = Font(name="Calibri", size=10, bold=True, color="D4A017")
_FONT_BODY = Font(name="Calibri", size=10, bold=False, color="121316")
_FONT_BODY_BOLD = Font(name="Calibri", size=10, bold=True, color="121316")
_FONT_ALERT = Font(name="Calibri", size=10, bold=True, color="B91C1C")
_FONT_OK = Font(name="Calibri", size=10, bold=True, color="15803D")

_THIN_SIDE = Side(style="thin", color="525663")
_CELL_BORDER = Border(left=_THIN_SIDE, right=_THIN_SIDE, top=_THIN_SIDE, bottom=_THIN_SIDE)

_ALIGN_LEFT = Alignment(horizontal="left", vertical="center", wrap_text=True)
_ALIGN_CENTER = Alignment(horizontal="center", vertical="center", wrap_text=True)
_ALIGN_RIGHT = Alignment(horizontal="right", vertical="center")

_NUM_FMT = "#,##0.00"
_INT_FMT = "#,##0"
_PCT_FMT = '0.00"%"'


def _to_optional_float(value: Any) -> float | None:
    """Convierte Decimal, int, float o string numerico a float; retorna None si esta vacio o invalido."""
    if value is None or value == "" or isinstance(value, bool):
        return None
    if isinstance(value, (int, float)):
        return float(value)
    if isinstance(value, Decimal):
        return float(value)
    try:
        return float(str(value).strip().replace(",", "."))
    except (ValueError, TypeError):
        return None


def _to_int(value: Any, default: int = 0) -> int:
    """Convierte valores numericos (incluidos Decimal o '1.0') a entero de forma segura."""
    parsed = _to_optional_float(value)
    if parsed is None:
        return default
    return int(round(parsed))


def _sanitize_cell_value(value: Any) -> Any:
    """Normaliza tipos (Decimal -> float) y elimina caracteres de control XML invalidos."""
    if value is None or isinstance(value, (bool, int, float)):
        return value
    if isinstance(value, Decimal):
        return float(value)
    if isinstance(value, str):
        return ILLEGAL_CHARACTERS_RE.sub("", value)
    return ILLEGAL_CHARACTERS_RE.sub("", str(value))


def _style_banner(ws: Any, title: str, subtitle: str, col_count: int) -> int:
    """Dibuja un encabezado sobrio Flat Matte en las filas 1 y 2."""
    last_col = get_column_letter(max(col_count, 1))
    ws.merge_cells(f"A1:{last_col}1")
    ws.merge_cells(f"A2:{last_col}2")

    c1 = ws["A1"]
    c1.value = _sanitize_cell_value(title)
    c1.fill = _FILL_TITLE
    c1.font = _FONT_TITLE
    c1.alignment = Alignment(horizontal="left", vertical="center", indent=1)
    ws.row_dimensions[1].height = 24

    c2 = ws["A2"]
    c2.value = _sanitize_cell_value(subtitle)
    c2.fill = _FILL_SUBHEADER
    c2.font = _FONT_SUBTITLE
    c2.alignment = Alignment(horizontal="left", vertical="center", indent=1)
    ws.row_dimensions[2].height = 18

    return 4


def _write_table_headers(ws: Any, row_idx: int, headers: Sequence[str]) -> None:
    ws.row_dimensions[row_idx].height = 22
    for col_idx, header in enumerate(headers, start=1):
        cell = ws.cell(row=row_idx, column=col_idx, value=_sanitize_cell_value(header))
        cell.fill = _FILL_HEADER
        cell.font = _FONT_GOLD_HEADER if col_idx == 1 else _FONT_HEADER
        cell.alignment = _ALIGN_CENTER
        cell.border = _CELL_BORDER


def _auto_fit_columns(ws: Any, min_width: int = 12, max_width: int = 44) -> None:
    for col in ws.columns:
        col_letter = get_column_letter(col[0].column)
        max_len = 0
        for cell in col:
            if cell.row in (1, 2):
                continue
            val = str(cell.value or "")
            longest_line = max((len(line) for line in val.splitlines()), default=0)
            if longest_line > max_len:
                max_len = longest_line
        ws.column_dimensions[col_letter].width = max(min_width, min(max_len + 4, max_width))


def _style_data_cell(
    cell: Any,
    align: Alignment = _ALIGN_LEFT,
    number_format: str | None = None,
    alt: bool = False,
    flag: str | None = None,
) -> None:
    cell.border = _CELL_BORDER
    cell.alignment = align
    if number_format:
        cell.number_format = number_format

    if flag in ("PESO_NEGATIVO", "CONSUMO_NEGATIVO", "MERMA_ALTA"):
        cell.fill = _FILL_ALERT
        cell.font = _FONT_ALERT
    elif flag == "OK":
        cell.fill = _FILL_OK
        cell.font = _FONT_OK
    else:
        if alt:
            cell.fill = _FILL_ROW_ALT
        cell.font = _FONT_BODY


def build_shift_workbook_bytes(
    shifts_bundle: Sequence[Mapping[str, Any]],
    mode: str = "branch",
) -> bytes:
    """Construye un libro .xlsx en memoria con exactamente 4 hojas operativas.

    Hojas generadas:
      1. Resumen_Sucursal
      2. Cierre_3_Planas
      3. Orden_IZI_Soluciones
      4. Auditoria_IA
    """
    bundles = list(shifts_bundle or [])
    wb = Workbook()

    # ------------------------------------------------------------------
    # Hoja 1: Resumen_Sucursal
    # ------------------------------------------------------------------
    ws_resumen = wb.active
    ws_resumen.title = "Resumen_Sucursal"
    ws_resumen.views.sheetView[0].showGridLines = True

    mode_label = "Consolidado 6 Sucursales" if mode == "all" else "Reporte por Sucursal"
    row_idx = _style_banner(
        ws_resumen,
        "QUEEN PIZZA - RESUMEN DE CIERRE Y CONTROL",
        f"Modo: {mode_label} | Fuente: Supabase + Motor Determinista Python",
        col_count=9,
    )
    resumen_headers = [
        "Código_Sucursal",
        "Sucursal",
        "Fecha_Turno",
        "Estado_Turno",
        "Total_Insumos",
        "Críticos",
        "Max_Merma_Pct",
        "Veredicto_IA",
        "Estado_Humano",
    ]
    _write_table_headers(ws_resumen, row_idx, resumen_headers)
    row_idx += 1

    for idx, bundle in enumerate(bundles):
        shift = bundle.get("shift") or {}
        metrics = bundle.get("python_metrics") or {}
        audit = bundle.get("audit") or {}
        counts = metrics.get("counts_by_flag") or {}
        critical_count = (
            _to_int(counts.get("PESO_NEGATIVO"), 0)
            + _to_int(counts.get("CONSUMO_NEGATIVO"), 0)
            + _to_int(counts.get("MERMA_ALTA"), 0)
        )
        max_merma = _to_optional_float(metrics.get("max_merma_pct"))
        verdict = audit.get("ai_verdict") or ("EN_REVISION" if metrics.get("has_critical_anomaly") else "PENDIENTE")
        human_status = audit.get("human_status") or "PENDIENTE"

        values = [
            shift.get("branch_code") or "",
            shift.get("branch_name") or "",
            str(shift.get("shift_date") or ""),
            shift.get("status") or "",
            _to_int(metrics.get("total_items"), len(metrics.get("items_audit") or [])),
            critical_count,
            (max_merma / 100.0) if max_merma is not None else None,
            verdict,
            human_status,
        ]
        alt = idx % 2 == 1
        for col_idx, val in enumerate(values, start=1):
            cell = ws_resumen.cell(row=row_idx, column=col_idx, value=_sanitize_cell_value(val))
            if col_idx in (5, 6):
                _style_data_cell(cell, _ALIGN_RIGHT, _INT_FMT, alt=alt)
            elif col_idx == 7:
                _style_data_cell(cell, _ALIGN_RIGHT, "0.00%", alt=alt)
            elif col_idx == 8:
                flag_hint = "MERMA_ALTA" if verdict == "EN_REVISION" else ("OK" if verdict == "APROBADO" else None)
                _style_data_cell(cell, _ALIGN_CENTER, alt=alt, flag=flag_hint)
            else:
                _style_data_cell(cell, _ALIGN_LEFT if col_idx in (1, 2) else _ALIGN_CENTER, alt=alt)
        row_idx += 1

    _auto_fit_columns(ws_resumen)

    # ------------------------------------------------------------------
    # Hoja 2: Cierre_3_Planas
    # ------------------------------------------------------------------
    ws_planas = wb.create_sheet(title="Cierre_3_Planas")
    row_idx = _style_banner(
        ws_planas,
        "QUEEN PIZZA - BALANCE DE 3 PLANAS",
        "INICIO_HOY = FIN_AYER + DESPACHO_HOY | CONSUMO_REAL = INICIO_HOY - FIN_HOY",
        col_count=12,
    )
    planas_headers = [
        "Sucursal",
        "Plana",
        "Código",
        "Insumo",
        "Unidad",
        "Fin_Ayer",
        "Despacho_Hoy",
        "Inicio_Hoy",
        "Fin_Hoy",
        "Consumo_Real",
        "Consumo_Teórico",
        "Bandera_Python",
    ]
    _write_table_headers(ws_planas, row_idx, planas_headers)
    row_idx += 1

    plana_row_counter = 0
    for bundle in bundles:
        shift = bundle.get("shift") or {}
        branch_code = shift.get("branch_code") or shift.get("branch_name") or ""
        items = sorted(
            (bundle.get("python_metrics") or {}).get("items_audit") or [],
            key=lambda x: (_to_int(x.get("plana"), 0), _to_int(x.get("paper_sort_order"), 0), str(x.get("item_code") or "")),
        )
        for item in items:
            alt = plana_row_counter % 2 == 1
            plana_row_counter += 1
            flag = item.get("python_flag") or "OK"
            row_values = [
                branch_code,
                _to_int(item.get("plana"), 0),
                item.get("item_code") or "",
                item.get("item_name") or "",
                item.get("base_unit") or "",
                _to_optional_float(item.get("fin_ayer")),
                _to_optional_float(item.get("despacho_hoy")),
                _to_optional_float(item.get("inicio_hoy")),
                _to_optional_float(item.get("fin_hoy")),
                _to_optional_float(item.get("consumo_real")),
                _to_optional_float(item.get("consumo_teorico")),
                flag,
            ]
            for col_idx, val in enumerate(row_values, start=1):
                cell = ws_planas.cell(row=row_idx, column=col_idx, value=_sanitize_cell_value(val))
                if col_idx == 2:
                    _style_data_cell(cell, _ALIGN_CENTER, _INT_FMT, alt=alt)
                elif 6 <= col_idx <= 11:
                    _style_data_cell(cell, _ALIGN_RIGHT, _NUM_FMT, alt=alt)
                elif col_idx == 12:
                    _style_data_cell(cell, _ALIGN_CENTER, alt=alt, flag=flag)
                else:
                    _style_data_cell(cell, _ALIGN_LEFT, alt=alt)
            row_idx += 1

    _auto_fit_columns(ws_planas)

    # ------------------------------------------------------------------
    # Hoja 3: Orden_IZI_Soluciones
    # ------------------------------------------------------------------
    ws_izi = wb.create_sheet(title="Orden_IZI_Soluciones")
    izi_headers = ["Orden_IZI", "Nombre_IZI", "Stock_Final_Neto", "Consumo_Real", "Unidad"]
    if mode == "all":
        izi_headers.append("Sucursal")

    row_idx = _style_banner(
        ws_izi,
        "QUEEN PIZZA - MODO IZI SOLUCIONES",
        "Listado ordenado estrictamente por izi_sort_order para captura rápida",
        col_count=len(izi_headers),
    )
    _write_table_headers(ws_izi, row_idx, izi_headers)
    row_idx += 1

    izi_entries: list[tuple[int, str, dict[str, Any]]] = []
    for bundle in bundles:
        shift = bundle.get("shift") or {}
        branch_code = str(shift.get("branch_code") or shift.get("branch_name") or "")
        for item in (bundle.get("python_metrics") or {}).get("items_audit") or []:
            sort_order = _to_int(item.get("izi_sort_order"), 9999)
            izi_entries.append((sort_order, branch_code, item))

    izi_entries.sort(key=lambda pair: (pair[0], pair[1], str(pair[2].get("item_code") or "")))

    for idx, (sort_order, branch_code, item) in enumerate(izi_entries):
        alt = idx % 2 == 1
        values: list[Any] = [
            sort_order,
            item.get("izi_name") or item.get("item_name") or item.get("item_code") or "",
            _to_optional_float(item.get("fin_hoy")),
            _to_optional_float(item.get("consumo_real")),
            item.get("base_unit") or "",
        ]
        if mode == "all":
            values.append(branch_code)

        for col_idx, val in enumerate(values, start=1):
            cell = ws_izi.cell(row=row_idx, column=col_idx, value=_sanitize_cell_value(val))
            if col_idx == 1:
                _style_data_cell(cell, _ALIGN_CENTER, _INT_FMT, alt=alt)
            elif col_idx in (3, 4):
                _style_data_cell(cell, _ALIGN_RIGHT, _NUM_FMT, alt=alt)
            elif col_idx == 5:
                _style_data_cell(cell, _ALIGN_CENTER, alt=alt)
            else:
                _style_data_cell(cell, _ALIGN_LEFT, alt=alt)
        row_idx += 1

    _auto_fit_columns(ws_izi)

    # ------------------------------------------------------------------
    # Hoja 4: Auditoria_IA
    # ------------------------------------------------------------------
    ws_audit = wb.create_sheet(title="Auditoria_IA")
    row_idx = _style_banner(
        ws_audit,
        "QUEEN PIZZA - AUDITORÍA DETERMINISTA Y DICTAMEN IA",
        "Métricas exactas calculadas en Python, banderas de control y veredicto auditado",
        col_count=10,
    )

    # Bloque superior de dictamen por sucursal
    dictamen_headers = ["Sucursal", "Fecha", "Veredicto_IA", "Modelo", "Estado_Humano", "Resumen_Ejecutivo"]
    _write_table_headers(ws_audit, row_idx, dictamen_headers)
    row_idx += 1

    for idx, bundle in enumerate(bundles):
        shift = bundle.get("shift") or {}
        audit = bundle.get("audit") or {}
        metrics = bundle.get("python_metrics") or {}
        verdict = audit.get("ai_verdict") or ("EN_REVISION" if metrics.get("has_critical_anomaly") else "SIN_AUDITORIA")
        vals = [
            shift.get("branch_code") or "",
            str(shift.get("shift_date") or ""),
            verdict,
            audit.get("model_used") or "N/A",
            audit.get("human_status") or "PENDIENTE",
            audit.get("ai_summary") or audit.get("executive_summary") or "Auditoría aún no ejecutada.",
        ]
        alt = idx % 2 == 1
        for col_idx, val in enumerate(vals, start=1):
            cell = ws_audit.cell(row=row_idx, column=col_idx, value=_sanitize_cell_value(val))
            if col_idx == 3:
                flag_hint = "MERMA_ALTA" if verdict == "EN_REVISION" else ("OK" if verdict == "APROBADO" else None)
                _style_data_cell(cell, _ALIGN_CENTER, alt=alt, flag=flag_hint)
            elif col_idx in (1, 2, 4, 5):
                _style_data_cell(cell, _ALIGN_CENTER, alt=alt)
            else:
                _style_data_cell(cell, _ALIGN_LEFT, alt=alt)
        ws_audit.row_dimensions[row_idx].height = 30
        row_idx += 1

    row_idx += 1

    # Tabla de detalle metrico Python
    detail_headers = [
        "Sucursal",
        "Código",
        "Insumo",
        "Plana",
        "Consumo_Real",
        "Consumo_Teórico",
        "Variación_Qty",
        "Merma_Pct",
        "Umbral_Pct",
        "Bandera_Python",
    ]
    _write_table_headers(ws_audit, row_idx, detail_headers)
    row_idx += 1

    audit_row_counter = 0
    for bundle in bundles:
        shift = bundle.get("shift") or {}
        branch_code = shift.get("branch_code") or ""
        for item in (bundle.get("python_metrics") or {}).get("items_audit") or []:
            alt = audit_row_counter % 2 == 1
            audit_row_counter += 1
            flag = item.get("python_flag") or "OK"
            merma_pct = _to_optional_float(item.get("merma_pct"))
            threshold = _to_optional_float(item.get("merma_threshold_pct"))
            vals = [
                branch_code,
                item.get("item_code") or "",
                item.get("item_name") or "",
                _to_int(item.get("plana"), 0),
                _to_optional_float(item.get("consumo_real")),
                _to_optional_float(item.get("consumo_teorico")),
                _to_optional_float(item.get("variacion_qty")),
                merma_pct,
                threshold,
                flag,
            ]
            for col_idx, val in enumerate(vals, start=1):
                cell = ws_audit.cell(row=row_idx, column=col_idx, value=_sanitize_cell_value(val))
                if col_idx == 4:
                    _style_data_cell(cell, _ALIGN_CENTER, _INT_FMT, alt=alt)
                elif col_idx in (5, 6, 7):
                    _style_data_cell(cell, _ALIGN_RIGHT, _NUM_FMT, alt=alt)
                elif col_idx in (8, 9):
                    _style_data_cell(cell, _ALIGN_RIGHT, _PCT_FMT, alt=alt)
                elif col_idx == 10:
                    _style_data_cell(cell, _ALIGN_CENTER, alt=alt, flag=flag)
                else:
                    _style_data_cell(cell, _ALIGN_LEFT, alt=alt)
            row_idx += 1

    _auto_fit_columns(ws_audit)

    buffer = io.BytesIO()
    wb.save(buffer)
    buffer.seek(0)
    xlsx_bytes = buffer.getvalue()
    if not xlsx_bytes.startswith(b"PK\x03\x04"):
        raise ValueError("El archivo generado no posee una firma OOXML valida (PK\\x03\\x04).")
    return xlsx_bytes
