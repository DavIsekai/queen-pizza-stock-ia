-- ============================================================================
-- QUEEN PIZZA STOCK & AUDITORÍA IA — ESQUEMA SUPABASE (POSTGRESQL + RLS)
-- Versión: 1.0 | 6 Sucursales | 3 Planas | Turno Único Diario
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ----------------------------------------------------------------------------
-- 1. CATÁLOGOS MAESTROS (Sucursales, Perfiles, Envases, Insumos, Recetas)
-- ----------------------------------------------------------------------------

CREATE TABLE public.branches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('admin', 'almacen', 'sucursal')),
  branch_id UUID REFERENCES public.branches(id),
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  -- Regla: un usuario de rol 'sucursal' SIEMPRE debe tener sucursal asignada
  CONSTRAINT chk_sucursal_requires_branch CHECK (
    (role = 'sucursal' AND branch_id IS NOT NULL) OR (role IN ('admin', 'almacen'))
  )
);

CREATE TABLE public.containers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  tare_grams NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (tare_grams >= 0),
  net_unit_weight_grams NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (net_unit_weight_grams >= 0),
  applies_to_plana INT CHECK (applies_to_plana IN (1, 2, 3)),
  active BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE public.items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  plana INT NOT NULL CHECK (plana IN (1, 2, 3)), -- 1: Toppings, 2: Bases, 3: Refrescos
  category TEXT NOT NULL CHECK (category IN ('topping', 'base', 'bebida', 'envase_vacio')),
  ui_group TEXT, -- Agrupación visual igual a la hoja de papel (ej. "Cheddar, Crema, Azul")
  base_unit TEXT NOT NULL CHECK (base_unit IN ('g', 'ml', 'unidad', 'porcion', 'pieza')),
  allows_fractions BOOLEAN NOT NULL DEFAULT FALSE,
  default_container_id UUID REFERENCES public.containers(id),
  paper_sort_order INT NOT NULL DEFAULT 0,
  izi_sort_order INT NOT NULL DEFAULT 0,
  izi_name TEXT, -- Nombre exacto en IZI Soluciones para Copiar y Pegar
  merma_threshold_pct NUMERIC(5,2) NOT NULL DEFAULT 8.00,
  active BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE public.recipes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  size TEXT NOT NULL CHECK (size IN ('familiar', 'mediana', 'personal', 'bebida', 'otro')),
  dough_units NUMERIC(4,2) NOT NULL DEFAULT 1.00, -- Familiar = 1.0, Mediana/Personal = 0.5
  izi_product_name TEXT NOT NULL,
  active BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE public.recipe_ingredients (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  recipe_id UUID NOT NULL REFERENCES public.recipes(id) ON DELETE CASCADE,
  item_id UUID NOT NULL REFERENCES public.items(id) ON DELETE RESTRICT,
  theoretical_qty NUMERIC(10,2) NOT NULL CHECK (theoretical_qty > 0),
  unit TEXT NOT NULL,
  UNIQUE (recipe_id, item_id)
);

-- ----------------------------------------------------------------------------
-- 2. OPERACIÓN DIARIA (Turnos, Despachos, Conteos, Reposición, Ventas IZI)
-- ----------------------------------------------------------------------------

CREATE TABLE public.daily_shifts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  branch_id UUID NOT NULL REFERENCES public.branches(id),
  shift_date DATE NOT NULL,
  status TEXT NOT NULL DEFAULT 'abierto' CHECK (
    status IN ('abierto', 'despacho_recibido', 'pre_inventario', 'cerrado', 'en_revision', 'aprobado')
  ),
  opened_by UUID REFERENCES public.profiles(id),
  closed_by UUID REFERENCES public.profiles(id),
  closed_at TIMESTAMPTZ,
  version INT NOT NULL DEFAULT 1, -- Optimistic locking contra concurrencia
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (branch_id, shift_date) -- 1 turno único diario por sucursal
);

CREATE TABLE public.dispatches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shift_id UUID NOT NULL REFERENCES public.daily_shifts(id) ON DELETE CASCADE,
  branch_id UUID NOT NULL REFERENCES public.branches(id),
  dispatch_type TEXT NOT NULL DEFAULT 'almacen_manana' CHECK (
    dispatch_type IN ('almacen_manana', 'compra_proveedor')
  ),
  status TEXT NOT NULL DEFAULT 'enviado' CHECK (
    status IN ('enviado', 'recibido_ok', 'con_observacion')
  ),
  sent_by UUID REFERENCES public.profiles(id),
  sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  received_by UUID REFERENCES public.profiles(id),
  received_at TIMESTAMPTZ,
  general_note TEXT
);

CREATE TABLE public.dispatch_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  dispatch_id UUID NOT NULL REFERENCES public.dispatches(id) ON DELETE CASCADE,
  branch_id UUID NOT NULL REFERENCES public.branches(id),
  item_id UUID NOT NULL REFERENCES public.items(id),
  sent_qty NUMERIC(12,2) NOT NULL CHECK (sent_qty >= 0),
  received_qty NUMERIC(12,2) CHECK (received_qty >= 0),
  is_checked BOOLEAN NOT NULL DEFAULT FALSE,
  diff_note TEXT,
  UNIQUE (dispatch_id, item_id)
);

CREATE TABLE public.inventory_counts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shift_id UUID NOT NULL REFERENCES public.daily_shifts(id) ON DELETE CASCADE,
  branch_id UUID NOT NULL REFERENCES public.branches(id),
  item_id UUID NOT NULL REFERENCES public.items(id),
  stage TEXT NOT NULL CHECK (stage IN ('pre_inventario', 'cierre')),
  whole_units NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (whole_units >= 0),
  unit_weight_snapshot NUMERIC(10,2) NOT NULL DEFAULT 0,
  gross_weight_grams NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (gross_weight_grams >= 0),
  container_id UUID REFERENCES public.containers(id),
  tare_snapshot_grams NUMERIC(10,2) NOT NULL DEFAULT 0,
  net_qty_calculated NUMERIC(12,2) NOT NULL, -- Permite guardar negativo si hay error de tara para que IA lo marque
  weighings_json JSONB NOT NULL DEFAULT '[]'::jsonb, -- Soporta múltiples pesajes/tuppers por ítem
  notes TEXT,
  updated_by UUID REFERENCES public.profiles(id),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (shift_id, item_id, stage)
);

CREATE TABLE public.replenishment_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shift_id UUID NOT NULL REFERENCES public.daily_shifts(id) ON DELETE CASCADE,
  branch_id UUID NOT NULL REFERENCES public.branches(id),
  item_label TEXT NOT NULL, -- Ej: Gas, Leña, Tomate, Cajas Grandes, Picante en sobre
  urgency TEXT NOT NULL DEFAULT 'normal' CHECK (urgency IN ('normal', 'alta')),
  status TEXT NOT NULL DEFAULT 'pendiente' CHECK (status IN ('pendiente', 'despachado', 'cancelado')),
  requested_by UUID REFERENCES public.profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE public.shift_sales (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shift_id UUID NOT NULL REFERENCES public.daily_shifts(id) ON DELETE CASCADE,
  branch_id UUID NOT NULL REFERENCES public.branches(id),
  recipe_id UUID NOT NULL REFERENCES public.recipes(id),
  qty_sold NUMERIC(10,2) NOT NULL CHECK (qty_sold >= 0),
  source TEXT NOT NULL DEFAULT 'izi_report',
  UNIQUE (shift_id, recipe_id)
);

-- ----------------------------------------------------------------------------
-- 3. AUDITORÍA IA (GEMINI + PYTHON) Y TRAZABILIDAD DE AUTOMATIZACIÓN
-- ----------------------------------------------------------------------------

CREATE TABLE public.ai_audits (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shift_id UUID NOT NULL REFERENCES public.daily_shifts(id) ON DELETE CASCADE,
  branch_id UUID NOT NULL REFERENCES public.branches(id),
  model_used TEXT NOT NULL,
  prompt_version TEXT NOT NULL,
  python_metrics_json JSONB NOT NULL, -- Cálculos deterministas de Python
  ai_verdict TEXT NOT NULL CHECK (ai_verdict IN ('APROBADO', 'EN_REVISION')),
  anomalies_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  ai_summary TEXT NOT NULL,
  -- Control Humano (Human-in-the-Loop)
  human_status TEXT NOT NULL DEFAULT 'PENDIENTE' CHECK (
    human_status IN ('PENDIENTE', 'APROBADO', 'AJUSTADO', 'INVESTIGAR')
  ),
  reviewed_by UUID REFERENCES public.profiles(id),
  human_comment TEXT,
  reviewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE public.automation_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shift_id UUID REFERENCES public.daily_shifts(id) ON DELETE SET NULL,
  audit_id UUID REFERENCES public.ai_audits(id) ON DELETE SET NULL,
  channel TEXT NOT NULL CHECK (channel IN ('apps_script_gmail', 'telegram', 'webhook')),
  http_status INT,
  payload_json JSONB,
  response_text TEXT,
  status TEXT NOT NULL CHECK (status IN ('ok', 'error', 'skipped')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Índices de rendimiento
CREATE INDEX idx_shifts_branch_date ON public.daily_shifts(branch_id, shift_date DESC);
CREATE INDEX idx_counts_shift_stage ON public.inventory_counts(shift_id, stage);
CREATE INDEX idx_dispatches_shift ON public.dispatches(shift_id);
CREATE INDEX idx_audits_branch_status ON public.ai_audits(branch_id, ai_verdict, human_status);

-- ----------------------------------------------------------------------------
-- 4. FUNCIÓN SQL: CÁLCULO AUTOMÁTICO DE INICIO_HOY = FIN_AYER + DESPACHO_HOY
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.fn_get_shift_balance(p_shift_id UUID)
RETURNS TABLE (
  item_id UUID,
  item_code TEXT,
  item_name TEXT,
  plana INT,
  base_unit TEXT,
  fin_ayer NUMERIC,
  despacho_hoy NUMERIC,
  inicio_hoy NUMERIC,
  fin_hoy NUMERIC,
  consumo_real NUMERIC,
  merma_threshold_pct NUMERIC
)
LANGUAGE plpgsql
SECURITY INVOKER -- Respeta automáticamente las políticas RLS del usuario
AS $$
DECLARE
  v_branch_id UUID;
  v_shift_date DATE;
  v_prev_shift_id UUID;
BEGIN
  SELECT ds.branch_id, ds.shift_date
    INTO v_branch_id, v_shift_date
  FROM public.daily_shifts ds
  WHERE ds.id = p_shift_id;

  -- Busca el último turno cerrado/aprobado anterior de la MISMA sucursal
  SELECT ds.id
    INTO v_prev_shift_id
  FROM public.daily_shifts ds
  WHERE ds.branch_id = v_branch_id
    AND ds.shift_date < v_shift_date
    AND ds.status IN ('cerrado', 'en_revision', 'aprobado')
  ORDER BY ds.shift_date DESC
  LIMIT 1;

  RETURN QUERY
  WITH prev_close AS (
    SELECT ic.item_id, ic.net_qty_calculated AS qty
    FROM public.inventory_counts ic
    WHERE ic.shift_id = v_prev_shift_id
      AND ic.stage = 'cierre'
  ),
  today_in AS (
    SELECT di.item_id, SUM(COALESCE(di.received_qty, di.sent_qty, 0)) AS qty
    FROM public.dispatch_items di
    JOIN public.dispatches d ON d.id = di.dispatch_id
    WHERE d.shift_id = p_shift_id
    GROUP BY di.item_id
  ),
  today_close AS (
    SELECT ic.item_id, ic.net_qty_calculated AS qty
    FROM public.inventory_counts ic
    WHERE ic.shift_id = p_shift_id
      AND ic.stage = 'cierre'
  )
  SELECT
    i.id,
    i.code,
    i.name,
    i.plana,
    i.base_unit,
    COALESCE(pc.qty, 0) AS fin_ayer,
    COALESCE(ti.qty, 0) AS despacho_hoy,
    COALESCE(pc.qty, 0) + COALESCE(ti.qty, 0) AS inicio_hoy,
    tc.qty AS fin_hoy,
    CASE
      WHEN tc.qty IS NULL THEN NULL
      ELSE (COALESCE(pc.qty, 0) + COALESCE(ti.qty, 0)) - tc.qty
    END AS consumo_real,
    i.merma_threshold_pct
  FROM public.items i
  LEFT JOIN prev_close pc ON pc.item_id = i.id
  LEFT JOIN today_in ti ON ti.item_id = i.id
  LEFT JOIN today_close tc ON tc.item_id = i.id
  WHERE i.active = TRUE
  ORDER BY i.plana, i.paper_sort_order;
END;
$$;

-- ----------------------------------------------------------------------------
-- 5. SEGURIDAD: FUNCIONES HELPER + ROW LEVEL SECURITY (RLS) POR ROL/SUCURSAL
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.get_my_role()
RETURNS TEXT
LANGUAGE SQL STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT role FROM public.profiles WHERE id = auth.uid();
$$;

CREATE OR REPLACE FUNCTION public.get_my_branch_id()
RETURNS UUID
LANGUAGE SQL STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT branch_id FROM public.profiles WHERE id = auth.uid();
$$;

-- Activar RLS en TODAS las tablas
ALTER TABLE public.branches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.containers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.recipes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.recipe_ingredients ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.daily_shifts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dispatches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dispatch_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inventory_counts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.replenishment_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shift_sales ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_audits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.automation_logs ENABLE ROW LEVEL SECURITY;

-- Catálogos: lectura para todos los autenticados; escritura solo 'admin'
CREATE POLICY "catalog_read_all" ON public.branches FOR SELECT TO authenticated USING (TRUE);
CREATE POLICY "catalog_read_containers" ON public.containers FOR SELECT TO authenticated USING (TRUE);
CREATE POLICY "catalog_read_items" ON public.items FOR SELECT TO authenticated USING (TRUE);
CREATE POLICY "catalog_read_recipes" ON public.recipes FOR SELECT TO authenticated USING (TRUE);
CREATE POLICY "catalog_read_rec_ing" ON public.recipe_ingredients FOR SELECT TO authenticated USING (TRUE);

CREATE POLICY "catalog_admin_write_items" ON public.items FOR ALL TO authenticated
  USING (public.get_my_role() = 'admin') WITH CHECK (public.get_my_role() = 'admin');
CREATE POLICY "catalog_admin_write_containers" ON public.containers FOR ALL TO authenticated
  USING (public.get_my_role() = 'admin') WITH CHECK (public.get_my_role() = 'admin');
CREATE POLICY "catalog_admin_write_recipes" ON public.recipes FOR ALL TO authenticated
  USING (public.get_my_role() = 'admin') WITH CHECK (public.get_my_role() = 'admin');
CREATE POLICY "catalog_admin_write_rec_ing" ON public.recipe_ingredients FOR ALL TO authenticated
  USING (public.get_my_role() = 'admin') WITH CHECK (public.get_my_role() = 'admin');

-- Profiles: cada usuario ve su perfil; admin ve todos
CREATE POLICY "profiles_select" ON public.profiles FOR SELECT TO authenticated
  USING (id = auth.uid() OR public.get_my_role() = 'admin');

-- Daily Shifts: admin y almacen ven las 6 sucursales; sucursal SOLO la suya
CREATE POLICY "shifts_select" ON public.daily_shifts FOR SELECT TO authenticated
  USING (public.get_my_role() IN ('admin', 'almacen') OR branch_id = public.get_my_branch_id());

CREATE POLICY "shifts_insert" ON public.daily_shifts FOR INSERT TO authenticated
  WITH CHECK (public.get_my_role() IN ('admin', 'almacen') OR branch_id = public.get_my_branch_id());

CREATE POLICY "shifts_update" ON public.daily_shifts FOR UPDATE TO authenticated
  USING (
    public.get_my_role() = 'admin'
    OR (public.get_my_role() = 'almacen' AND status <> 'aprobado')
    OR (branch_id = public.get_my_branch_id() AND status IN ('abierto', 'despacho_recibido', 'pre_inventario'))
  );

-- Dispatches & Dispatch Items: Almacén crea/envía; Sucursal solo lee y confirma los suyos
CREATE POLICY "dispatches_select" ON public.dispatches FOR SELECT TO authenticated
  USING (public.get_my_role() IN ('admin', 'almacen') OR branch_id = public.get_my_branch_id());

CREATE POLICY "dispatches_almacen_insert" ON public.dispatches FOR INSERT TO authenticated
  WITH CHECK (public.get_my_role() IN ('admin', 'almacen'));

CREATE POLICY "dispatches_update" ON public.dispatches FOR UPDATE TO authenticated
  USING (public.get_my_role() IN ('admin', 'almacen') OR branch_id = public.get_my_branch_id());

CREATE POLICY "dispatch_items_select" ON public.dispatch_items FOR SELECT TO authenticated
  USING (public.get_my_role() IN ('admin', 'almacen') OR branch_id = public.get_my_branch_id());

CREATE POLICY "dispatch_items_insert" ON public.dispatch_items FOR INSERT TO authenticated
  WITH CHECK (public.get_my_role() IN ('admin', 'almacen'));

CREATE POLICY "dispatch_items_update" ON public.dispatch_items FOR UPDATE TO authenticated
  USING (public.get_my_role() IN ('admin', 'almacen') OR branch_id = public.get_my_branch_id());

-- Inventory Counts: Sucursal SOLO escribe su sucursal y si el turno NO está cerrado/aprobado
CREATE POLICY "counts_select" ON public.inventory_counts FOR SELECT TO authenticated
  USING (public.get_my_role() IN ('admin', 'almacen') OR branch_id = public.get_my_branch_id());

CREATE POLICY "counts_write_sucursal" ON public.inventory_counts FOR ALL TO authenticated
  USING (
    public.get_my_role() = 'admin'
    OR (
      branch_id = public.get_my_branch_id()
      AND EXISTS (
        SELECT 1 FROM public.daily_shifts ds
        WHERE ds.id = shift_id AND ds.status IN ('abierto', 'despacho_recibido', 'pre_inventario')
      )
    )
  )
  WITH CHECK (
    public.get_my_role() = 'admin'
    OR (
      branch_id = public.get_my_branch_id()
      AND EXISTS (
        SELECT 1 FROM public.daily_shifts ds
        WHERE ds.id = shift_id AND ds.status IN ('abierto', 'despacho_recibido', 'pre_inventario')
      )
    )
  );

-- Reposición y Ventas IZI
CREATE POLICY "replenish_all" ON public.replenishment_requests FOR ALL TO authenticated
  USING (public.get_my_role() IN ('admin', 'almacen') OR branch_id = public.get_my_branch_id())
  WITH CHECK (public.get_my_role() IN ('admin', 'almacen') OR branch_id = public.get_my_branch_id());

CREATE POLICY "sales_all" ON public.shift_sales FOR ALL TO authenticated
  USING (public.get_my_role() IN ('admin', 'almacen') OR branch_id = public.get_my_branch_id())
  WITH CHECK (public.get_my_role() IN ('admin', 'almacen') OR branch_id = public.get_my_branch_id());

-- Auditorías IA y Logs: solo Admin aprueba/revisa (HITL); backend Python escribe vía Service Role
CREATE POLICY "audits_select" ON public.ai_audits FOR SELECT TO authenticated
  USING (public.get_my_role() IN ('admin', 'almacen') OR branch_id = public.get_my_branch_id());

CREATE POLICY "audits_admin_review" ON public.ai_audits FOR UPDATE TO authenticated
  USING (public.get_my_role() = 'admin') WITH CHECK (public.get_my_role() = 'admin');

CREATE POLICY "logs_admin_select" ON public.automation_logs FOR SELECT TO authenticated
  USING (public.get_my_role() = 'admin');

-- ----------------------------------------------------------------------------
-- 6. DATOS SEMILLA (6 Sucursales + Envases + 3 Planas + Recetas Base IZI)
-- ----------------------------------------------------------------------------

INSERT INTO public.branches (code, name) VALUES
  ('PANA', 'QUEEN PANA'),
  ('QUILLA', 'QUEEN QUILLA'),
  ('SKY', 'QUEEN SKY'),
  ('PACHA', 'QUEEN PACHA'),
  ('HUPER', 'QUEEN HUPER'),
  ('LINCOLN', 'QUEEN LINCOLN');

-- Envases y pesos estándar (ajustables luego por Admin desde la app)
INSERT INTO public.containers (code, name, tare_grams, net_unit_weight_grams, applies_to_plana) VALUES
  ('NONE', 'Sin envase / Directo', 0, 1, NULL),
  ('TUPPER_MUZZA_5120', 'Tupper Grande Mozzarella (5,120 g)', 350, 5120, 2),
  ('BOLSA_SALSA', 'Bolsa de Salsa + Bowl', 280, 3000, 2),
  ('SACHET_JAMON', 'Sachet Jamón + Tupper', 180, 1000, 1),
  ('SACHET_TOPPING_500', 'Sachet Topping (500 g neto) + Tupper', 160, 500, 1),
  ('LATA_CHAMP_170', 'Lata Champiñón (170 g neto) + Tupper', 150, 170, 1),
  ('LATA_CHOCLO_250', 'Lata Choclo (250 g neto) + Tupper', 150, 250, 1),
  ('TUPPER_TOPPING', 'Tupper Estándar Toppings', 160, 0, 1),
  ('BIDON_5L', 'Bidón 5L (con tara envase)', 300, 5000, 3);

-- Plana 2: Bases
INSERT INTO public.items (code, name, plana, category, ui_group, base_unit, allows_fractions, default_container_id, paper_sort_order, izi_sort_order, izi_name) VALUES
  ('MASA_G', 'Masa grande', 2, 'base', 'Unidad', 'unidad', TRUE, (SELECT id FROM public.containers WHERE code='NONE'), 1, 1, 'MASA GRANDE'),
  ('SALSA_TOM', 'Salsa de tomate', 2, 'base', 'Bolsa + Bowl', 'g', FALSE, (SELECT id FROM public.containers WHERE code='BOLSA_SALSA'), 2, 2, 'SALSA DE TOMATE'),
  ('QUESO_MUZZA', 'Queso Mozzarella', 2, 'base', 'Tupper 5,120 g', 'g', FALSE, (SELECT id FROM public.containers WHERE code='TUPPER_MUZZA_5120'), 3, 3, 'QUESO MOZZARELLA');

-- Plana 1: Insumos / Toppings
INSERT INTO public.items (code, name, plana, category, ui_group, base_unit, allows_fractions, default_container_id, paper_sort_order, izi_sort_order, izi_name) VALUES
  ('JAMON', 'Jamón', 1, 'topping', 'Sachet + Tupper', 'g', FALSE, (SELECT id FROM public.containers WHERE code='SACHET_JAMON'), 1, 10, 'JAMON PIZZERO SOFIA'),
  ('SALAME', 'Salame', 1, 'topping', 'Sachet + Tupper', 'g', FALSE, (SELECT id FROM public.containers WHERE code='SACHET_TOPPING_500'), 2, 11, 'SALAME'),
  ('PEPPERONI', 'Pepperoni', 1, 'topping', 'Sachet + Tupper', 'g', FALSE, (SELECT id FROM public.containers WHERE code='SACHET_TOPPING_500'), 3, 12, 'PEPPERONI'),
  ('TOCINO', 'Tocino', 1, 'topping', 'Sachet + Tupper', 'g', FALSE, (SELECT id FROM public.containers WHERE code='SACHET_TOPPING_500'), 4, 13, 'TOCINO'),
  ('CALABRESA', 'Calabresa', 1, 'topping', 'Sachet + Tupper', 'g', FALSE, (SELECT id FROM public.containers WHERE code='SACHET_TOPPING_500'), 5, 14, 'CALABRESA'),
  ('SALCHICHA', 'Salchicha', 1, 'topping', 'Sachet + Tupper', 'g', FALSE, (SELECT id FROM public.containers WHERE code='SACHET_TOPPING_500'), 6, 15, 'SALCHICHA'),
  ('CH_PARRILLERO', 'Chorizo parrillero', 1, 'topping', 'Sachet + Tupper', 'g', FALSE, (SELECT id FROM public.containers WHERE code='SACHET_TOPPING_500'), 7, 16, 'CHORIZO PARRILLERO'),
  ('CHAMPINON', 'Champiñón', 1, 'topping', 'Lata + Tupper', 'g', FALSE, (SELECT id FROM public.containers WHERE code='LATA_CHAMP_170'), 8, 17, 'CHAMPINON'),
  ('CHOCLO', 'Choclo', 1, 'topping', 'Lata + Tupper', 'g', FALSE, (SELECT id FROM public.containers WHERE code='LATA_CHOCLO_250'), 9, 18, 'CHOCLO'),
  ('PINA', 'Piña', 1, 'topping', 'Unidad', 'unidad', TRUE, (SELECT id FROM public.containers WHERE code='NONE'), 10, 19, 'PINA RODAJAS'),
  ('CHEDDAR', 'Queso Cheddar', 1, 'topping', 'Unidad', 'porcion', TRUE, (SELECT id FROM public.containers WHERE code='NONE'), 11, 20, 'QUESO CHEDDAR'),
  ('CREMA', 'Queso Crema', 1, 'topping', 'Unidad', 'porcion', TRUE, (SELECT id FROM public.containers WHERE code='NONE'), 12, 21, 'QUESO CREMA'),
  ('AZUL', 'Queso Azul', 1, 'topping', 'Unidad', 'porcion', TRUE, (SELECT id FROM public.containers WHERE code='NONE'), 13, 22, 'QUESO AZUL'),
  ('POLLO', 'Pollo desmenuzado', 1, 'topping', 'Unidad', 'porcion', TRUE, (SELECT id FROM public.containers WHERE code='NONE'), 14, 23, 'POLLO'),
  ('CARNE_MOL', 'Carne molida', 1, 'topping', 'Unidad', 'porcion', TRUE, (SELECT id FROM public.containers WHERE code='NONE'), 15, 24, 'CARNE MOLIDA');

-- Plana 3: Refrescos y Envases Vacíos
INSERT INTO public.items (code, name, plana, category, ui_group, base_unit, allows_fractions, default_container_id, paper_sort_order, izi_sort_order, izi_name) VALUES
  ('COCA_25L', 'Coca-Cola 2.5L', 3, 'bebida', 'Unidad', 'unidad', FALSE, (SELECT id FROM public.containers WHERE code='NONE'), 1, 30, 'COCA COLA 2.5L'),
  ('SIMBA_25L', 'Simba 2.5L', 3, 'bebida', 'Unidad', 'unidad', FALSE, (SELECT id FROM public.containers WHERE code='NONE'), 2, 31, 'SIMBA 2.5L'),
  ('COCA_2L', 'Coca-Cola 2L', 3, 'bebida', 'Unidad', 'unidad', FALSE, (SELECT id FROM public.containers WHERE code='NONE'), 3, 32, 'COCA COLA 2L'),
  ('FANTA_2L', 'Fanta 2L', 3, 'bebida', 'Unidad', 'unidad', FALSE, (SELECT id FROM public.containers WHERE code='NONE'), 4, 33, 'FANTA 2L'),
  ('SPRITE_2L', 'Sprite 2L', 3, 'bebida', 'Unidad', 'unidad', FALSE, (SELECT id FROM public.containers WHERE code='NONE'), 5, 34, 'SPRITE 2L'),
  ('PEPSI_1L', 'Pepsi 1L', 3, 'bebida', 'Unidad', 'unidad', FALSE, (SELECT id FROM public.containers WHERE code='NONE'), 6, 35, 'PEPSI 1L'),
  ('POPULAR_1L', 'Popular 1L', 3, 'bebida', 'Unidad', 'unidad', FALSE, (SELECT id FROM public.containers WHERE code='NONE'), 7, 36, 'POPULAR 1L'),
  ('COCA_500', 'Coca-Cola 500ml', 3, 'bebida', 'Unidad', 'unidad', FALSE, (SELECT id FROM public.containers WHERE code='NONE'), 8, 37, 'COCA COLA 500ML'),
  ('FANTA_500', 'Fanta 500ml', 3, 'bebida', 'Unidad', 'unidad', FALSE, (SELECT id FROM public.containers WHERE code='NONE'), 9, 38, 'FANTA 500ML'),
  ('SPRITE_500', 'Sprite 500ml', 3, 'bebida', 'Unidad', 'unidad', FALSE, (SELECT id FROM public.containers WHERE code='NONE'), 10, 39, 'SPRITE 500ML'),
  ('VITAL_500', 'Agua Vital 500ml', 3, 'bebida', 'Unidad', 'unidad', FALSE, (SELECT id FROM public.containers WHERE code='NONE'), 11, 40, 'VITAL 500ML'),
  ('DELVALLE_1L', 'Del Valle 1L', 3, 'bebida', 'Unidad', 'unidad', FALSE, (SELECT id FROM public.containers WHERE code='NONE'), 12, 41, 'DEL VALLE 1L'),
  ('BIDON_5L', 'Bidón 5L', 3, 'bebida', 'Bidón 5L', 'ml', FALSE, (SELECT id FROM public.containers WHERE code='BIDON_5L'), 13, 42, 'BIDON 5L'),
  ('JAMAICA_1L', 'Jamaica 1L', 3, 'bebida', 'Unidad', 'unidad', FALSE, (SELECT id FROM public.containers WHERE code='NONE'), 14, 43, 'JAMAICA 1L'),
  ('VACIAS_1L', 'Botellas Vacías 1L', 3, 'envase_vacio', 'Envase retornable', 'unidad', FALSE, (SELECT id FROM public.containers WHERE code='NONE'), 15, 44, 'VACIAS 1L'),
  ('VACIAS_25L', 'Botellas Vacías 2.5L', 3, 'envase_vacio', 'Envase retornable', 'unidad', FALSE, (SELECT id FROM public.containers WHERE code='NONE'), 16, 45, 'VACIAS 2.5L');

-- Recetas base de ejemplo (parametrizables igual a IZI Soluciones)
INSERT INTO public.recipes (code, name, size, dough_units, izi_product_name) VALUES
  ('PIZZA_FAM_MUZZA', 'Pizza Familiar Mozzarella', 'familiar', 1.00, 'PIZZA FAMILIAR MOZZARELLA'),
  ('PIZZA_MED_MUZZA', 'Pizza Mediana Mozzarella', 'mediana', 0.50, 'PIZZA MEDIANA MOZZARELLA'),
  ('PIZZA_FAM_JAMON', 'Pizza Familiar Jamón', 'familiar', 1.00, 'PIZZA FAMILIAR JAMON');

INSERT INTO public.recipe_ingredients (recipe_id, item_id, theoretical_qty, unit) VALUES
  ((SELECT id FROM public.recipes WHERE code='PIZZA_FAM_MUZZA'), (SELECT id FROM public.items WHERE code='MASA_G'), 1.00, 'unidad'),
  ((SELECT id FROM public.recipes WHERE code='PIZZA_FAM_MUZZA'), (SELECT id FROM public.items WHERE code='QUESO_MUZZA'), 240.00, 'g'),
  ((SELECT id FROM public.recipes WHERE code='PIZZA_MED_MUZZA'), (SELECT id FROM public.items WHERE code='MASA_G'), 0.50, 'unidad'),
  ((SELECT id FROM public.recipes WHERE code='PIZZA_MED_MUZZA'), (SELECT id FROM public.items WHERE code='QUESO_MUZZA'), 120.00, 'g'),
  ((SELECT id FROM public.recipes WHERE code='PIZZA_FAM_JAMON'), (SELECT id FROM public.items WHERE code='MASA_G'), 1.00, 'unidad'),
  ((SELECT id FROM public.recipes WHERE code='PIZZA_FAM_JAMON'), (SELECT id FROM public.items WHERE code='QUESO_MUZZA'), 240.00, 'g'),
  -- Nota: 20 piezas de Jamón Pizzero Sofía (ej. ~200g si cada pieza pesa 10g; ajustar al gramaje real de Sofía)
  ((SELECT id FROM public.recipes WHERE code='PIZZA_FAM_JAMON'), (SELECT id FROM public.items WHERE code='JAMON'), 200.00, 'g');