"""Motor determinista de conciliacion de inventarios para Queen Pizza.

Regla de arquitectura: este modulo ejecuta el 100% de las matematicas y banderas
de control interno sin llamadas de red ni dependencia de modelos de IA.
"""

from __future__ import annotations

from typing import Any, Iterable, Mapping, Optional

CRITICAL_FLAGS = frozenset({"PESO_NEGATIVO", "CONSUMO_NEGATIVO", "MERMA_ALTA"})
ALL_FLAGS = ("PESO_NEGATIVO", "CONSUMO_NEGATIVO", "SIN_RECETA", "MERMA_ALTA", "OK")


def _to_float(value: Any, default: float = 0.0) -> float:
    """Convierte un valor numerico o texto a float de forma segura."""
    if value is None or value == "":
        return default
    return float(value)


def calculate_net_qty(
    whole_units: float,
    unit_weight_g: float,
    weighings_list: Optional[Iterable[Mapping[str, Any]]] = None,
) -> dict[str, Any]:
    """Calcula la cantidad neta total sumando envases cerrados y pesajes parciales.

    Reglas:
    - whole_net = whole_units * unit_weight_g
    - Para cada pesaje en weighings_list: net = gross_g - tare_g
    - Si algun pesaje tiene gross_g > 0 y gross_g < tare_g, marca
      has_negative_tare_error = True y conserva el valor negativo exacto.
    """
    whole_net = _to_float(whole_units, 0.0) * _to_float(unit_weight_g, 0.0)
    weighings_net = 0.0
    has_negative_tare_error = False
    breakdown: list[dict[str, float | bool]] = []

    for entry in weighings_list or []:
        if not isinstance(entry, Mapping):
            continue
        gross_g = _to_float(
            entry.get("gross_g", entry.get("gross_weight_grams", entry.get("gross", 0.0))),
            0.0,
        )
        tare_g = _to_float(
            entry.get(
                "tare_g",
                entry.get("tare_grams", entry.get("tare_snapshot_grams", entry.get("tare", 0.0))),
            ),
            0.0,
        )
        net_g = gross_g - tare_g
        negative_error = gross_g > 0 and gross_g < tare_g
        if negative_error:
            has_negative_tare_error = True

        weighings_net += net_g
        breakdown.append(
            {
                "gross_g": round(gross_g, 2),
                "tare_g": round(tare_g, 2),
                "net_g": round(net_g, 2),
                "negative_tare_error": negative_error,
            }
        )

    total_net = whole_net + weighings_net
    return {
        "net_qty": round(total_net, 2),
        "whole_net": round(whole_net, 2),
        "weighings_net": round(weighings_net, 2),
        "has_negative_tare_error": has_negative_tare_error,
        "weighings_breakdown": breakdown,
    }


def compute_theoretical_consumption(
    shift_sales: Iterable[Mapping[str, Any]],
    recipe_ingredients: Iterable[Mapping[str, Any]],
) -> dict[str, float]:
    """Calcula el consumo teorico por item_id cruzando ventas IZI y recetas.

    Soporta cantidades fraccionarias en ventas e ingredientes (ej. medias masas 0.5,
    porciones 4.5, pizzas familiares 240 g y medianas 120 g).
    """
    sales_by_recipe: dict[str, float] = {}
    for sale in shift_sales or []:
        if not isinstance(sale, Mapping):
            continue
        recipe_id = str(sale.get("recipe_id") or "").strip()
        if not recipe_id:
            continue
        qty_sold = _to_float(sale.get("qty_sold", 0.0), 0.0)
        sales_by_recipe[recipe_id] = sales_by_recipe.get(recipe_id, 0.0) + qty_sold

    theoretical_by_item: dict[str, float] = {}
    for ing in recipe_ingredients or []:
        if not isinstance(ing, Mapping):
            continue
        recipe_id = str(ing.get("recipe_id") or "").strip()
        item_id = str(ing.get("item_id") or "").strip()
        if not recipe_id or not item_id:
            continue

        sold = sales_by_recipe.get(recipe_id, 0.0)
        if sold <= 0:
            continue

        theoretical_qty = _to_float(ing.get("theoretical_qty", 0.0), 0.0)
        theoretical_by_item[item_id] = (
            theoretical_by_item.get(item_id, 0.0) + sold * theoretical_qty
        )

    return {
        item_id: round(qty, 2)
        for item_id, qty in theoretical_by_item.items()
    }


def _resolve_item_meta(
    row: Mapping[str, Any],
    items_meta: Optional[Mapping[str, Mapping[str, Any]]],
) -> Mapping[str, Any]:
    if not items_meta:
        return {}
    item_id = str(row.get("item_id") or "").strip()
    item_code = str(row.get("item_code") or "").strip()
    if item_id and item_id in items_meta:
        return items_meta[item_id]
    if item_code and item_code in items_meta:
        return items_meta[item_code]
    return {}


def reconcile_shift(
    balance_rows: Iterable[Mapping[str, Any]],
    theoretical_map: Optional[Mapping[str, float]],
    items_meta: Optional[Mapping[str, Mapping[str, Any]]] = None,
) -> dict[str, Any]:
    """Ejecuta la conciliacion determinista completa de un turno diario."""
    theoretical_lookup = theoretical_map or {}
    items_audit: list[dict[str, Any]] = []
    counts_by_flag: dict[str, int] = {flag: 0 for flag in ALL_FLAGS}
    negative_net_items: list[str] = []
    merma_values: list[float] = []
    has_critical_anomaly = False

    for row in balance_rows or []:
        if not isinstance(row, Mapping):
            continue

        item_id = str(row.get("item_id") or "").strip()
        item_code = str(row.get("item_code") or "").strip()
        item_name = str(row.get("item_name") or "").strip()
        plana = int(row.get("plana") or 0)
        base_unit = str(row.get("base_unit") or "").strip()

        meta = _resolve_item_meta(row, items_meta)

        fin_ayer = round(_to_float(row.get("fin_ayer"), 0.0), 2)
        despacho_hoy = round(_to_float(row.get("despacho_hoy"), 0.0), 2)
        inicio_hoy = round(
            _to_float(row.get("inicio_hoy"), fin_ayer + despacho_hoy)
            if row.get("inicio_hoy") is not None
            else (fin_ayer + despacho_hoy),
            2,
        )

        raw_fin_hoy = row.get("fin_hoy")
        fin_hoy = round(_to_float(raw_fin_hoy, 0.0), 2) if raw_fin_hoy is not None else None

        consumo_real = round(inicio_hoy - fin_hoy, 2) if fin_hoy is not None else None

        raw_theoretical = theoretical_lookup.get(
            item_id,
            theoretical_lookup.get(item_code, 0.0),
        )
        consumo_teorico = round(_to_float(raw_theoretical, 0.0), 2)

        variacion_qty = (
            round(consumo_real - consumo_teorico, 2)
            if consumo_real is not None
            else None
        )

        # Proteccion estricta contra division entre cero
        if variacion_qty is not None and consumo_teorico > 0:
            merma_pct: Optional[float] = round((variacion_qty / consumo_teorico) * 100.0, 2)
        else:
            merma_pct = None

        merma_threshold_pct = round(
            _to_float(
                row.get("merma_threshold_pct", meta.get("merma_threshold_pct", 8.0)),
                8.0,
            ),
            2,
        )

        has_negative_tare_error = bool(
            row.get("has_negative_tare_error") or meta.get("has_negative_tare_error")
        )
        has_negative_fin = fin_hoy is not None and fin_hoy < 0

        # Orden de prioridad estricto de python_flag
        if has_negative_fin or has_negative_tare_error:
            python_flag = "PESO_NEGATIVO"
        elif consumo_real is not None and consumo_real < 0:
            python_flag = "CONSUMO_NEGATIVO"
        elif consumo_real is not None and consumo_teorico == 0 and consumo_real > 0:
            python_flag = "SIN_RECETA"
        elif merma_pct is not None and merma_pct > merma_threshold_pct:
            python_flag = "MERMA_ALTA"
        else:
            python_flag = "OK"

        counts_by_flag[python_flag] = counts_by_flag.get(python_flag, 0) + 1
        if python_flag in CRITICAL_FLAGS:
            has_critical_anomaly = True

        if has_negative_fin or has_negative_tare_error:
            negative_net_items.append(item_code or item_id)

        if merma_pct is not None:
            merma_values.append(merma_pct)

        flags_list = [] if python_flag == "OK" else [python_flag]

        audit_entry: dict[str, Any] = {
            "item_id": item_id,
            "item_code": item_code,
            "item_name": item_name,
            "plana": plana,
            "base_unit": base_unit,
            "fin_ayer": fin_ayer,
            "despacho_hoy": despacho_hoy,
            "inicio_hoy": inicio_hoy,
            "fin_hoy": fin_hoy,
            "consumo_real": consumo_real,
            "consumo_teorico": consumo_teorico,
            "variacion_qty": variacion_qty,
            "variacion": variacion_qty,
            "merma_pct": merma_pct,
            "variacion_pct": merma_pct,
            "merma_threshold_pct": merma_threshold_pct,
            "has_negative_tare_error": has_negative_tare_error,
            "python_flag": python_flag,
            "flags": flags_list,
        }

        if "paper_sort_order" in meta or "paper_sort_order" in row:
            audit_entry["paper_sort_order"] = int(
                row.get("paper_sort_order", meta.get("paper_sort_order", 0)) or 0
            )
        if "izi_sort_order" in meta or "izi_sort_order" in row:
            audit_entry["izi_sort_order"] = int(
                row.get("izi_sort_order", meta.get("izi_sort_order", 0)) or 0
            )
        if "izi_name" in meta or "izi_name" in row:
            audit_entry["izi_name"] = row.get("izi_name") or meta.get("izi_name") or item_name

        items_audit.append(audit_entry)

    max_merma_pct = max(merma_values) if merma_values else None

    return {
        "has_critical_anomaly": has_critical_anomaly,
        "max_merma_pct": max_merma_pct,
        "negative_net_items": negative_net_items,
        "counts_by_flag": counts_by_flag,
        "total_items": len(items_audit),
        "items_audit": items_audit,
    }
