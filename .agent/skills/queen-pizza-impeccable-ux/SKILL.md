---
name: queen-pizza-impeccable-ux
description: Dirección de arte y auditoría UX/UI operativa ("de-slopify") para Queen Pizza Stock & Auditoría IA en Vite + Vanilla JS + Tailwind CSS v3 Flat Matte.
---

# Principios de Diseño Operativo Nivel SaaS / POS (Impeccable + Linear Dark)

## 1. Arquitectura App-Shell Real (Cero Espacios Muertos)
- En escritorio (`>= 1024px`), el layout usa un App-Shell de altura controlada (`h-screen overflow-hidden flex`): el sidebar izquierdo permanece fijo (`w-60 shrink-0 h-screen flex flex-col justify-between`) y solo el panel principal hace scroll interno. Jamás dejar un sidebar estirado miles de píxeles vacío.
- Todas las tablas extensas viven dentro de contenedores con altura acotada (`max-h-[calc(100vh-260px)] overflow-auto`) y cabecera fija (`sticky top-0 z-10`).
- Aplicar scrollbars oscuros Flat Matte en `src/styles/main.css` (`scrollbar-width: thin; scrollbar-color: #2B2E36 #121316` y reglas `::-webkit-scrollbar`) para eliminar scrollbars blancos nativos de Windows.
- Prohibido apilar dos barras de navegación superiores: fusionar la navegación de roles (`admin`) dentro de un único encabezado limpio y proporcionado.

## 2. Densidad Inteligente y Ritmo de Cocina (Tablet 790x645 y Móvil)
- Prohibido romper grillas por subgrupos que dejen columnas negras vacías: usar UNA grilla fluida continua (`grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3`) mostrando la categoría/grupo como etiqueta sutil dentro de la tarjeta.
- **UI Adaptativa según `base_unit` del insumo:**
  - Si `base_unit` es `'unidad'` o `'porcion'` (Masas, Piña, Quesos en porción, Pollo, Carne, Refrescos): renderizar una tarjeta compacta con **Stepper táctil grande `[ − ] [ input ] [ + ]`** (`step="0.5"` si `allows_fractions`, sino `1`), SIN mostrar caja de balanza por defecto (opcionalmente un botón discreto `"Pesar en balanza"` solo si se requiere).
  - Si `base_unit` es `'g'` o `'ml'` (Mozzarella, Jamón, Salsa, Champiñón, etc.): mostrar stepper de enteros + bloque de pesaje con **chips rápidos de tara (`0g`, `160g`, `280g`, `350g`, `Manual`)** y campo editable **`Tara envase (g)`** que resta automáticamente en vivo.
- Toda tarjeta interactiva incluye micro-feedback táctil (`transition-all duration-150`, `hover:border-outline`, `active:scale-[0.98]` en botones, barra lateral `border-l-4` por estado).

## 3. Relevancia Contextual y Reducción de Ruido Visual
- Mostrar acciones de cabecera solo en las vistas donde aplican (ej. `Exportar Excel` y `Copiar Columna para IZI` solo en *Cierres* y *Modo IZI*, nunca en *Despachos* ni *Catálogo*).
- En tablas de 34 insumos (*Cierres* y *Modo IZI*), ofrecer siempre filtros rápidos (`Todas | Plana 1 | Plana 2 | Plana 3`) y un interruptor **`Solo con movimiento`** (activo por defecto en *Cierres*, opcional en *IZI*) para evitar muros de filas vacías con `—`.
- Incluir micro-visualizaciones funcionales: barra de progreso horizontal real en Cocina y mini barras visuales de desviación en la columna `Merma %` de Gerencia.
- Nunca congelar silenciosamente un turno aprobado para `admin`: incluir un botón directo `"Reabrir turno"` en el banner de estado bloqueado.