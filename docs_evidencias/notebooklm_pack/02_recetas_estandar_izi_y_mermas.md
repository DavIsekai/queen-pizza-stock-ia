# Recetas Estandar, Integracion IZI Soluciones y Control de Mermas — Queen Pizza

Documento fuente para consulta en **Gemini Notebook (NotebookLM)**. Detalla las recetas parametrizadas, el calculo de consumo teorico y la clasificacion determinista de banderas en Python.

---

## 1. Parametrizacion Base de Recetas (`recipes` y `recipe_ingredients`)

| Codigo Receta | Nombre IZI (`izi_product_name`) | Tamano | `dough_units` | Ingredientes Teoricos por Unidad Vendida |
| --- | --- | --- | ---: | --- |
| `PIZZA_FAM_MUZZA` | `PIZZA FAMILIAR MOZZARELLA` | `familiar` | 1.00 | `MASA_G`: 1.00 unidad; `QUESO_MUZZA`: 240.00 g |
| `PIZZA_MED_MUZZA` | `PIZZA MEDIANA MOZZARELLA` | `mediana` | 0.50 | `MASA_G`: 0.50 unidad; `QUESO_MUZZA`: 120.00 g |
| `PIZZA_FAM_JAMON` | `PIZZA FAMILIAR JAMON` | `familiar` | 1.00 | `MASA_G`: 1.00 unidad; `QUESO_MUZZA`: 240.00 g; `JAMON`: 200.00 g |

El consumo teorico diario por insumo se calcula de forma 100% determinista en Python (`compute_theoretical_consumption`):

`CONSUMO_TEORICO(item_id) = Suma(qty_sold(recipe_id) * theoretical_qty(recipe_id, item_id))`

Este calculo soporta medias masas (`0.50` unidades) y porciones fraccionarias (`0.5` en quesos y proteinas).

---

## 2. Calculo de Variacion, Merma y Proteccion Division entre Cero

Para cada insumo evaluado en `reconcile_shift`:

1. `variacion_qty = consumo_real - consumo_teorico`
2. Si `consumo_teorico > 0`: `merma_pct = round((variacion_qty / consumo_teorico) * 100, 2)`
3. Si `consumo_teorico == 0`: `merma_pct = None` (proteccion estricta contra division entre cero).
4. Umbral estandar por defecto: `merma_threshold_pct = 8.00%` (parametrizable por insumo en `public.items`).

---

## 3. Jerarquia Estricta de Banderas Deterministas (`python_flag`)

El motor Python asigna exactamente una bandera por insumo siguiendo este orden de prioridad:

1. **`PESO_NEGATIVO` (Critica):** `fin_hoy < 0` o `has_negative_tare_error == True`. Indica que el peso bruto ingresado fue menor a la tara del envase seleccionado.
2. **`CONSUMO_NEGATIVO` (Critica):** `consumo_real < 0` (`FIN_HOY > INICIO_HOY`). Indica posible despacho matutino sin registrar o error en el conteo de cierre anterior.
3. **`SIN_RECETA` (Informativa):** `consumo_teorico == 0` y `consumo_real > 0`. Insumo consumido sin receta IZI vinculada en el turno.
4. **`MERMA_ALTA` (Critica):** `merma_pct > merma_threshold_pct` (por ejemplo, `8.45% > 8.00%`).
5. **`OK`:** Consumo dentro de tolerancia sin anomalias.

---

## 4. Riel de Control entre Python y Gemini

- Python calcula el 100% de los numeros y fija `has_critical_anomaly = True` cuando existe al menos un insumo con `PESO_NEGATIVO`, `CONSUMO_NEGATIVO` o `MERMA_ALTA`.
- Gemini (`gemini-2.5-flash`, `temperature = 0.1`) **no puede recalcular cifras**.
- Si `has_critical_anomaly == True`, el riel en codigo (`enforce_audit_rails`) fuerza `ai_verdict = "EN_REVISION"` sin excepcion.
- Para captura en IZI Soluciones, el Modulo Almacen Central y la hoja Excel `Orden_IZI_Soluciones` ordenan estrictamente los insumos por `items.izi_sort_order` usando `items.izi_name`.
