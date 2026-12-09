# Reporte de Calidad de Datos: Bruto vs. Curado (Criterio 5)

Pipeline ejecutado por [`clean_paper_data.py`](./clean_paper_data.py) sobre [`01_datos_brutos_hojas_papel.csv`](./01_datos_brutos_hojas_papel.csv) generando [`02_datos_curados_normalizados.csv`](./02_datos_curados_normalizados.csv).

## 1. Indicadores Cuantitativos Antes vs. Despues

| Metrica de Calidad | Valor | Descripcion |
| --- | ---: | --- |
| Filas brutas de entrada | 20 | Registros capturados de hojas fisicas |
| Filas curadas atomicas de salida | 27 | Registros normalizados listos para Supabase |
| Registros compuestos desagregados | 7 | Celdas multivalor con guion separadas 1-a-1 |
| Conversiones tupper/sachet + suelto | 3 | Expresiones `N+suelto` a gramos netos |
| Conversiones latas con parentesis | 3 | Expresiones `total(N)` validadas a 170 g/lata |
| Fracciones normalizadas a decimal | 6 | Expresiones `1/2` convertidas a `0.5` |
| Errores de tara preservados sin ocultar | 1 | Valores negativos etiquetados `PESO_NEGATIVO` |
| Filas duplicadas eliminadas | 2 | Duplicados exactos detectados y depurados |

## 2. Reglas de Transformacion Aplicadas

1. **Atomicidad (1NF):** Registros compuestos como `Salame - Pepperoni` (`1000-500`) o `Cheddar - Crema - Azul` (`4 1/2 - 6 1/2 - 7 1/2`) se separaron en filas individuales vinculadas a `item_code` de `supabase/schema.sql`.
2. **Estandarizacion de envases:** Tuppers de Queso Mozzarella (`5,120 g`), sachets de Jamon (`1,000 g`) y latas de Champinon (`170 g`) se convirtieron a gramos netos.
3. **Integridad de control interno:** El registro `120 bruto / 350 tara` se calculo exactamente como `-230.0 g` y se marco con `PESO_NEGATIVO` en lugar de ocultarlo con cero.
4. **Deduplicacion y normalizacion:** Se homogenizaron nombres de sucursales (`queen sky` -> `SKY`), unidades y espacios redundantes.
