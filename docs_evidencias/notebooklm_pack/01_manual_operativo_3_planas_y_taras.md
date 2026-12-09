# Manual Operativo de las 3 Planas, Envases y Taras — Queen Pizza

Documento fuente para consulta y auditoria operativa en **Gemini Notebook (NotebookLM)**. Todos los codigos, pesos y reglas proceden directamente del esquema oficial `supabase/schema.sql`.

---

## 1. Sucursales Operativas y Ciclo de Turno Unico Diario

Queen Pizza opera **6 sucursales** bajo un **Turno Unico Diario** (`daily_shifts`) identificado por `(branch_id, shift_date)` en zona horaria de Bolivia (`America/La_Paz`, UTC-4):

| Codigo | Nombre Oficial |
| --- | --- |
| `PANA` | QUEEN PANA |
| `QUILLA` | QUEEN QUILLA |
| `SKY` | QUEEN SKY |
| `PACHA` | QUEEN PACHA |
| `HUPER` | QUEEN HUPER |
| `LINCOLN` | QUEEN LINCOLN |

Estados validos del turno diario:
1. `abierto`: apertura automatica del turno de la fecha en Bolivia.
2. `despacho_recibido`: cocina confirmo los despachos matutinos en `1. Llegada Manana`.
3. `pre_inventario`: conteo intermedio guardado en `inventory_counts` (`stage = 'pre_inventario'`).
4. `cerrado`: conteo final (`stage = 'cierre'`) y ventas IZI (`shift_sales`) registrados.
5. `en_revision`: turno observado automaticamente por bandera critica o marcado para ajuste/investigacion.
6. `aprobado`: turno validado y firmado por Gerencia mediante Human-in-the-Loop (HITL).

---

## 2. Ecuacion Fundamental de Balance Diario (`fn_get_shift_balance`)

Para cada insumo activo, la funcion PostgreSQL `fn_get_shift_balance(p_shift_id)` calcula:

- `INICIO_HOY = FIN_AYER + DESPACHO_HOY`
- `CONSUMO_REAL = INICIO_HOY - FIN_HOY`

Donde `FIN_AYER` corresponde al `net_qty_calculated` del ultimo cierre anterior de la misma sucursal y `DESPACHO_HOY` suma `COALESCE(received_qty, sent_qty, 0)` de los despachos del dia.

---

## 3. Estructura de las 3 Planas de Inventario

### Plana 1: Toppings (`items.plana = 1`)
- `JAMON` (`g`): Jamon (`JAMON PIZZERO SOFIA`), grupo `Jamón (Sachet + Tupper)`.
- `SALAME` (`g`) y `PEPPERONI` (`g`): grupo `Salame y Pepperoni`.
- `TOCINO` (`g`) y `CALABRESA` (`g`): grupo `Tocino y Calabresa`.
- `SALCHICHA` (`g`) y `CH_PARRILLERO` (`g`): grupo `Salchicha y Ch. parrillero`.
- `CHAMPINON` (`g`): Champinon, grupo `CHAMP. (Lata + Tupper)`.
- `CHOCLO` (`g`) y `PINA` (`unidad`, fraccionable `0.5`): grupo `Choclos y Piña`.
- `CHEDDAR`, `CREMA`, `AZUL` (`porcion`, fraccionable `0.5`): grupo `Cheddar, Crema, Azul`.
- `POLLO`, `CARNE_MOL` (`porcion`, fraccionable `0.5`): grupo `Pollo y Carne molida`.

### Plana 2: Bases (`items.plana = 2`)
- `MASA_G` (`unidad`, fraccionable `0.5`): Masa grande (`MASA GRANDE`).
- `SALSA_TOM` (`g`): Salsa de tomate (`SALSA DE TOMATE`).
- `QUESO_MUZZA` (`g`): Queso Mozzarella (`QUESO MOZZARELLA`).

### Plana 3: Refrescos y Envases Vacios (`items.plana = 3`)
- Botellas 2.5L (`COCA_25L`, `SIMBA_25L`), 2L (`COCA_2L`, `FANTA_2L`, `SPRITE_2L`), 1L (`PEPSI_1L`, `POPULAR_1L`), 500ml (`COCA_500`, `FANTA_500`, `SPRITE_500`, `VITAL_500`), `DELVALLE_1L`, `BIDON_5L` (`ml`), `JAMAICA_1L` (`unidad`) y envases vacios (`VACIAS_1L`, `VACIAS_25L`).

---

## 4. Catalogo Oficial de Envases y Taras (`public.containers`)

| Codigo Envase | Descripcion | Tara (g) | Peso Neto Unidad Cerrada (g) | Plana |
| --- | --- | ---: | ---: | --- |
| `NONE` | Sin envase / Directo | 0 | 1 | Todas |
| `TUPPER_MUZZA_5120` | Tupper Grande Mozzarella (5,120 g) | 350 | 5,120 | 2 |
| `BOLSA_SALSA` | Bolsa de Salsa + Bowl | 280 | 3,000 | 2 |
| `SACHET_JAMON` | Sachet Jamon + Tupper | 180 | 1,000 | 1 |
| `LATA_CHAMP_170` | Lata Champinon (170 g neto) + Tupper | 150 | 170 | 1 |
| `TUPPER_TOPPING` | Tupper Estandar Toppings | 160 | 0 | 1 |
| `BIDON_5L` | Bidon 5L (con tara envase) | 300 | 5,000 | 3 |

### Formula Determinista de Pesaje Multiple (`calculate_net_qty`)
`Neto_Total = (whole_units * net_unit_weight_grams) + Suma(gross_g - tare_g)`

**Regla de Control Interno para Pesos Negativos:** Si un pesaje en `weighings_json` tiene `gross_g > 0` y `gross_g < tare_g`, el sistema **no oculta** el resultado con `0`: conserva el valor negativo exacto, resalta la tarjeta en rojo (`Peso < Tara`) y activa la bandera `PESO_NEGATIVO`.
