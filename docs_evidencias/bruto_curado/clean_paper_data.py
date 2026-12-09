"""Pipeline determinista de limpieza: hojas fisicas brutas -> CSV normalizado.

Ejecucion:
    python docs_evidencias/bruto_curado/clean_paper_data.py
"""

from __future__ import annotations

import csv
import re
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent
RAW_CSV = BASE_DIR / "01_datos_brutos_hojas_papel.csv"
CURATED_CSV = BASE_DIR / "02_datos_curados_normalizados.csv"
REPORT_MD = BASE_DIR / "03_reporte_calidad_datos.md"

BRANCH_MAP = {
    "queen pana": ("PANA", "QUEEN PANA"),
    "pana": ("PANA", "QUEEN PANA"),
    "queen quilla": ("QUILLA", "QUEEN QUILLA"),
    "quilla": ("QUILLA", "QUEEN QUILLA"),
    "queen sky": ("SKY", "QUEEN SKY"),
    "sky": ("SKY", "QUEEN SKY"),
    "queen pacha": ("PACHA", "QUEEN PACHA"),
    "pacha": ("PACHA", "QUEEN PACHA"),
    "queen huper": ("HUPER", "QUEEN HUPER"),
    "huper": ("HUPER", "QUEEN HUPER"),
    "queen lincoln": ("LINCOLN", "QUEEN LINCOLN"),
    "lincoln": ("LINCOLN", "QUEEN LINCOLN"),
}

SINGLE_ITEM_MAP = {
    "masa grande": ("MASA_G", "Masa grande", "unidad"),
    "queso mozzarella": ("QUESO_MUZZA", "Queso Mozzarella", "g"),
    "salsa de tomate": ("SALSA_TOM", "Salsa de tomate", "g"),
    "jamon pizzero sofia": ("JAMON", "Jamon", "g"),
    "jamon": ("JAMON", "Jamon", "g"),
    "champinon": ("CHAMPINON", "Champinon", "g"),
    "coca-cola 2.5l": ("COCA_25L", "Coca-Cola 2.5L", "unidad"),
}

COMPOUND_ITEM_MAP = {
    "salame - pepperoni": [
        ("SALAME", "Salame", "g"),
        ("PEPPERONI", "Pepperoni", "g"),
    ],
    "tocino - calabresa": [
        ("TOCINO", "Tocino", "g"),
        ("CALABRESA", "Calabresa", "g"),
    ],
    "salchicha - chorizo parrillero": [
        ("SALCHICHA", "Salchicha", "g"),
        ("CH_PARRILLERO", "Chorizo parrillero", "g"),
    ],
    "cheddar - crema - azul": [
        ("CHEDDAR", "Queso Cheddar", "porcion"),
        ("CREMA", "Queso Crema", "porcion"),
        ("AZUL", "Queso Azul", "porcion"),
    ],
    "pollo - carne molida": [
        ("POLLO", "Pollo desmenuzado", "porcion"),
        ("CARNE_MOL", "Carne molida", "porcion"),
    ],
    "coca - fanta - sprite 2l": [
        ("COCA_2L", "Coca-Cola 2L", "unidad"),
        ("FANTA_2L", "Fanta 2L", "unidad"),
        ("SPRITE_2L", "Sprite 2L", "unidad"),
    ],
}

PACK_WEIGHT_BY_CODE = {
    "QUESO_MUZZA": 5120.0,
    "JAMON": 1000.0,
    "CHAMPINON": 170.0,
}


def normalize_spaces(text: str) -> str:
    return re.sub(r"\s+", " ", (text or "").strip())


def parse_fraction_or_number(token: str) -> float:
    cleaned = normalize_spaces(token).replace(",", "")
    cleaned = re.sub(r"(?<=\d|\s)(uds?|gr|g|ml)\b", "", cleaned, flags=re.IGNORECASE).strip()

    # Patron "4 1/2"
    mixed = re.fullmatch(r"(-?\d+(?:\.\d+)?)\s+(\d+)\s*/\s*(\d+)", cleaned)
    if mixed:
        whole = float(mixed.group(1))
        num = float(mixed.group(2))
        den = float(mixed.group(3))
        sign = -1.0 if whole < 0 else 1.0
        return round(whole + sign * (num / den), 2)

    # Patron "1/2"
    frac = re.fullmatch(r"(-?\d+)\s*/\s*(\d+)", cleaned)
    if frac:
        return round(float(frac.group(1)) / float(frac.group(2)), 2)

    return round(float(cleaned), 2)


def parse_single_value(item_code: str, raw_val: str) -> tuple[float, str, str]:
    """Convierte un valor fisico bruto a numero neto atomico y regla aplicada."""
    val = normalize_spaces(raw_val)

    # 1. Patron error de tara: "120 bruto / 350 tara"
    tare_match = re.fullmatch(
        r"(\d+(?:\.\d+)?)\s*bruto\s*/\s*(\d+(?:\.\d+)?)\s*tara",
        val,
        flags=re.IGNORECASE,
    )
    if tare_match:
        gross = float(tare_match.group(1))
        tare = float(tare_match.group(2))
        net = round(gross - tare, 2)
        flag = "PESO_NEGATIVO" if net < 0 else "OK"
        return net, "error_tara_conservado", flag

    # 2. Patron latas con parentesis: "850(5)" o "510(3)"
    paren_match = re.fullmatch(r"(\d+(?:\.\d+)?)\s*\(\s*(\d+)\s*\)", val)
    if paren_match:
        declared_total = float(paren_match.group(1))
        units = int(paren_match.group(2))
        unit_w = PACK_WEIGHT_BY_CODE.get(item_code, 170.0)
        computed = round(units * unit_w, 2)
        final_qty = computed if abs(computed - declared_total) < 0.01 else declared_total
        return final_qty, "latas_parentesis", "OK"

    # 3. Patron tupper/sachet + suelto: "3+768", "1+350"
    plus_match = re.fullmatch(r"(\d+(?:\.\d+)?)\s*\+\s*(\d+(?:\.\d+)?)", val)
    if plus_match:
        packs = float(plus_match.group(1))
        loose = float(plus_match.group(2))
        pack_w = PACK_WEIGHT_BY_CODE.get(item_code, 1000.0)
        total = round(packs * pack_w + loose, 2)
        return total, "paquetes_mas_suelto", "OK"

    # 4. Numero o fraccion ("18 1/2", "1,250g", "2400 g")
    qty = parse_fraction_or_number(val)
    rule = "fraccion_normalizada" if "/" in val else "texto_a_numero"
    return qty, rule, "OK"


def clean_dataset() -> dict[str, int]:
    with RAW_CSV.open("r", encoding="utf-8", newline="") as handle:
        raw_rows = list(csv.DictReader(handle))

    metrics = {
        "raw_rows": len(raw_rows),
        "compound_splits": 0,
        "tupper_plus_converted": 0,
        "canned_paren_converted": 0,
        "fractions_converted": 0,
        "negative_tare_preserved": 0,
        "duplicates_removed": 0,
        "curated_rows": 0,
    }

    seen_keys: set[tuple[str, str, str, str, float]] = set()
    curated_rows: list[dict[str, object]] = []

    for row in raw_rows:
        fecha = normalize_spaces(row["fecha"])
        branch_key = normalize_spaces(row["sucursal"]).lower()
        branch_code, branch_name = BRANCH_MAP.get(branch_key, (branch_key.upper(), branch_key.upper()))
        plana = int(normalize_spaces(row["plana"]))
        item_key = normalize_spaces(row["item_bruto"]).lower()
        raw_val = normalize_spaces(row["valor_bruto"])
        obs = normalize_spaces(row.get("observacion_hoja", ""))

        if item_key in COMPOUND_ITEM_MAP:
            targets = COMPOUND_ITEM_MAP[item_key]
            parts = [normalize_spaces(p) for p in raw_val.split("-")]
            if len(parts) != len(targets):
                raise ValueError(f"Desajuste compuesto en {item_key}: {raw_val}")
            metrics["compound_splits"] += 1

            for (code, name, unit), part_val in zip(targets, parts):
                qty, rule, flag = parse_single_value(code, part_val)
                if rule == "fraccion_normalizada":
                    metrics["fractions_converted"] += 1
                dedup_key = (fecha, branch_code, code, raw_val, qty)
                if dedup_key in seen_keys:
                    metrics["duplicates_removed"] += 1
                    continue
                seen_keys.add(dedup_key)
                curated_rows.append(
                    {
                        "fecha": fecha,
                        "branch_code": branch_code,
                        "branch_name": branch_name,
                        "plana": plana,
                        "item_code": code,
                        "item_name": name,
                        "base_unit": unit,
                        "qty_neto": qty,
                        "bandera_calidad": flag,
                        "regla_limpieza": f"desagregado_compuesto+{rule}",
                        "valor_bruto_origen": raw_val,
                        "observacion_limpia": obs,
                    }
                )
        else:
            if item_key not in SINGLE_ITEM_MAP:
                raise ValueError(f"Item no mapeado en catalogo: {item_key}")
            code, name, unit = SINGLE_ITEM_MAP[item_key]
            qty, rule, flag = parse_single_value(code, raw_val)

            if rule == "paquetes_mas_suelto":
                metrics["tupper_plus_converted"] += 1
            elif rule == "latas_parentesis":
                metrics["canned_paren_converted"] += 1
            elif rule == "fraccion_normalizada":
                metrics["fractions_converted"] += 1
            elif rule == "error_tara_conservado":
                metrics["negative_tare_preserved"] += 1

            dedup_key = (fecha, branch_code, code, raw_val, qty)
            if dedup_key in seen_keys:
                metrics["duplicates_removed"] += 1
                continue
            seen_keys.add(dedup_key)

            curated_rows.append(
                {
                    "fecha": fecha,
                    "branch_code": branch_code,
                    "branch_name": branch_name,
                    "plana": plana,
                    "item_code": code,
                    "item_name": name,
                    "base_unit": unit,
                    "qty_neto": qty,
                    "bandera_calidad": flag,
                    "regla_limpieza": rule,
                    "valor_bruto_origen": raw_val,
                    "observacion_limpia": obs,
                }
            )

    metrics["curated_rows"] = len(curated_rows)

    fieldnames = [
        "fecha",
        "branch_code",
        "branch_name",
        "plana",
        "item_code",
        "item_name",
        "base_unit",
        "qty_neto",
        "bandera_calidad",
        "regla_limpieza",
        "valor_bruto_origen",
        "observacion_limpia",
    ]
    with CURATED_CSV.open("w", encoding="utf-8", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=fieldnames)
        writer.writeheader()
        writer.writerows(curated_rows)

    report_lines = [
        "# Reporte de Calidad de Datos: Bruto vs. Curado (Criterio 5)",
        "",
        "Pipeline ejecutado por [`clean_paper_data.py`](./clean_paper_data.py) sobre [`01_datos_brutos_hojas_papel.csv`](./01_datos_brutos_hojas_papel.csv) generando [`02_datos_curados_normalizados.csv`](./02_datos_curados_normalizados.csv).",
        "",
        "## 1. Indicadores Cuantitativos Antes vs. Despues",
        "",
        "| Metrica de Calidad | Valor | Descripcion |",
        "| --- | ---: | --- |",
        f"| Filas brutas de entrada | {metrics['raw_rows']} | Registros capturados de hojas fisicas |",
        f"| Filas curadas atomicas de salida | {metrics['curated_rows']} | Registros normalizados listos para Supabase |",
        f"| Registros compuestos desagregados | {metrics['compound_splits']} | Celdas multivalor con guion separadas 1-a-1 |",
        f"| Conversiones tupper/sachet + suelto | {metrics['tupper_plus_converted']} | Expresiones `N+suelto` a gramos netos |",
        f"| Conversiones latas con parentesis | {metrics['canned_paren_converted']} | Expresiones `total(N)` validadas a 170 g/lata |",
        f"| Fracciones normalizadas a decimal | {metrics['fractions_converted']} | Expresiones `1/2` convertidas a `0.5` |",
        f"| Errores de tara preservados sin ocultar | {metrics['negative_tare_preserved']} | Valores negativos etiquetados `PESO_NEGATIVO` |",
        f"| Filas duplicadas eliminadas | {metrics['duplicates_removed']} | Duplicados exactos detectados y depurados |",
        "",
        "## 2. Reglas de Transformacion Aplicadas",
        "",
        "1. **Atomicidad (1NF):** Registros compuestos como `Salame - Pepperoni` (`1000-500`) o `Cheddar - Crema - Azul` (`4 1/2 - 6 1/2 - 7 1/2`) se separaron en filas individuales vinculadas a `item_code` de `supabase/schema.sql`.",
        "2. **Estandarizacion de envases:** Tuppers de Queso Mozzarella (`5,120 g`), sachets de Jamon (`1,000 g`) y latas de Champinon (`170 g`) se convirtieron a gramos netos.",
        "3. **Integridad de control interno:** El registro `120 bruto / 350 tara` se calculo exactamente como `-230.0 g` y se marco con `PESO_NEGATIVO` en lugar de ocultarlo con cero.",
        "4. **Deduplicacion y normalizacion:** Se homogenizaron nombres de sucursales (`queen sky` -> `SKY`), unidades y espacios redundantes.",
        "",
    ]
    REPORT_MD.write_text("\n".join(report_lines), encoding="utf-8")
    return metrics


if __name__ == "__main__":
    summary = clean_dataset()
    print("LIMPIEZA BRUTO -> CURADO COMPLETADA")
    for key, value in summary.items():
        print(f"  {key}: {value}")
