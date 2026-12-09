-- ============================================================================
-- QUEEN PIZZA STOCK & AUDITORÍA IA - SEED DE DEMOSTRACIÓN ANONIMIZADO (6 SUCURSALES)
-- Fechas dinámicas en zona horaria Bolivia (America/La_Paz, UTC-4).
-- Idempotente: seguro para re-ejecutar antes de la defensa.
--
-- Escenario operativo de hoy (6 sucursales activas):
--   SKY     -> abierto     (despacho recibido + pre-inventario en curso para editar y cerrar en vivo)
--   PANA    -> aprobado    (cierre limpio en 3 planas, ventas IZI, merma 1.20%)
--   QUILLA  -> aprobado    (cierre limpio en 3 planas, ventas IZI, merma 2.10%)
--   PACHA   -> aprobado    (cierre limpio en 3 planas, ventas IZI, merma 0.90%)
--   LINCOLN -> en_revision (Mozzarella 8.45% MERMA_ALTA + Champiñón -30 g PESO_NEGATIVO + log ok)
--   HUPER   -> en_revision (Jamón 9.20% MERMA_ALTA + log ok)
-- ============================================================================

DO $$
DECLARE
  v_today DATE := (NOW() AT TIME ZONE 'America/La_Paz')::date;
  v_yesterday DATE := ((NOW() AT TIME ZONE 'America/La_Paz')::date - 1);

  v_profile_id UUID;

  -- 6 Sucursales
  v_br_sky UUID;
  v_br_pana UUID;
  v_br_quilla UUID;
  v_br_pacha UUID;
  v_br_lincoln UUID;
  v_br_huper UUID;

  -- Envases
  v_cont_none UUID;
  v_cont_muzza UUID;
  v_cont_salsa UUID;
  v_cont_sachet UUID;
  v_cont_champ UUID;

  -- Insumos representativos de las 3 Planas
  v_it_masa UUID;
  v_it_muzza UUID;
  v_it_salsa UUID;
  v_it_jamon UUID;
  v_it_champ UUID;
  v_it_coca2l UUID;

  -- Recetas IZI
  v_rec_fam_muzza UUID;
  v_rec_med_muzza UUID;
  v_rec_fam_jamon UUID;

  -- Turnos ayer (6 sucursales)
  v_sh_sky_yest UUID;
  v_sh_pan_yest UUID;
  v_sh_qui_yest UUID;
  v_sh_pac_yest UUID;
  v_sh_lin_yest UUID;
  v_sh_hup_yest UUID;

  -- Turnos hoy (6 sucursales)
  v_sh_sky_today UUID;
  v_sh_pan_today UUID;
  v_sh_qui_today UUID;
  v_sh_pac_today UUID;
  v_sh_lin_today UUID;
  v_sh_hup_today UUID;

  -- Despachos hoy
  v_disp_sky UUID;
  v_disp_pan UUID;
  v_disp_qui UUID;
  v_disp_pac UUID;
  v_disp_lin UUID;
  v_disp_hup UUID;

  -- Auditorías hoy
  v_audit_pan UUID;
  v_audit_qui UUID;
  v_audit_pac UUID;
  v_audit_lin UUID;
  v_audit_hup UUID;
BEGIN
  -- Toma el primer perfil disponible si existe; tolera tabla profiles vacía
  SELECT id INTO v_profile_id FROM public.profiles ORDER BY created_at ASC LIMIT 1;

  -- Catálogo de las 6 sucursales
  SELECT id INTO v_br_sky FROM public.branches WHERE code = 'SKY';
  SELECT id INTO v_br_pana FROM public.branches WHERE code = 'PANA';
  SELECT id INTO v_br_quilla FROM public.branches WHERE code = 'QUILLA';
  SELECT id INTO v_br_pacha FROM public.branches WHERE code = 'PACHA';
  SELECT id INTO v_br_lincoln FROM public.branches WHERE code = 'LINCOLN';
  SELECT id INTO v_br_huper FROM public.branches WHERE code = 'HUPER';

  -- Catálogo de envases
  SELECT id INTO v_cont_none FROM public.containers WHERE code = 'NONE';
  SELECT id INTO v_cont_muzza FROM public.containers WHERE code = 'TUPPER_MUZZA_5120';
  SELECT id INTO v_cont_salsa FROM public.containers WHERE code = 'BOLSA_SALSA';
  SELECT id INTO v_cont_sachet FROM public.containers WHERE code = 'SACHET_JAMON';
  SELECT id INTO v_cont_champ FROM public.containers WHERE code = 'LATA_CHAMP_170';

  -- Catálogo de insumos (Planas 1, 2 y 3)
  SELECT id INTO v_it_masa FROM public.items WHERE code = 'MASA_G';
  SELECT id INTO v_it_muzza FROM public.items WHERE code = 'QUESO_MUZZA';
  SELECT id INTO v_it_salsa FROM public.items WHERE code = 'SALSA_TOM';
  SELECT id INTO v_it_jamon FROM public.items WHERE code = 'JAMON';
  SELECT id INTO v_it_champ FROM public.items WHERE code = 'CHAMPINON';
  SELECT id INTO v_it_coca2l FROM public.items WHERE code = 'COCA_2L';

  -- Catálogo de recetas
  SELECT id INTO v_rec_fam_muzza FROM public.recipes WHERE code = 'PIZZA_FAM_MUZZA';
  SELECT id INTO v_rec_med_muzza FROM public.recipes WHERE code = 'PIZZA_MED_MUZZA';
  SELECT id INTO v_rec_fam_jamon FROM public.recipes WHERE code = 'PIZZA_FAM_JAMON';

  -- ==========================================================================
  -- 1. TURNOS DE AYER (v_yesterday) - Cierres Aprobados (FIN_ayer) 6 Sucursales
  -- ==========================================================================
  INSERT INTO public.daily_shifts (branch_id, shift_date, status, opened_by, closed_by, closed_at, notes)
  VALUES (v_br_sky, v_yesterday, 'aprobado', v_profile_id, v_profile_id, NOW() - INTERVAL '1 day', 'Cierre aprobado de ayer SKY')
  ON CONFLICT (branch_id, shift_date) DO UPDATE
    SET status = 'aprobado', updated_at = NOW()
  RETURNING id INTO v_sh_sky_yest;

  INSERT INTO public.daily_shifts (branch_id, shift_date, status, opened_by, closed_by, closed_at, notes)
  VALUES (v_br_pana, v_yesterday, 'aprobado', v_profile_id, v_profile_id, NOW() - INTERVAL '1 day', 'Cierre aprobado de ayer PANA')
  ON CONFLICT (branch_id, shift_date) DO UPDATE
    SET status = 'aprobado', updated_at = NOW()
  RETURNING id INTO v_sh_pan_yest;

  INSERT INTO public.daily_shifts (branch_id, shift_date, status, opened_by, closed_by, closed_at, notes)
  VALUES (v_br_quilla, v_yesterday, 'aprobado', v_profile_id, v_profile_id, NOW() - INTERVAL '1 day', 'Cierre aprobado de ayer QUILLA')
  ON CONFLICT (branch_id, shift_date) DO UPDATE
    SET status = 'aprobado', updated_at = NOW()
  RETURNING id INTO v_sh_qui_yest;

  INSERT INTO public.daily_shifts (branch_id, shift_date, status, opened_by, closed_by, closed_at, notes)
  VALUES (v_br_pacha, v_yesterday, 'aprobado', v_profile_id, v_profile_id, NOW() - INTERVAL '1 day', 'Cierre aprobado de ayer PACHA')
  ON CONFLICT (branch_id, shift_date) DO UPDATE
    SET status = 'aprobado', updated_at = NOW()
  RETURNING id INTO v_sh_pac_yest;

  INSERT INTO public.daily_shifts (branch_id, shift_date, status, opened_by, closed_by, closed_at, notes)
  VALUES (v_br_lincoln, v_yesterday, 'aprobado', v_profile_id, v_profile_id, NOW() - INTERVAL '1 day', 'Cierre aprobado de ayer LINCOLN')
  ON CONFLICT (branch_id, shift_date) DO UPDATE
    SET status = 'aprobado', updated_at = NOW()
  RETURNING id INTO v_sh_lin_yest;

  INSERT INTO public.daily_shifts (branch_id, shift_date, status, opened_by, closed_by, closed_at, notes)
  VALUES (v_br_huper, v_yesterday, 'aprobado', v_profile_id, v_profile_id, NOW() - INTERVAL '1 day', 'Cierre aprobado de ayer HUPER')
  ON CONFLICT (branch_id, shift_date) DO UPDATE
    SET status = 'aprobado', updated_at = NOW()
  RETURNING id INTO v_sh_hup_yest;

  -- Conteos de cierre de ayer (FIN_ayer) para las 6 sucursales
  INSERT INTO public.inventory_counts (shift_id, branch_id, item_id, stage, whole_units, unit_weight_snapshot, gross_weight_grams, container_id, tare_snapshot_grams, net_qty_calculated, weighings_json, updated_by)
  VALUES
    -- SKY ayer
    (v_sh_sky_yest, v_br_sky, v_it_masa, 'cierre', 12, 1, 0, v_cont_none, 0, 12.00, '[]'::jsonb, v_profile_id),
    (v_sh_sky_yest, v_br_sky, v_it_muzza, 'cierre', 1, 5120, 0, v_cont_muzza, 350, 5120.00, '[]'::jsonb, v_profile_id),
    (v_sh_sky_yest, v_br_sky, v_it_salsa, 'cierre', 1, 3000, 0, v_cont_salsa, 280, 3000.00, '[]'::jsonb, v_profile_id),
    (v_sh_sky_yest, v_br_sky, v_it_jamon, 'cierre', 2, 1000, 0, v_cont_sachet, 180, 2000.00, '[]'::jsonb, v_profile_id),
    (v_sh_sky_yest, v_br_sky, v_it_champ, 'cierre', 5, 170, 0, v_cont_champ, 150, 850.00, '[]'::jsonb, v_profile_id),
    (v_sh_sky_yest, v_br_sky, v_it_coca2l, 'cierre', 8, 1, 0, v_cont_none, 0, 8.00, '[]'::jsonb, v_profile_id),

    -- PANA ayer
    (v_sh_pan_yest, v_br_pana, v_it_masa, 'cierre', 14, 1, 0, v_cont_none, 0, 14.00, '[]'::jsonb, v_profile_id),
    (v_sh_pan_yest, v_br_pana, v_it_muzza, 'cierre', 1, 5120, 0, v_cont_muzza, 350, 5120.00, '[]'::jsonb, v_profile_id),
    (v_sh_pan_yest, v_br_pana, v_it_salsa, 'cierre', 1, 3000, 0, v_cont_salsa, 280, 3000.00, '[]'::jsonb, v_profile_id),
    (v_sh_pan_yest, v_br_pana, v_it_jamon, 'cierre', 2, 1000, 0, v_cont_sachet, 180, 2000.00, '[]'::jsonb, v_profile_id),
    (v_sh_pan_yest, v_br_pana, v_it_champ, 'cierre', 4, 170, 0, v_cont_champ, 150, 680.00, '[]'::jsonb, v_profile_id),
    (v_sh_pan_yest, v_br_pana, v_it_coca2l, 'cierre', 10, 1, 0, v_cont_none, 0, 10.00, '[]'::jsonb, v_profile_id),

    -- QUILLA ayer
    (v_sh_qui_yest, v_br_quilla, v_it_masa, 'cierre', 10, 1, 0, v_cont_none, 0, 10.00, '[]'::jsonb, v_profile_id),
    (v_sh_qui_yest, v_br_quilla, v_it_muzza, 'cierre', 1, 5120, 0, v_cont_muzza, 350, 5120.00, '[]'::jsonb, v_profile_id),
    (v_sh_qui_yest, v_br_quilla, v_it_salsa, 'cierre', 1, 3000, 0, v_cont_salsa, 280, 3000.00, '[]'::jsonb, v_profile_id),
    (v_sh_qui_yest, v_br_quilla, v_it_jamon, 'cierre', 1, 1000, 680, v_cont_sachet, 180, 1500.00, '[{"gross_g":680,"tare_g":180}]'::jsonb, v_profile_id),
    (v_sh_qui_yest, v_br_quilla, v_it_champ, 'cierre', 3, 170, 0, v_cont_champ, 150, 510.00, '[]'::jsonb, v_profile_id),
    (v_sh_qui_yest, v_br_quilla, v_it_coca2l, 'cierre', 6, 1, 0, v_cont_none, 0, 6.00, '[]'::jsonb, v_profile_id),

    -- PACHA ayer
    (v_sh_pac_yest, v_br_pacha, v_it_masa, 'cierre', 11, 1, 0, v_cont_none, 0, 11.00, '[]'::jsonb, v_profile_id),
    (v_sh_pac_yest, v_br_pacha, v_it_muzza, 'cierre', 1, 5120, 0, v_cont_muzza, 350, 5120.00, '[]'::jsonb, v_profile_id),
    (v_sh_pac_yest, v_br_pacha, v_it_salsa, 'cierre', 1, 3000, 0, v_cont_salsa, 280, 3000.00, '[]'::jsonb, v_profile_id),
    (v_sh_pac_yest, v_br_pacha, v_it_jamon, 'cierre', 2, 1000, 0, v_cont_sachet, 180, 2000.00, '[]'::jsonb, v_profile_id),
    (v_sh_pac_yest, v_br_pacha, v_it_champ, 'cierre', 3, 170, 0, v_cont_champ, 150, 510.00, '[]'::jsonb, v_profile_id),
    (v_sh_pac_yest, v_br_pacha, v_it_coca2l, 'cierre', 9, 1, 0, v_cont_none, 0, 9.00, '[]'::jsonb, v_profile_id),

    -- LINCOLN ayer
    (v_sh_lin_yest, v_br_lincoln, v_it_masa, 'cierre', 10, 1, 0, v_cont_none, 0, 10.00, '[]'::jsonb, v_profile_id),
    (v_sh_lin_yest, v_br_lincoln, v_it_muzza, 'cierre', 1, 5120, 0, v_cont_muzza, 350, 5120.00, '[]'::jsonb, v_profile_id),
    (v_sh_lin_yest, v_br_lincoln, v_it_salsa, 'cierre', 1, 3000, 0, v_cont_salsa, 280, 3000.00, '[]'::jsonb, v_profile_id),
    (v_sh_lin_yest, v_br_lincoln, v_it_jamon, 'cierre', 2, 1000, 0, v_cont_sachet, 180, 2000.00, '[]'::jsonb, v_profile_id),
    (v_sh_lin_yest, v_br_lincoln, v_it_champ, 'cierre', 5, 170, 0, v_cont_champ, 150, 850.00, '[]'::jsonb, v_profile_id),
    (v_sh_lin_yest, v_br_lincoln, v_it_coca2l, 'cierre', 8, 1, 0, v_cont_none, 0, 8.00, '[]'::jsonb, v_profile_id),

    -- HUPER ayer
    (v_sh_hup_yest, v_br_huper, v_it_masa, 'cierre', 12, 1, 0, v_cont_none, 0, 12.00, '[]'::jsonb, v_profile_id),
    (v_sh_hup_yest, v_br_huper, v_it_muzza, 'cierre', 1, 5120, 0, v_cont_muzza, 350, 5120.00, '[]'::jsonb, v_profile_id),
    (v_sh_hup_yest, v_br_huper, v_it_salsa, 'cierre', 1, 3000, 0, v_cont_salsa, 280, 3000.00, '[]'::jsonb, v_profile_id),
    (v_sh_hup_yest, v_br_huper, v_it_jamon, 'cierre', 2, 1000, 0, v_cont_sachet, 180, 2000.00, '[]'::jsonb, v_profile_id),
    (v_sh_hup_yest, v_br_huper, v_it_champ, 'cierre', 4, 170, 0, v_cont_champ, 150, 680.00, '[]'::jsonb, v_profile_id),
    (v_sh_hup_yest, v_br_huper, v_it_coca2l, 'cierre', 7, 1, 0, v_cont_none, 0, 7.00, '[]'::jsonb, v_profile_id)
  ON CONFLICT (shift_id, item_id, stage) DO UPDATE
    SET whole_units = EXCLUDED.whole_units,
        net_qty_calculated = EXCLUDED.net_qty_calculated,
        weighings_json = EXCLUDED.weighings_json,
        updated_at = NOW();

  -- ==========================================================================
  -- 2. TURNOS DE HOY (v_today) - 6 Sucursales Activas
  -- ==========================================================================
  INSERT INTO public.daily_shifts (branch_id, shift_date, status, opened_by, closed_by, closed_at, notes)
  VALUES (v_br_sky, v_today, 'abierto', v_profile_id, NULL, NULL, 'Turno abierto en curso SKY para demostración en vivo')
  ON CONFLICT (branch_id, shift_date) DO UPDATE
    SET status = 'abierto', closed_by = NULL, closed_at = NULL, notes = EXCLUDED.notes, updated_at = NOW()
  RETURNING id INTO v_sh_sky_today;

  INSERT INTO public.daily_shifts (branch_id, shift_date, status, opened_by, closed_by, closed_at, notes)
  VALUES (v_br_pana, v_today, 'aprobado', v_profile_id, v_profile_id, NOW() - INTERVAL '45 minutes', 'Cierre completo conciliado PANA')
  ON CONFLICT (branch_id, shift_date) DO UPDATE
    SET status = 'aprobado', closed_by = v_profile_id, closed_at = NOW() - INTERVAL '45 minutes', notes = EXCLUDED.notes, updated_at = NOW()
  RETURNING id INTO v_sh_pan_today;

  INSERT INTO public.daily_shifts (branch_id, shift_date, status, opened_by, closed_by, closed_at, notes)
  VALUES (v_br_quilla, v_today, 'aprobado', v_profile_id, v_profile_id, NOW() - INTERVAL '35 minutes', 'Cierre completo conciliado QUILLA')
  ON CONFLICT (branch_id, shift_date) DO UPDATE
    SET status = 'aprobado', closed_by = v_profile_id, closed_at = NOW() - INTERVAL '35 minutes', notes = EXCLUDED.notes, updated_at = NOW()
  RETURNING id INTO v_sh_qui_today;

  INSERT INTO public.daily_shifts (branch_id, shift_date, status, opened_by, closed_by, closed_at, notes)
  VALUES (v_br_pacha, v_today, 'aprobado', v_profile_id, v_profile_id, NOW() - INTERVAL '25 minutes', 'Cierre completo conciliado PACHA')
  ON CONFLICT (branch_id, shift_date) DO UPDATE
    SET status = 'aprobado', closed_by = v_profile_id, closed_at = NOW() - INTERVAL '25 minutes', notes = EXCLUDED.notes, updated_at = NOW()
  RETURNING id INTO v_sh_pac_today;

  INSERT INTO public.daily_shifts (branch_id, shift_date, status, opened_by, closed_by, closed_at, notes)
  VALUES (v_br_lincoln, v_today, 'en_revision', v_profile_id, v_profile_id, NOW() - INTERVAL '15 minutes', 'Cierre con merma alta en Mozzarella y tara negativa en Champiñón LINCOLN')
  ON CONFLICT (branch_id, shift_date) DO UPDATE
    SET status = 'en_revision', closed_by = v_profile_id, closed_at = NOW() - INTERVAL '15 minutes', notes = EXCLUDED.notes, updated_at = NOW()
  RETURNING id INTO v_sh_lin_today;

  INSERT INTO public.daily_shifts (branch_id, shift_date, status, opened_by, closed_by, closed_at, notes)
  VALUES (v_br_huper, v_today, 'en_revision', v_profile_id, v_profile_id, NOW() - INTERVAL '10 minutes', 'Cierre con merma alta en Jamón HUPER')
  ON CONFLICT (branch_id, shift_date) DO UPDATE
    SET status = 'en_revision', closed_by = v_profile_id, closed_at = NOW() - INTERVAL '10 minutes', notes = EXCLUDED.notes, updated_at = NOW()
  RETURNING id INTO v_sh_hup_today;

  -- Limpieza idempotente de registros dependientes del día actual
  DELETE FROM public.automation_logs WHERE shift_id IN (v_sh_sky_today, v_sh_pan_today, v_sh_qui_today, v_sh_pac_today, v_sh_lin_today, v_sh_hup_today);
  DELETE FROM public.ai_audits WHERE shift_id IN (v_sh_sky_today, v_sh_pan_today, v_sh_qui_today, v_sh_pac_today, v_sh_lin_today, v_sh_hup_today);
  DELETE FROM public.dispatches WHERE shift_id IN (v_sh_sky_today, v_sh_pan_today, v_sh_qui_today, v_sh_pac_today, v_sh_lin_today, v_sh_hup_today);
  DELETE FROM public.inventory_counts WHERE shift_id IN (v_sh_sky_today, v_sh_pan_today, v_sh_qui_today, v_sh_pac_today, v_sh_lin_today, v_sh_hup_today);
  DELETE FROM public.shift_sales WHERE shift_id IN (v_sh_sky_today, v_sh_pan_today, v_sh_qui_today, v_sh_pac_today, v_sh_lin_today, v_sh_hup_today);

  -- ==========================================================================
  -- 3. DESPACHOS MATUTINOS DE HOY (6 Sucursales)
  -- ==========================================================================
  INSERT INTO public.dispatches (shift_id, branch_id, dispatch_type, status, sent_by, received_by, received_at, general_note)
  VALUES (v_sh_sky_today, v_br_sky, 'almacen_manana', 'recibido_ok', v_profile_id, v_profile_id, NOW() - INTERVAL '10 hours', 'Despacho matutino completo recibido en SKY')
  RETURNING id INTO v_disp_sky;

  INSERT INTO public.dispatch_items (dispatch_id, branch_id, item_id, sent_qty, received_qty, is_checked, diff_note)
  VALUES
    (v_disp_sky, v_br_sky, v_it_masa, 40, 40, TRUE, NULL),
    (v_disp_sky, v_br_sky, v_it_muzza, 10240, 10240, TRUE, NULL),
    (v_disp_sky, v_br_sky, v_it_salsa, 6000, 6000, TRUE, NULL),
    (v_disp_sky, v_br_sky, v_it_jamon, 3000, 3000, TRUE, NULL),
    (v_disp_sky, v_br_sky, v_it_champ, 510, 510, TRUE, NULL),
    (v_disp_sky, v_br_sky, v_it_coca2l, 12, 12, TRUE, NULL);

  INSERT INTO public.dispatches (shift_id, branch_id, dispatch_type, status, sent_by, received_by, received_at, general_note)
  VALUES (v_sh_pan_today, v_br_pana, 'almacen_manana', 'recibido_ok', v_profile_id, v_profile_id, NOW() - INTERVAL '10 hours', 'Despacho matutino completo recibido en PANA')
  RETURNING id INTO v_disp_pan;

  INSERT INTO public.dispatch_items (dispatch_id, branch_id, item_id, sent_qty, received_qty, is_checked, diff_note)
  VALUES
    (v_disp_pan, v_br_pana, v_it_masa, 40, 40, TRUE, NULL),
    (v_disp_pan, v_br_pana, v_it_muzza, 10240, 10240, TRUE, NULL),
    (v_disp_pan, v_br_pana, v_it_salsa, 6000, 6000, TRUE, NULL),
    (v_disp_pan, v_br_pana, v_it_jamon, 2000, 2000, TRUE, NULL),
    (v_disp_pan, v_br_pana, v_it_champ, 340, 340, TRUE, NULL),
    (v_disp_pan, v_br_pana, v_it_coca2l, 12, 12, TRUE, NULL);

  INSERT INTO public.dispatches (shift_id, branch_id, dispatch_type, status, sent_by, received_by, received_at, general_note)
  VALUES (v_sh_qui_today, v_br_quilla, 'almacen_manana', 'recibido_ok', v_profile_id, v_profile_id, NOW() - INTERVAL '10 hours', 'Despacho matutino completo recibido en QUILLA')
  RETURNING id INTO v_disp_qui;

  INSERT INTO public.dispatch_items (dispatch_id, branch_id, item_id, sent_qty, received_qty, is_checked, diff_note)
  VALUES
    (v_disp_qui, v_br_quilla, v_it_masa, 32, 32, TRUE, NULL),
    (v_disp_qui, v_br_quilla, v_it_muzza, 10240, 10240, TRUE, NULL),
    (v_disp_qui, v_br_quilla, v_it_salsa, 3000, 3000, TRUE, NULL),
    (v_disp_qui, v_br_quilla, v_it_jamon, 2000, 2000, TRUE, NULL),
    (v_disp_qui, v_br_quilla, v_it_champ, 340, 340, TRUE, NULL),
    (v_disp_qui, v_br_quilla, v_it_coca2l, 12, 12, TRUE, NULL);

  INSERT INTO public.dispatches (shift_id, branch_id, dispatch_type, status, sent_by, received_by, received_at, general_note)
  VALUES (v_sh_pac_today, v_br_pacha, 'almacen_manana', 'recibido_ok', v_profile_id, v_profile_id, NOW() - INTERVAL '9 hours', 'Despacho matutino completo recibido en PACHA')
  RETURNING id INTO v_disp_pac;

  INSERT INTO public.dispatch_items (dispatch_id, branch_id, item_id, sent_qty, received_qty, is_checked, diff_note)
  VALUES
    (v_disp_pac, v_br_pacha, v_it_masa, 35, 35, TRUE, NULL),
    (v_disp_pac, v_br_pacha, v_it_muzza, 10240, 10240, TRUE, NULL),
    (v_disp_pac, v_br_pacha, v_it_salsa, 6000, 6000, TRUE, NULL),
    (v_disp_pac, v_br_pacha, v_it_jamon, 2000, 2000, TRUE, NULL),
    (v_disp_pac, v_br_pacha, v_it_champ, 340, 340, TRUE, NULL),
    (v_disp_pac, v_br_pacha, v_it_coca2l, 12, 12, TRUE, NULL);

  INSERT INTO public.dispatches (shift_id, branch_id, dispatch_type, status, sent_by, received_by, received_at, general_note)
  VALUES (v_sh_lin_today, v_br_lincoln, 'almacen_manana', 'con_observacion', v_profile_id, v_profile_id, NOW() - INTERVAL '9 hours', 'Despacho matutino con observación en Mozzarella')
  RETURNING id INTO v_disp_lin;

  INSERT INTO public.dispatch_items (dispatch_id, branch_id, item_id, sent_qty, received_qty, is_checked, diff_note)
  VALUES
    (v_disp_lin, v_br_lincoln, v_it_masa, 35, 35, TRUE, NULL),
    (v_disp_lin, v_br_lincoln, v_it_muzza, 10240, 9740, TRUE, 'Diferencia de 500 g reportada en recepción'),
    (v_disp_lin, v_br_lincoln, v_it_salsa, 3000, 3000, TRUE, NULL),
    (v_disp_lin, v_br_lincoln, v_it_jamon, 2000, 2000, TRUE, NULL),
    (v_disp_lin, v_br_lincoln, v_it_champ, 510, 510, TRUE, NULL),
    (v_disp_lin, v_br_lincoln, v_it_coca2l, 10, 10, TRUE, NULL);

  INSERT INTO public.dispatches (shift_id, branch_id, dispatch_type, status, sent_by, received_by, received_at, general_note)
  VALUES (v_sh_hup_today, v_br_huper, 'almacen_manana', 'recibido_ok', v_profile_id, v_profile_id, NOW() - INTERVAL '9 hours', 'Despacho matutino completo recibido en HUPER')
  RETURNING id INTO v_disp_hup;

  INSERT INTO public.dispatch_items (dispatch_id, branch_id, item_id, sent_qty, received_qty, is_checked, diff_note)
  VALUES
    (v_disp_hup, v_br_huper, v_it_masa, 36, 36, TRUE, NULL),
    (v_disp_hup, v_br_huper, v_it_muzza, 10240, 10240, TRUE, NULL),
    (v_disp_hup, v_br_huper, v_it_salsa, 3000, 3000, TRUE, NULL),
    (v_disp_hup, v_br_huper, v_it_jamon, 2500, 2500, TRUE, NULL),
    (v_disp_hup, v_br_huper, v_it_champ, 340, 340, TRUE, NULL),
    (v_disp_hup, v_br_huper, v_it_coca2l, 12, 12, TRUE, NULL);

  -- ==========================================================================
  -- 4. CONTEOS DE HOY (SKY pre_inventario en curso; otras 5 sucursales cierre)
  -- ==========================================================================
  INSERT INTO public.inventory_counts (shift_id, branch_id, item_id, stage, whole_units, unit_weight_snapshot, gross_weight_grams, container_id, tare_snapshot_grams, net_qty_calculated, weighings_json, updated_by)
  VALUES
    -- SKY (abierto con pre-inventario parcial en Plana 1, 2 y 3 listo para editar/cerrar en vivo)
    (v_sh_sky_today, v_br_sky, v_it_jamon, 'pre_inventario', 2, 1000, 950, v_cont_sachet, 160, 2790.00, '[{"gross_g":950,"tare_g":160}]'::jsonb, v_profile_id),
    (v_sh_sky_today, v_br_sky, v_it_champ, 'pre_inventario', 4, 170, 420, v_cont_champ, 150, 950.00, '[{"gross_g":420,"tare_g":150}]'::jsonb, v_profile_id),
    (v_sh_sky_today, v_br_sky, v_it_masa, 'pre_inventario', 18, 1, 0, v_cont_none, 0, 18.00, '[]'::jsonb, v_profile_id),
    (v_sh_sky_today, v_br_sky, v_it_muzza, 'pre_inventario', 1, 5120, 2850, v_cont_muzza, 350, 7620.00, '[{"gross_g":2850,"tare_g":350}]'::jsonb, v_profile_id),
    (v_sh_sky_today, v_br_sky, v_it_salsa, 'pre_inventario', 1, 3000, 1780, v_cont_salsa, 280, 4500.00, '[{"gross_g":1780,"tare_g":280}]'::jsonb, v_profile_id),
    (v_sh_sky_today, v_br_sky, v_it_coca2l, 'pre_inventario', 14, 1, 0, v_cont_none, 0, 14.00, '[]'::jsonb, v_profile_id),

    -- PANA (aprobado, merma Mozzarella 1.20%, Jamón 1.00%)
    (v_sh_pan_today, v_br_pana, v_it_masa, 'cierre', 12, 1, 0, v_cont_none, 0, 12.00, '[]'::jsonb, v_profile_id),
    (v_sh_pan_today, v_br_pana, v_it_muzza, 'cierre', 1, 5120, 389, v_cont_muzza, 350, 5159.00, '[{"gross_g":389,"tare_g":350}]'::jsonb, v_profile_id),
    (v_sh_pan_today, v_br_pana, v_it_salsa, 'cierre', 1, 3000, 1480, v_cont_salsa, 280, 4200.00, '[{"gross_g":1480,"tare_g":280}]'::jsonb, v_profile_id),
    (v_sh_pan_today, v_br_pana, v_it_jamon, 'cierre', 1, 1000, 352, v_cont_sachet, 180, 1172.00, '[{"gross_g":352,"tare_g":180}]'::jsonb, v_profile_id),
    (v_sh_pan_today, v_br_pana, v_it_champ, 'cierre', 4, 170, 0, v_cont_champ, 150, 680.00, '[]'::jsonb, v_profile_id),
    (v_sh_pan_today, v_br_pana, v_it_coca2l, 'cierre', 10, 1, 0, v_cont_none, 0, 10.00, '[]'::jsonb, v_profile_id),

    -- QUILLA (aprobado, merma Mozzarella 2.10%, Jamón 1.50%)
    (v_sh_qui_today, v_br_quilla, v_it_masa, 'cierre', 9, 1, 0, v_cont_none, 0, 9.00, '[]'::jsonb, v_profile_id),
    (v_sh_qui_today, v_br_quilla, v_it_muzza, 'cierre', 1, 5120, 2504, v_cont_muzza, 350, 7274.00, '[{"gross_g":2504,"tare_g":350}]'::jsonb, v_profile_id),
    (v_sh_qui_today, v_br_quilla, v_it_salsa, 'cierre', 0, 3000, 2680, v_cont_salsa, 280, 2400.00, '[{"gross_g":2680,"tare_g":280}]'::jsonb, v_profile_id),
    (v_sh_qui_today, v_br_quilla, v_it_jamon, 'cierre', 1, 1000, 650, v_cont_sachet, 180, 1470.00, '[{"gross_g":650,"tare_g":180}]'::jsonb, v_profile_id),
    (v_sh_qui_today, v_br_quilla, v_it_champ, 'cierre', 3, 170, 0, v_cont_champ, 150, 510.00, '[]'::jsonb, v_profile_id),
    (v_sh_qui_today, v_br_quilla, v_it_coca2l, 'cierre', 8, 1, 0, v_cont_none, 0, 8.00, '[]'::jsonb, v_profile_id),

    -- PACHA (aprobado, merma Mozzarella 0.90%, Jamón 0.67%)
    (v_sh_pac_today, v_br_pacha, v_it_masa, 'cierre', 10, 1, 0, v_cont_none, 0, 10.00, '[]'::jsonb, v_profile_id),
    (v_sh_pac_today, v_br_pacha, v_it_muzza, 'cierre', 1, 5120, 1872, v_cont_muzza, 350, 6642.00, '[{"gross_g":1872,"tare_g":350}]'::jsonb, v_profile_id),
    (v_sh_pac_today, v_br_pacha, v_it_salsa, 'cierre', 1, 3000, 2080, v_cont_salsa, 280, 4800.00, '[{"gross_g":2080,"tare_g":280}]'::jsonb, v_profile_id),
    (v_sh_pac_today, v_br_pacha, v_it_jamon, 'cierre', 1, 1000, 764, v_cont_sachet, 180, 1584.00, '[{"gross_g":764,"tare_g":180}]'::jsonb, v_profile_id),
    (v_sh_pac_today, v_br_pacha, v_it_champ, 'cierre', 3, 170, 0, v_cont_champ, 150, 510.00, '[]'::jsonb, v_profile_id),
    (v_sh_pac_today, v_br_pacha, v_it_coca2l, 'cierre', 11, 1, 0, v_cont_none, 0, 11.00, '[]'::jsonb, v_profile_id),

    -- LINCOLN (en_revision: Mozzarella 8.45% MERMA_ALTA + Champiñón -30 g PESO_NEGATIVO)
    (v_sh_lin_today, v_br_lincoln, v_it_masa, 'cierre', 8, 1, 0, v_cont_none, 0, 8.00, '[]'::jsonb, v_profile_id),
    (v_sh_lin_today, v_br_lincoln, v_it_muzza, 'cierre', 1, 5120, 460, v_cont_muzza, 350, 5230.00, '[{"gross_g":460,"tare_g":350}]'::jsonb, v_profile_id),
    (v_sh_lin_today, v_br_lincoln, v_it_salsa, 'cierre', 0, 3000, 2380, v_cont_salsa, 280, 2100.00, '[{"gross_g":2380,"tare_g":280}]'::jsonb, v_profile_id),
    (v_sh_lin_today, v_br_lincoln, v_it_jamon, 'cierre', 1, 1000, 760, v_cont_sachet, 180, 1580.00, '[{"gross_g":760,"tare_g":180}]'::jsonb, v_profile_id),
    (v_sh_lin_today, v_br_lincoln, v_it_champ, 'cierre', 0, 170, 120, v_cont_champ, 150, -30.00, '[{"gross_g":120,"tare_g":150}]'::jsonb, v_profile_id),
    (v_sh_lin_today, v_br_lincoln, v_it_coca2l, 'cierre', 9, 1, 0, v_cont_none, 0, 9.00, '[]'::jsonb, v_profile_id),

    -- HUPER (en_revision: Jamón 9.20% MERMA_ALTA)
    (v_sh_hup_today, v_br_huper, v_it_masa, 'cierre', 10, 1, 0, v_cont_none, 0, 10.00, '[]'::jsonb, v_profile_id),
    (v_sh_hup_today, v_br_huper, v_it_muzza, 'cierre', 1, 5120, 1288, v_cont_muzza, 350, 6058.00, '[{"gross_g":1288,"tare_g":350}]'::jsonb, v_profile_id),
    (v_sh_hup_today, v_br_huper, v_it_salsa, 'cierre', 0, 3000, 2480, v_cont_salsa, 280, 2200.00, '[{"gross_g":2480,"tare_g":280}]'::jsonb, v_profile_id),
    (v_sh_hup_today, v_br_huper, v_it_jamon, 'cierre', 1, 1000, 404, v_cont_sachet, 180, 1224.00, '[{"gross_g":404,"tare_g":180}]'::jsonb, v_profile_id),
    (v_sh_hup_today, v_br_huper, v_it_champ, 'cierre', 4, 170, 0, v_cont_champ, 150, 680.00, '[]'::jsonb, v_profile_id),
    (v_sh_hup_today, v_br_huper, v_it_coca2l, 'cierre', 9, 1, 0, v_cont_none, 0, 9.00, '[]'::jsonb, v_profile_id)
  ON CONFLICT (shift_id, item_id, stage) DO UPDATE
    SET whole_units = EXCLUDED.whole_units,
        net_qty_calculated = EXCLUDED.net_qty_calculated,
        weighings_json = EXCLUDED.weighings_json,
        updated_at = NOW();

  -- ==========================================================================
  -- 5. VENTAS IZI DE HOY (shift_sales)
  -- ==========================================================================
  INSERT INTO public.shift_sales (shift_id, branch_id, recipe_id, qty_sold, source)
  VALUES
    -- PANA
    (v_sh_pan_today, v_br_pana, v_rec_fam_muzza, 22, 'izi_report'),
    (v_sh_pan_today, v_br_pana, v_rec_med_muzza, 12, 'izi_report'),
    (v_sh_pan_today, v_br_pana, v_rec_fam_jamon, 14, 'izi_report'),
    -- QUILLA
    (v_sh_qui_today, v_br_quilla, v_rec_fam_muzza, 18, 'izi_report'),
    (v_sh_qui_today, v_br_quilla, v_rec_med_muzza, 10, 'izi_report'),
    (v_sh_qui_today, v_br_quilla, v_rec_fam_jamon, 10, 'izi_report'),
    -- PACHA
    (v_sh_pac_today, v_br_pacha, v_rec_fam_muzza, 20, 'izi_report'),
    (v_sh_pac_today, v_br_pacha, v_rec_med_muzza, 8, 'izi_report'),
    (v_sh_pac_today, v_br_pacha, v_rec_fam_jamon, 12, 'izi_report'),
    -- LINCOLN
    (v_sh_lin_today, v_br_lincoln, v_rec_fam_muzza, 20, 'izi_report'),
    (v_sh_lin_today, v_br_lincoln, v_rec_med_muzza, 10, 'izi_report'),
    (v_sh_lin_today, v_br_lincoln, v_rec_fam_jamon, 12, 'izi_report'),
    -- HUPER
    (v_sh_hup_today, v_br_huper, v_rec_fam_muzza, 18, 'izi_report'),
    (v_sh_hup_today, v_br_huper, v_rec_med_muzza, 10, 'izi_report'),
    (v_sh_hup_today, v_br_huper, v_rec_fam_jamon, 15, 'izi_report')
  ON CONFLICT (shift_id, recipe_id) DO UPDATE
    SET qty_sold = EXCLUDED.qty_sold;

  -- ==========================================================================
  -- 6. AUDITORÍAS IA DE HOY (3 APROBADAS + 2 EN_REVISION)
  -- ==========================================================================

  -- PANA: APROBADO (merma máxima 1.20%)
  INSERT INTO public.ai_audits (
    shift_id, branch_id, model_used, prompt_version, python_metrics_json,
    ai_verdict, anomalies_json, ai_summary, human_status, reviewed_by, human_comment, reviewed_at
  )
  VALUES (
    v_sh_pan_today,
    v_br_pana,
    'gemini-3.6-flash',
    'v1.1',
    jsonb_build_object(
      'has_critical_anomaly', false,
      'max_merma_pct', 1.20,
      'negative_net_items', '[]'::jsonb,
      'items_audit', jsonb_build_array(
        jsonb_build_object('item_id', v_it_masa, 'item_code', 'MASA_G', 'item_name', 'Masa grande', 'plana', 2, 'base_unit', 'unidad', 'inicio_hoy', 54, 'fin_hoy', 12, 'consumo_real', 42, 'consumo_teorico', 42, 'variacion_qty', 0, 'merma_pct', 0.0, 'python_flag', 'OK'),
        jsonb_build_object('item_id', v_it_muzza, 'item_code', 'QUESO_MUZZA', 'item_name', 'Queso Mozzarella', 'plana', 2, 'base_unit', 'g', 'inicio_hoy', 15360, 'fin_hoy', 5159, 'consumo_real', 10201, 'consumo_teorico', 10080, 'variacion_qty', 121, 'merma_pct', 1.20, 'python_flag', 'OK'),
        jsonb_build_object('item_id', v_it_jamon, 'item_code', 'JAMON', 'item_name', 'Jamón', 'plana', 1, 'base_unit', 'g', 'inicio_hoy', 4000, 'fin_hoy', 1172, 'consumo_real', 2828, 'consumo_teorico', 2800, 'variacion_qty', 28, 'merma_pct', 1.00, 'python_flag', 'OK')
      )
    ),
    'APROBADO',
    '[]'::jsonb,
    'Hecho verificado (Python): todos los insumos de QUEEN PANA cerraron dentro del umbral de 8.0% (merma máxima 1.20% en Queso Mozzarella). Sin desviaciones críticas.',
    'APROBADO',
    v_profile_id,
    'Cierre validado y aprobado por Gerencia.',
    NOW() - INTERVAL '30 minutes'
  )
  RETURNING id INTO v_audit_pan;

  -- QUILLA: APROBADO (merma máxima 2.10%)
  INSERT INTO public.ai_audits (
    shift_id, branch_id, model_used, prompt_version, python_metrics_json,
    ai_verdict, anomalies_json, ai_summary, human_status, reviewed_by, human_comment, reviewed_at
  )
  VALUES (
    v_sh_qui_today,
    v_br_quilla,
    'gemini-3.6-flash',
    'v1.1',
    jsonb_build_object(
      'has_critical_anomaly', false,
      'max_merma_pct', 2.10,
      'negative_net_items', '[]'::jsonb,
      'items_audit', jsonb_build_array(
        jsonb_build_object('item_id', v_it_masa, 'item_code', 'MASA_G', 'item_name', 'Masa grande', 'plana', 2, 'base_unit', 'unidad', 'inicio_hoy', 42, 'fin_hoy', 9, 'consumo_real', 33, 'consumo_teorico', 33, 'variacion_qty', 0, 'merma_pct', 0.0, 'python_flag', 'OK'),
        jsonb_build_object('item_id', v_it_muzza, 'item_code', 'QUESO_MUZZA', 'item_name', 'Queso Mozzarella', 'plana', 2, 'base_unit', 'g', 'inicio_hoy', 15360, 'fin_hoy', 7274, 'consumo_real', 8086, 'consumo_teorico', 7920, 'variacion_qty', 166, 'merma_pct', 2.10, 'python_flag', 'OK'),
        jsonb_build_object('item_id', v_it_jamon, 'item_code', 'JAMON', 'item_name', 'Jamón', 'plana', 1, 'base_unit', 'g', 'inicio_hoy', 3500, 'fin_hoy', 1470, 'consumo_real', 2030, 'consumo_teorico', 2000, 'variacion_qty', 30, 'merma_pct', 1.50, 'python_flag', 'OK')
      )
    ),
    'APROBADO',
    '[]'::jsonb,
    'Hecho verificado (Python): el cierre de QUEEN QUILLA se encuentra dentro de tolerancia operativa (merma máxima 2.10% en Queso Mozzarella y 1.50% en Jamón).',
    'APROBADO',
    v_profile_id,
    'Conciliación aprobada sin observaciones.',
    NOW() - INTERVAL '25 minutes'
  )
  RETURNING id INTO v_audit_qui;

  -- PACHA: APROBADO (merma máxima 0.90%)
  INSERT INTO public.ai_audits (
    shift_id, branch_id, model_used, prompt_version, python_metrics_json,
    ai_verdict, anomalies_json, ai_summary, human_status, reviewed_by, human_comment, reviewed_at
  )
  VALUES (
    v_sh_pac_today,
    v_br_pacha,
    'gemini-3.6-flash',
    'v1.1',
    jsonb_build_object(
      'has_critical_anomaly', false,
      'max_merma_pct', 0.90,
      'negative_net_items', '[]'::jsonb,
      'items_audit', jsonb_build_array(
        jsonb_build_object('item_id', v_it_masa, 'item_code', 'MASA_G', 'item_name', 'Masa grande', 'plana', 2, 'base_unit', 'unidad', 'inicio_hoy', 46, 'fin_hoy', 10, 'consumo_real', 36, 'consumo_teorico', 36, 'variacion_qty', 0, 'merma_pct', 0.0, 'python_flag', 'OK'),
        jsonb_build_object('item_id', v_it_muzza, 'item_code', 'QUESO_MUZZA', 'item_name', 'Queso Mozzarella', 'plana', 2, 'base_unit', 'g', 'inicio_hoy', 15360, 'fin_hoy', 6642, 'consumo_real', 8718, 'consumo_teorico', 8640, 'variacion_qty', 78, 'merma_pct', 0.90, 'python_flag', 'OK'),
        jsonb_build_object('item_id', v_it_jamon, 'item_code', 'JAMON', 'item_name', 'Jamón', 'plana', 1, 'base_unit', 'g', 'inicio_hoy', 4000, 'fin_hoy', 1584, 'consumo_real', 2416, 'consumo_teorico', 2400, 'variacion_qty', 16, 'merma_pct', 0.67, 'python_flag', 'OK')
      )
    ),
    'APROBADO',
    '[]'::jsonb,
    'Hecho verificado (Python): QUEEN PACHA presenta desviación mínima en las tres planas (merma máxima 0.90% en Queso Mozzarella). Operación conforme.',
    'APROBADO',
    v_profile_id,
    'Aprobado en control diario.',
    NOW() - INTERVAL '18 minutes'
  )
  RETURNING id INTO v_audit_pac;

  -- LINCOLN: EN_REVISION (Mozzarella 8.45% MERMA_ALTA + Champiñón -30 g PESO_NEGATIVO)
  INSERT INTO public.ai_audits (
    shift_id, branch_id, model_used, prompt_version, python_metrics_json,
    ai_verdict, anomalies_json, ai_summary, human_status
  )
  VALUES (
    v_sh_lin_today,
    v_br_lincoln,
    'gemini-3.6-flash',
    'v1.1',
    jsonb_build_object(
      'has_critical_anomaly', true,
      'max_merma_pct', 8.45,
      'negative_net_items', jsonb_build_array('CHAMPINON'),
      'items_audit', jsonb_build_array(
        jsonb_build_object('item_id', v_it_masa, 'item_code', 'MASA_G', 'item_name', 'Masa grande', 'plana', 2, 'base_unit', 'unidad', 'inicio_hoy', 45, 'fin_hoy', 8, 'consumo_real', 37, 'consumo_teorico', 37, 'variacion_qty', 0, 'merma_pct', 0.0, 'python_flag', 'OK'),
        jsonb_build_object('item_id', v_it_muzza, 'item_code', 'QUESO_MUZZA', 'item_name', 'Queso Mozzarella', 'plana', 2, 'base_unit', 'g', 'inicio_hoy', 14860, 'fin_hoy', 5230, 'consumo_real', 9630, 'consumo_teorico', 8880, 'variacion_qty', 750, 'merma_pct', 8.45, 'python_flag', 'MERMA_ALTA'),
        jsonb_build_object('item_id', v_it_jamon, 'item_code', 'JAMON', 'item_name', 'Jamón', 'plana', 1, 'base_unit', 'g', 'inicio_hoy', 4000, 'fin_hoy', 1580, 'consumo_real', 2420, 'consumo_teorico', 2400, 'variacion_qty', 20, 'merma_pct', 0.83, 'python_flag', 'OK'),
        jsonb_build_object('item_id', v_it_champ, 'item_code', 'CHAMPINON', 'item_name', 'Champiñón', 'plana', 1, 'base_unit', 'g', 'inicio_hoy', 1360, 'fin_hoy', -30, 'consumo_real', 1390, 'consumo_teorico', 0, 'variacion_qty', 1390, 'merma_pct', NULL, 'python_flag', 'PESO_NEGATIVO')
      )
    ),
    'EN_REVISION',
    jsonb_build_array(
      jsonb_build_object(
        'severity', 'alta',
        'code', 'PESO_NEGATIVO',
        'item_code', 'CHAMPINON',
        'item_name', 'Champiñón',
        'plana', 1,
        'title', 'PESO_NEGATIVO en Champiñón',
        'detail', 'Hecho verificado (Python): fin_hoy = -30.0 g (bruto 120 g menor a tara de 150 g). Hipótesis operativa: se aplicó tara de tupper en un pesaje realizado en bolsa o sin envase.',
        'recommended_action', 'Verificar envase real usado en el conteo de cierre de Champiñón.'
      ),
      jsonb_build_object(
        'severity', 'alta',
        'code', 'MERMA_ALTA',
        'item_code', 'QUESO_MUZZA',
        'item_name', 'Queso Mozzarella',
        'plana', 2,
        'title', 'MERMA_ALTA en Queso Mozzarella',
        'detail', 'Hecho verificado (Python): consumo_real=9,630 g frente a consumo_teorico=8,880 g (+8.45%, umbral 8.0%). Hipótesis operativa: porcionamiento excedente en pizzas familiares o diferencia de 500 g reportada en recepción.',
        'recommended_action', 'Revisar calibración de tazas de porcionamiento y confirmar recepción del despacho matutino.'
      )
    ),
    'Se requiere revisión de Gerencia en QUEEN LINCOLN: Queso Mozzarella presenta merma de 8.45% (umbral 8.0%) y Champiñón registra saldo neto negativo (-30 g) por tara mayor al peso bruto.',
    'PENDIENTE'
  )
  RETURNING id INTO v_audit_lin;

  -- HUPER: EN_REVISION (Jamón 9.20% MERMA_ALTA)
  INSERT INTO public.ai_audits (
    shift_id, branch_id, model_used, prompt_version, python_metrics_json,
    ai_verdict, anomalies_json, ai_summary, human_status
  )
  VALUES (
    v_sh_hup_today,
    v_br_huper,
    'gemini-3.6-flash',
    'v1.1',
    jsonb_build_object(
      'has_critical_anomaly', true,
      'max_merma_pct', 9.20,
      'negative_net_items', '[]'::jsonb,
      'items_audit', jsonb_build_array(
        jsonb_build_object('item_id', v_it_masa, 'item_code', 'MASA_G', 'item_name', 'Masa grande', 'plana', 2, 'base_unit', 'unidad', 'inicio_hoy', 48, 'fin_hoy', 10, 'consumo_real', 38, 'consumo_teorico', 38, 'variacion_qty', 0, 'merma_pct', 0.0, 'python_flag', 'OK'),
        jsonb_build_object('item_id', v_it_muzza, 'item_code', 'QUESO_MUZZA', 'item_name', 'Queso Mozzarella', 'plana', 2, 'base_unit', 'g', 'inicio_hoy', 15360, 'fin_hoy', 6058, 'consumo_real', 9302, 'consumo_teorico', 9120, 'variacion_qty', 182, 'merma_pct', 2.00, 'python_flag', 'OK'),
        jsonb_build_object('item_id', v_it_jamon, 'item_code', 'JAMON', 'item_name', 'Jamón', 'plana', 1, 'base_unit', 'g', 'inicio_hoy', 4500, 'fin_hoy', 1224, 'consumo_real', 3276, 'consumo_teorico', 3000, 'variacion_qty', 276, 'merma_pct', 9.20, 'python_flag', 'MERMA_ALTA')
      )
    ),
    'EN_REVISION',
    jsonb_build_array(
      jsonb_build_object(
        'severity', 'alta',
        'code', 'MERMA_ALTA',
        'item_code', 'JAMON',
        'item_name', 'Jamón',
        'plana', 1,
        'title', 'MERMA_ALTA en Jamón',
        'detail', 'Hecho verificado (Python): consumo_real=3,276 g frente a consumo_teorico=3,000 g (+9.20%, umbral 8.0%). Hipótesis operativa: tupper adicional no pesado al cierre, porcionamiento superior a 200 g por pizza familiar o venta sin registrar en IZI.',
        'recommended_action', 'Verificar sachets cerrados y pesaje de tupper de Jamón en cámara fría junto con el reporte de ventas IZI.'
      )
    ),
    'Se requiere revisión de Gerencia en QUEEN HUPER: Jamón registra merma de 9.20% (+276 g sobre teórico, umbral 8.0%). Masa grande y Queso Mozzarella (2.00%) operan dentro de tolerancia.',
    'PENDIENTE'
  )
  RETURNING id INTO v_audit_hup;

  -- ==========================================================================
  -- 7. BITÁCORA DE AUTOMATIZACIÓN HITL (LINCOLN y HUPER)
  -- ==========================================================================
  INSERT INTO public.automation_logs (shift_id, audit_id, channel, http_status, payload_json, response_text, status)
  VALUES
    (
      v_sh_lin_today,
      v_audit_lin,
      'apps_script_gmail',
      200,
      jsonb_build_object('branch_code', 'LINCOLN', 'shift_date', v_today, 'ai_verdict', 'EN_REVISION'),
      '{"ok":true,"status":"draft_created","draft_id":"demo_draft_lincoln"}',
      'ok'
    ),
    (
      v_sh_hup_today,
      v_audit_hup,
      'apps_script_gmail',
      200,
      jsonb_build_object('branch_code', 'HUPER', 'shift_date', v_today, 'ai_verdict', 'EN_REVISION'),
      '{"ok":true,"status":"draft_created","draft_id":"demo_draft_huper"}',
      'ok'
    );
END $$;
