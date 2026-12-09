import { renderBrandLogo } from '../components/BrandLogo.js';
import { showToast } from '../components/Toast.js';
import { icons } from '../lib/icons.js';
import {
  hasPendingLocalSync,
  loadLocalShiftCounts,
  saveLocalItemCount,
  subscribeNetworkStatus,
  syncShiftCountsToSupabase,
} from '../lib/offlineQueue.js';
import { getAccessToken } from '../lib/supabaseClient.js';
import { calculateNetQty, formatNetFormula } from '../lib/tareCalculator.js';
import {
  escapeHtml,
  formatBoliviaDisplayDate,
  formatNumber,
  formatQty,
  getBoliviaDateISO,
  getOrCreateTodayShift,
} from '../lib/utils.js';

const TARE_CHIP_PRESETS = [0, 160, 280, 350];
const TARE_CHIPS = [
  { value: '0', label: '0g' },
  { value: '160', label: '160g' },
  { value: '280', label: '280g' },
  { value: '350', label: '350g' },
  { value: 'manual', label: 'Manual' },
];

function isCountUnitItem(item) {
  return ['unidad', 'porcion'].includes(String(item?.base_unit || '').toLowerCase());
}

function isShiftEditable(status) {
  return ['abierto', 'despacho_recibido', 'pre_inventario'].includes(String(status || ''));
}

function getShiftStatusBadge(status) {
  const map = {
    abierto: { label: 'Turno Abierto', cls: 'bg-success text-on-success' },
    despacho_recibido: { label: 'Despacho Recibido', cls: 'bg-success text-on-success' },
    pre_inventario: { label: 'Pre-inventario', cls: 'bg-primary text-on-primary' },
    cerrado: { label: 'Turno Cerrado', cls: 'bg-surface-container-high border border-outline text-on-surface' },
    en_revision: { label: 'En Revisión IA', cls: 'bg-error text-on-error' },
    aprobado: { label: 'Aprobado', cls: 'bg-success text-on-success' },
  };
  return map[status] || { label: String(status || 'Abierto'), cls: 'bg-surface-container text-on-surface' };
}

function formatGroupLabel(groupName) {
  return String(groupName || 'General').replace(/\bVACIAS\b/g, 'VACÍAS');
}

/**
 * Monta la vista Mobile-First de Sucursal / Cocina.
 * @param {HTMLElement} root
 * @param {{
 *   supabase: import('@supabase/supabase-js').SupabaseClient,
 *   profile: Record<string, any>,
 *   branches: Array<Record<string, any>>,
 *   onSignOut: () => Promise<void> | void
 * }} props
 * @returns {() => void}
 */
export function mountKitchenInventoryPage(root, { supabase, profile, branches, onSignOut, renderAdminSwitch }) {
  const defaultAdminBranch =
    branches.find((b) => b.code === 'SKY') || branches[0] || null;

  const state = {
    activeBranchId: profile.branch_id || defaultAdminBranch?.id || '',
    mainTab: 'cierre', // 'llegada' | 'cierre'
    subTab: 'plana-1', // 'plana-1' | 'plana-2' | 'plana-3'
    searchQuery: '',
    filterMode: 'all', // 'all' | 'pending' | 'alert'
    loading: true,
    preSaving: false,
    reopening: false,
    error: '',
    online: typeof navigator !== 'undefined' ? navigator.onLine : true,
    syncState: 'synced', // 'synced' | 'offline' | 'syncing' | 'error'
    shift: null,
    items: [],
    containers: [],
    recipes: [],
    balanceByItem: {},
    dispatches: [],
    dispatchItems: [],
    salesByRecipe: {},
    countsByItem: {}, // { [itemId]: { wholeUnits, unitWeight, weighings: [{ gross_g, tare_g, container_id }], notes } }
    diffModalItemId: null, // dispatch_item.id en edicion de diferencia
    showIziModal: false,
    auditLoading: false,
    auditResult: null,
    latestAudit: null,
  };

  let destroyed = false;
  let syncTimer = null;

  function activeBranch() {
    return branches.find((b) => b.id === state.activeBranchId) || null;
  }

  function containerById(containerId) {
    return state.containers.find((c) => c.id === containerId) || null;
  }

  function effectiveUnitWeight(item, draft) {
    return isCountUnitItem(item) ? 1 : Number(draft.unitWeight || 0);
  }

  function buildCountPayloadEntry(item) {
    const draft = state.countsByItem[item.id] || {
      wholeUnits: 0,
      unitWeight: 0,
      weighings: [],
      notes: '',
    };
    const unitItem = isCountUnitItem(item);
    const weighings = unitItem
      ? []
      : (draft.weighings || []).map((w) => ({
          gross_g: Number(w.gross_g || 0),
          tare_g: Number(w.tare_g || 0),
          container_id: w.container_id || null,
        }));
    const unitWeight = effectiveUnitWeight(item, draft);
    const calc = calculateNetQty(draft.wholeUnits, unitWeight, weighings);
    const primaryWeighing = weighings[0] || { gross_g: 0, tare_g: 0, container_id: item.default_container_id || null };
    const totalGross = weighings.reduce((acc, w) => acc + Number(w.gross_g || 0), 0);

    return {
      itemId: item.id,
      wholeUnits: Number(draft.wholeUnits || 0),
      unitWeightSnapshot: unitWeight,
      weighings,
      primaryContainerId: primaryWeighing.container_id || item.default_container_id || null,
      primaryTareGrams: Number(primaryWeighing.tare_g || 0),
      totalGrossGrams: Math.round(totalGross * 100) / 100,
      netQtyCalculated: calc.netQty,
      notes: draft.notes || null,
      calc,
    };
  }

  function persistItemLocally(item, pendingSync = true) {
    if (!state.shift) return;
    const entry = buildCountPayloadEntry(item);
    saveLocalItemCount(state.shift.id, item.id, {
      ...entry,
      pendingSync,
    });
  }

  async function flushPendingCounts(stageOverride = null) {
    if (!state.shift || !state.online || !isShiftEditable(state.shift.status)) {
      return;
    }
    const localMap = loadLocalShiftCounts(state.shift.id);
    const pendingIds = Object.keys(localMap).filter((id) => localMap[id]?.pendingSync);
    const targetStage = stageOverride || (state.shift.status === 'cerrado' ? 'cierre' : 'pre_inventario');

    const entries = stageOverride
      ? state.items.map((item) => buildCountPayloadEntry(item))
      : state.items
          .filter((item) => pendingIds.includes(item.id))
          .map((item) => buildCountPayloadEntry(item));

    if (entries.length === 0) {
      state.syncState = state.online ? 'synced' : 'offline';
      updateSyncBadgeDOM();
      return;
    }

    state.syncState = 'syncing';
    updateSyncBadgeDOM();

    try {
      await syncShiftCountsToSupabase(supabase, {
        shiftId: state.shift.id,
        branchId: state.shift.branch_id,
        stage: targetStage,
        userId: profile.id,
        entries,
      });
      state.syncState = 'synced';
    } catch {
      state.syncState = 'error';
    }
    updateSyncBadgeDOM();
  }

  function scheduleAutosync(item) {
    persistItemLocally(item, true);
    if (!state.online) {
      state.syncState = 'offline';
      updateSyncBadgeDOM();
      return;
    }
    if (syncTimer) clearTimeout(syncTimer);
    syncTimer = setTimeout(() => {
      flushPendingCounts();
    }, 900);
  }

  function updateSyncBadgeDOM() {
    const badgeEl = root.querySelector('#sync-badge');
    if (!badgeEl) return;

    if (!state.online || state.syncState === 'offline') {
      badgeEl.className =
        'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-error text-on-error font-label text-xs';
      badgeEl.innerHTML = `${icons.cloudOff('w-3.5 h-3.5')}<span>Guardado local (Sin red)</span>`;
      return;
    }

    if (state.syncState === 'syncing') {
      badgeEl.className =
        'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-surface-container border border-primary font-label text-xs text-primary';
      badgeEl.innerHTML = `${icons.refresh('w-3.5 h-3.5 animate-spin')}<span>Sincronizando...</span>`;
      return;
    }

    if (state.syncState === 'error') {
      badgeEl.className =
        'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-error text-on-error font-label text-xs';
      badgeEl.innerHTML = `${icons.alertTriangle('w-3.5 h-3.5')}<span>Pendiente sincronizar</span>`;
      return;
    }

    badgeEl.className =
      'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-surface-container border border-outline-variant font-label text-xs text-on-surface';
    badgeEl.innerHTML = `<span class="text-primary">${icons.cloudCheck('w-3.5 h-3.5')}</span><span>Sincronizado</span>`;
  }

  async function loadShiftData() {
    if (!state.activeBranchId) {
      state.loading = false;
      state.error = 'No hay una sucursal asignada para operar.';
      render();
      return;
    }

    state.loading = true;
    state.error = '';
    render();

    try {
      const shift = await getOrCreateTodayShift(supabase, state.activeBranchId, profile.id);
      if (destroyed) return;
      state.shift = shift;

      const [
        { data: balanceRows, error: balErr },
        { data: itemsRows, error: itemsErr },
        { data: containersRows, error: contErr },
        { data: recipesRows, error: recErr },
        { data: dispatchesRows, error: dispErr },
        { data: countsRows, error: cntErr },
        { data: salesRows, error: salesErr },
        { data: auditRows, error: auditErr },
      ] = await Promise.all([
        supabase.rpc('fn_get_shift_balance', { p_shift_id: shift.id }),
        supabase
          .from('items')
          .select('*')
          .eq('active', true)
          .order('plana', { ascending: true })
          .order('paper_sort_order', { ascending: true }),
        supabase.from('containers').select('*').eq('active', true).order('name', { ascending: true }),
        supabase
          .from('recipes')
          .select('*')
          .eq('active', true)
          .order('izi_product_name', { ascending: true }),
        supabase.from('dispatches').select('*').eq('shift_id', shift.id).order('sent_at', { ascending: false }),
        supabase.from('inventory_counts').select('*').eq('shift_id', shift.id),
        supabase.from('shift_sales').select('*').eq('shift_id', shift.id),
        supabase
          .from('ai_audits')
          .select('*')
          .eq('shift_id', shift.id)
          .order('created_at', { ascending: false })
          .limit(1),
      ]);

      if (destroyed) return;

      if (balErr) throw balErr;
      if (itemsErr) throw itemsErr;
      if (contErr) throw contErr;
      if (recErr) throw recErr;
      if (dispErr) throw dispErr;
      if (cntErr) throw cntErr;
      if (salesErr) throw salesErr;
      if (auditErr) throw auditErr;

      const dispatchIds = (dispatchesRows || []).map((d) => d.id);
      let dispatchItemsRows = [];
      if (dispatchIds.length > 0) {
        const { data: diData, error: diErr } = await supabase
          .from('dispatch_items')
          .select('*')
          .in('dispatch_id', dispatchIds);
        if (diErr) throw diErr;
        dispatchItemsRows = diData || [];
      }

      if (destroyed) return;

      state.items = itemsRows || [];
      state.containers = containersRows || [];
      state.recipes = recipesRows || [];
      state.dispatches = dispatchesRows || [];
      state.dispatchItems = dispatchItemsRows;
      state.latestAudit = auditRows && auditRows[0] ? auditRows[0] : null;

      const balMap = {};
      for (const row of balanceRows || []) {
        balMap[row.item_id] = row;
      }
      state.balanceByItem = balMap;

      const salesMap = {};
      for (const s of salesRows || []) {
        salesMap[s.recipe_id] = Number(s.qty_sold || 0);
      }
      state.salesByRecipe = salesMap;

      // Precarga: cierre > pre_inventario > valores por defecto del catalogo
      const cierreMap = {};
      const preMap = {};
      for (const c of countsRows || []) {
        if (c.stage === 'cierre') cierreMap[c.item_id] = c;
        if (c.stage === 'pre_inventario') preMap[c.item_id] = c;
      }

      const localMap = loadLocalShiftCounts(shift.id);
      const countsState = {};

      for (const item of state.items) {
        const defaultContainer = state.containers.find((c) => c.id === item.default_container_id) || state.containers[0] || null;
        const defaultUnitWeight =
          Number(defaultContainer?.net_unit_weight_grams || 0) > 0
            ? Number(defaultContainer.net_unit_weight_grams)
            : 1;
        const defaultTare = Number(defaultContainer?.tare_grams || 0);

        const localEntry = localMap[item.id];
        const savedRow = cierreMap[item.id] || preMap[item.id];

        if (localEntry && localEntry.pendingSync) {
          const localUnitWeight =
            Number(localEntry.unitWeightSnapshot || 0) > 1
              ? Number(localEntry.unitWeightSnapshot)
              : defaultUnitWeight;
          const localWhole = Number(localEntry.wholeUnits || 0);
          const localHasWeighing =
            Array.isArray(localEntry.weighings) &&
            localEntry.weighings.some((w) => Number(w.gross_g || 0) > 0);
          countsState[item.id] = {
            wholeUnits: localWhole,
            unitWeight: localUnitWeight,
            weighings:
              localWhole > 0 || localHasWeighing
                ? localEntry.weighings
                : [{ gross_g: 0, tare_g: 0, container_id: null }],
            notes: localEntry.notes || '',
          };
        } else if (savedRow) {
          const savedWhole = Number(savedRow.whole_units || 0);
          const rawSavedWeighings =
            Array.isArray(savedRow.weighings_json) && savedRow.weighings_json.length > 0
              ? savedRow.weighings_json.map((w) => ({
                  gross_g: Number(w.gross_g ?? w.gross_weight_grams ?? 0),
                  tare_g: Number(w.tare_g ?? w.tare_grams ?? savedRow.tare_snapshot_grams ?? 0),
                  container_id: w.container_id || savedRow.container_id || null,
                }))
              : [
                  {
                    gross_g: Number(savedRow.gross_weight_grams || 0),
                    tare_g: Number(savedRow.tare_snapshot_grams ?? 0),
                    container_id: savedRow.container_id || null,
                  },
                ];
          const savedHasWeighing = rawSavedWeighings.some((w) => Number(w.gross_g || 0) > 0);
          const savedWeighings =
            savedWhole > 0 || savedHasWeighing
              ? rawSavedWeighings
              : [{ gross_g: 0, tare_g: 0, container_id: null }];
          const savedUnitWeight =
            Number(savedRow.unit_weight_snapshot || 0) > 1
              ? Number(savedRow.unit_weight_snapshot)
              : defaultUnitWeight;

          countsState[item.id] = {
            wholeUnits: savedWhole,
            unitWeight: savedUnitWeight,
            weighings: savedWeighings,
            notes: savedRow.notes || '',
          };
        } else {
          countsState[item.id] = {
            wholeUnits: 0,
            unitWeight: defaultUnitWeight,
            weighings: [
              {
                gross_g: 0,
                tare_g: 0,
                container_id: null,
              },
            ],
            notes: '',
          };
        }
      }

      state.countsByItem = countsState;
      state.syncState = !state.online
        ? 'offline'
        : hasPendingLocalSync(shift.id)
        ? 'syncing'
        : 'synced';
      state.loading = false;
      render();

      if (state.online && hasPendingLocalSync(shift.id) && isShiftEditable(shift.status)) {
        await flushPendingCounts();
      }
    } catch (err) {
      if (destroyed) return;
      state.loading = false;
      state.error = err?.message || 'Error al cargar los datos de inventario desde Supabase.';
      render();
    }
  }

  function isItemCounted(item) {
    const draft = state.countsByItem[item.id];
    if (!draft) return false;
    if (Number(draft.wholeUnits || 0) > 0) return true;
    if (isCountUnitItem(item)) return false;
    return (draft.weighings || []).some((w) => Number(w.gross_g || 0) > 0);
  }

  function getItemCalcState(item) {
    const draft = state.countsByItem[item.id] || {
      wholeUnits: 0,
      unitWeight: 1,
      weighings: [{ gross_g: 0, tare_g: 0, container_id: null }],
      notes: '',
    };
    const weighings = isCountUnitItem(item) ? [] : draft.weighings || [];
    const calc = calculateNetQty(draft.wholeUnits, effectiveUnitWeight(item, draft), weighings);
    const hasNeg = calc.hasNegativeTareError || calc.netQty < 0;
    const counted = isItemCounted(item);
    return { draft, weighings, calc, hasNeg, counted };
  }

  function computeProgressStats(planaFilter = null) {
    const subset =
      planaFilter === null
        ? state.items
        : state.items.filter((it) => Number(it.plana) === planaFilter);
    let counted = 0;
    let pending = 0;
    let alert = 0;
    for (const item of subset) {
      const { hasNeg, counted: isCounted } = getItemCalcState(item);
      if (hasNeg) alert += 1;
      if (isCounted) counted += 1;
      else pending += 1;
    }
    const total = subset.length;
    const pct = total > 0 ? Math.round((counted / total) * 100) : 0;
    return { total, counted, pending, alert, pct };
  }

  function currentPlanaNumber() {
    if (state.subTab === 'plana-2') return 2;
    if (state.subTab === 'plana-3') return 3;
    return 1;
  }

  function renderLlegadaPanel() {
    const itemsById = Object.fromEntries(state.items.map((it) => [it.id, it]));
    const rows = state.dispatchItems;

    if (rows.length === 0) {
      const balancePreview = state.items
        .slice(0, 6)
        .map((item) => {
          const bal = state.balanceByItem[item.id] || {};
          return `
            <article class="bg-surface-container border border-outline-variant rounded-md p-gutter-md flex flex-col gap-gutter-sm">
              <div class="flex items-center justify-between gap-gutter-sm">
                <h3 class="font-title text-title-md text-on-surface">${escapeHtml(item.name)}</h3>
                <span class="px-2 py-0.5 rounded-sm bg-surface-container-high border border-outline-variant font-label text-label-sm text-on-surface-variant">Sin despacho hoy</span>
              </div>
              <div class="grid grid-cols-3 gap-gutter-sm bg-surface-container-high border border-outline-variant rounded p-gutter-sm text-center tabular-nums">
                <div class="flex flex-col">
                  <span class="font-label text-label-sm text-on-surface-variant">Ayer</span>
                  <span class="font-label text-label-lg text-on-surface">${escapeHtml(formatQty(bal.fin_ayer ?? 0, item.base_unit))}</span>
                </div>
                <div class="flex flex-col">
                  <span class="font-label text-label-sm text-on-surface-variant">Despacho</span>
                  <span class="font-label text-label-lg text-on-surface">+${escapeHtml(formatQty(bal.despacho_hoy ?? 0, item.base_unit))}</span>
                </div>
                <div class="flex flex-col">
                  <span class="font-label text-label-sm text-on-surface-variant">Inicio</span>
                  <span class="font-label text-label-lg text-primary">${escapeHtml(formatQty(bal.inicio_hoy ?? 0, item.base_unit))}</span>
                </div>
              </div>
            </article>
          `;
        })
        .join('');

      return `
        <div class="flex flex-col gap-gutter-md">
          <div class="bg-surface-container border border-outline-variant rounded-md p-gutter-md flex items-start gap-2.5">
            <span class="text-primary mt-0.5">${icons.truck('w-4 h-4')}</span>
            <div class="flex flex-col gap-1">
              <h2 class="font-title text-title-md text-on-surface">Sin despachos registrados hoy</h2>
              <p class="font-body text-body-md text-on-surface-variant">Cuando Almacén Central envíe el despacho de la mañana aparecerá aquí para confirmar o reportar diferencias.</p>
            </div>
          </div>
          <div class="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
            ${balancePreview}
          </div>
        </div>
      `;
    }

    const cards = rows
      .map((di) => {
        const item = itemsById[di.item_id] || { name: 'Insumo', base_unit: '' };
        const bal = state.balanceByItem[di.item_id] || {};
        const hasDiff =
          di.is_checked &&
          di.received_qty !== null &&
          Number(di.received_qty) !== Number(di.sent_qty);

        const statusBadge = !di.is_checked
          ? '<span class="px-2 py-0.5 rounded-sm bg-surface-container-high border border-outline-variant text-on-surface-variant font-label text-label-sm">Pendiente</span>'
          : hasDiff
          ? '<span class="px-2 py-0.5 rounded-sm bg-error text-on-error font-label text-label-sm">Diferencia</span>'
          : '<span class="px-2 py-0.5 rounded-sm bg-success text-on-success font-label text-label-sm">OK</span>';

        const cardBorder = hasDiff ? 'border-error' : 'border-outline-variant';
        const isEditingDiff = state.diffModalItemId === di.id;
        const confirmBtnCls = di.is_checked && !hasDiff
          ? 'bg-success text-on-success'
          : 'bg-surface-container-high border border-outline text-on-surface hover:border-primary';

        return `
          <article class="bg-surface-container border ${cardBorder} rounded-md p-gutter-md flex flex-col gap-gutter-sm">
            <div class="flex items-center justify-between gap-gutter-sm">
              <h3 class="font-title text-title-md text-on-surface">${escapeHtml(item.name)}</h3>
              ${statusBadge}
            </div>
            <div class="grid grid-cols-3 gap-gutter-sm bg-surface-container-high border border-outline-variant rounded p-gutter-sm text-center tabular-nums">
              <div class="flex flex-col">
                <span class="font-label text-label-sm text-on-surface-variant">Ayer</span>
                <span class="font-label text-label-lg text-on-surface">${escapeHtml(formatQty(bal.fin_ayer ?? 0, item.base_unit))}</span>
              </div>
              <div class="flex flex-col">
                <span class="font-label text-label-sm text-on-surface-variant">Despacho</span>
                <span class="font-label text-label-lg text-on-surface">+${escapeHtml(formatQty(di.sent_qty, item.base_unit))}</span>
              </div>
              <div class="flex flex-col">
                <span class="font-label text-label-sm text-on-surface-variant">Inicio</span>
                <span class="font-label text-label-lg text-primary">${escapeHtml(formatQty(bal.inicio_hoy ?? 0, item.base_unit))}</span>
              </div>
            </div>
            ${
              di.diff_note
                ? `<p class="font-body text-body-md text-error">Nota: ${escapeHtml(di.diff_note)} (Recibido: ${escapeHtml(formatQty(di.received_qty, item.base_unit))})</p>`
                : ''
            }
            <div class="grid grid-cols-2 gap-gutter-sm pt-gutter-xs">
              <button type="button" data-confirm-di="${escapeHtml(di.id)}" class="py-2.5 px-3 rounded ${confirmBtnCls} font-label text-label-md inline-flex items-center justify-center gap-1.5 transition-colors duration-state-change">
                ${icons.check('w-4 h-4')}
                <span>${di.is_checked && !hasDiff ? 'Confirmado' : 'Confirmar'}</span>
              </button>
              <button type="button" data-toggle-diff="${escapeHtml(di.id)}" class="py-2.5 px-3 rounded ${hasDiff ? 'bg-error text-on-error' : 'bg-surface-container-high border border-outline-variant text-on-surface-variant hover:text-on-surface'} font-label text-label-md inline-flex items-center justify-center gap-1.5 transition-colors duration-state-change">
                ${icons.alertTriangle('w-4 h-4')}
                <span>Reportar diferencia</span>
              </button>
            </div>
            ${
              isEditingDiff
                ? `
              <form data-diff-form="${escapeHtml(di.id)}" class="mt-2 pt-2 border-t border-outline-variant flex flex-col gap-2">
                <label class="flex flex-col gap-1">
                  <span class="font-label text-label-sm text-on-surface-variant">Cantidad real recibida (${escapeHtml(item.base_unit)})</span>
                  <input type="number" step="0.5" min="0" name="received_qty" value="${escapeHtml(di.received_qty ?? di.sent_qty)}" class="w-full px-3 py-2 rounded bg-surface border border-outline-variant font-body text-body-md text-on-surface tabular-nums focus:outline-none focus:border-primary" required />
                </label>
                <label class="flex flex-col gap-1">
                  <span class="font-label text-label-sm text-on-surface-variant">Observación de diferencia</span>
                  <input type="text" name="diff_note" value="${escapeHtml(di.diff_note || '')}" placeholder="Ej. Llegó 1 bolsa menos o tupper abierto" class="w-full px-3 py-2 rounded bg-surface border border-outline-variant font-body text-body-md text-on-surface focus:outline-none focus:border-primary" required />
                </label>
                <div class="flex justify-end gap-2">
                  <button type="button" data-cancel-diff class="px-3 py-1.5 rounded bg-surface-container-high border border-outline-variant font-label text-label-sm text-on-surface-variant">Cancelar</button>
                  <button type="submit" class="px-3 py-1.5 rounded bg-error text-on-error font-label text-label-sm">Guardar diferencia</button>
                </div>
              </form>
            `
                : ''
            }
          </article>
        `;
      })
      .join('');

    return `
      <div class="flex flex-col gap-gutter-md">
        <div class="flex items-center justify-between">
          <h2 class="font-headline text-title-md text-on-surface">Despacho de Mañana</h2>
          <span class="font-label text-label-sm text-on-surface-variant tabular-nums">${rows.length} ítems</span>
        </div>
        <div class="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
          ${cards}
        </div>
      </div>
    `;
  }

  function renderStatusBadge(hasNeg, counted) {
    if (hasNeg) {
      return '<span class="px-2 py-0.5 rounded-sm bg-error text-on-error font-label text-label-sm shrink-0">Peso &lt; Tara</span>';
    }
    if (counted) {
      return '<span class="px-2 py-0.5 rounded-sm bg-success text-on-success font-label text-label-sm shrink-0">Contado</span>';
    }
    return '<span class="px-2 py-0.5 rounded-sm bg-surface-container-high border border-outline-variant text-on-surface-variant font-label text-label-sm shrink-0">Pendiente</span>';
  }

  function chipClass(active) {
    return active
      ? 'bg-primary text-on-primary border-primary'
      : 'bg-surface-container border-outline-variant text-on-surface-variant hover:text-on-surface hover:border-outline';
  }

  function isChipActive(chipValue, tareG) {
    const tare = Number(tareG || 0);
    if (chipValue === 'manual') {
      return !TARE_CHIP_PRESETS.includes(tare);
    }
    return Number(chipValue) === tare;
  }

  function renderStepper(item, draft, editable, label) {
    const id = escapeHtml(item.id);
    const disabled = editable ? '' : 'disabled';
    const stepAttr = item.allows_fractions ? '0.5' : '1';
    const btnCls =
      'qp-transition qp-press w-11 h-11 min-h-[44px] shrink-0 inline-flex items-center justify-center rounded bg-surface-container-high border border-outline-variant text-on-surface hover:border-primary disabled:opacity-40 disabled:cursor-not-allowed';
    return `
      <div class="flex items-center justify-between gap-2 min-w-0">
        <span class="font-label text-xs text-on-surface-variant min-w-0 leading-snug">${label}</span>
        <div class="inline-flex items-center gap-1.5 shrink-0">
          <button type="button" ${disabled} data-step-dec="${id}" aria-label="Disminuir ${escapeHtml(item.name)}" class="${btnCls}">${icons.minus('w-5 h-5')}</button>
          <input ${disabled} type="number" inputmode="decimal" min="0" step="${stepAttr}" data-item-id="${id}" value="${escapeHtml(draft.wholeUnits)}" aria-label="Cantidad de ${escapeHtml(item.name)}" class="item-whole-units qp-stepper-input w-16 h-11 min-h-[44px] text-center rounded bg-surface border border-outline-variant font-headline text-lg text-on-surface tabular-nums focus:outline-none focus:border-primary disabled:opacity-60" />
          <button type="button" ${disabled} data-step-inc="${id}" aria-label="Aumentar ${escapeHtml(item.name)}" class="${btnCls}">${icons.plus('w-5 h-5')}</button>
        </div>
      </div>
    `;
  }

  function renderCardHeader(item, bal, badgeHtml, netHtml) {
    return `
      <div class="flex items-start justify-between gap-2">
        <div class="min-w-0 flex flex-col gap-0.5">
          <span class="font-label text-[10px] uppercase tracking-wider text-primary truncate">${escapeHtml(formatGroupLabel(item.ui_group || 'General'))}</span>
          <h3 class="font-title text-base font-bold text-on-surface leading-tight truncate">${escapeHtml(item.name)}</h3>
          <p class="font-label text-[11px] text-on-surface-variant tabular-nums truncate">
            Ayer: ${escapeHtml(formatQty(bal.fin_ayer ?? 0, item.base_unit))} · Despacho: ${escapeHtml(formatQty(bal.despacho_hoy ?? 0, item.base_unit))}
          </p>
        </div>
        <div class="flex flex-col items-end gap-1 shrink-0">
          <span class="item-status-badge">${badgeHtml}</span>
          ${netHtml}
        </div>
      </div>
    `;
  }

  function renderUnitCard(item, bal, draft, hasNeg, counted, editable, cardBorder) {
    const unitLabel = item.base_unit === 'porcion' ? 'Porciones' : 'Unidades';
    return `
      <article class="ingredient-card min-w-0 bg-surface-container border border-l-4 ${cardBorder} rounded-lg p-3 flex flex-col gap-3 qp-transition hover:border-outline" data-card-item="${escapeHtml(item.id)}" data-card-kind="unit">
        ${renderCardHeader(item, bal, renderStatusBadge(hasNeg, counted), '')}
        ${renderStepper(item, draft, editable, `${unitLabel} contadas`)}
      </article>
    `;
  }

  function renderWeighedCard(item, bal, draft, weighings, calc, hasNeg, counted, editable, cardBorder) {
    const id = escapeHtml(item.id);
    const netColor = hasNeg ? 'text-error' : counted ? 'text-primary' : 'text-on-surface';

    const rowsHtml = weighings
      .map((w, idx) => {
        const wCalc = calc.breakdown[idx] || { negativeTareError: false };
        const grossCls = wCalc.negativeTareError
          ? 'border-error text-error'
          : 'border-outline-variant text-on-surface';
        const showDelete = weighings.length > 1 && editable;
        const chips = TARE_CHIPS.map((chip) => {
          const active = isChipActive(chip.value, w.tare_g);
          return `<button type="button" ${editable ? '' : 'disabled'} data-tare-chip="${id}" data-w-idx="${idx}" data-tare-value="${chip.value}" aria-pressed="${active}" class="qp-transition qp-press px-2.5 min-h-[32px] rounded border font-label text-[11px] whitespace-nowrap disabled:opacity-40 ${chipClass(active)}">${chip.label}</button>`;
        }).join('');
        return `
          <div class="bg-surface border border-outline-variant rounded p-2 flex flex-col gap-2 min-w-0" data-weighing-row="${idx}">
            <div class="flex items-center justify-between gap-2 min-w-0">
              <span class="font-label text-[11px] text-on-surface-variant">Contenedor ${idx + 1} · tara r\u00e1pida</span>
              ${
                showDelete
                  ? `<button type="button" data-remove-weighing="${id}" data-w-idx="${idx}" aria-label="Quitar contenedor ${idx + 1}" class="qp-transition p-1 rounded border border-outline-variant text-on-surface-variant hover:text-error hover:border-error shrink-0">${icons.trash('w-3.5 h-3.5')}</button>`
                  : ''
              }
            </div>
            <div class="flex flex-wrap items-center gap-1.5" data-tare-chips>${chips}</div>
            <div class="grid grid-cols-2 gap-2">
              <label class="min-w-0 flex flex-col gap-0.5">
                <span class="font-label text-[11px] text-on-surface-variant">Peso bruto (g)</span>
                <input ${editable ? '' : 'disabled'} type="number" inputmode="decimal" step="any" min="0" data-item-id="${id}" data-w-idx="${idx}" value="${escapeHtml(w.gross_g > 0 ? w.gross_g : '')}" placeholder="0" class="w-gross w-full min-w-0 px-2.5 h-10 rounded bg-surface-container border ${grossCls} font-headline text-sm tabular-nums focus:outline-none focus:border-primary" />
              </label>
              <label class="min-w-0 flex flex-col gap-0.5">
                <span class="font-label text-[11px] text-on-surface-variant">Tara envase (g)</span>
                <input ${editable ? '' : 'disabled'} type="number" inputmode="decimal" step="any" min="0" data-item-id="${id}" data-w-idx="${idx}" value="${escapeHtml(w.tare_g ?? 0)}" placeholder="0" class="w-tare w-full min-w-0 px-2.5 h-10 rounded bg-surface-container border border-outline-variant font-headline text-sm text-on-surface tabular-nums focus:outline-none focus:border-primary" />
              </label>
            </div>
          </div>
        `;
      })
      .join('');

    const formulaText = formatNetFormula({
      wholeUnits: draft.wholeUnits,
      unitWeightG: draft.unitWeight,
      weighingsList: weighings,
      baseUnit: item.base_unit,
      calc,
    });

    const defaultCont = containerById(item.default_container_id);
    const catalogWeight = Number(defaultCont?.net_unit_weight_grams || 0);
    const displayWeight = Number(draft.unitWeight || 0) > 1 ? Number(draft.unitWeight) : catalogWeight;
    const unitWeightHint =
      displayWeight > 1 ? ` (${escapeHtml(formatQty(displayWeight, item.base_unit))} c/u)` : '';
    const groupLower = String(item.ui_group || '').toLowerCase();
    const contCode = String(defaultCont?.code || '').toUpperCase();

    let wholeStepperLabel = `Enteros cerrados${unitWeightHint}`;
    if (Number(item.plana) === 1) {
      if (groupLower.includes('lata') || contCode.startsWith('LATA_')) {
        wholeStepperLabel = `Latas cerradas${unitWeightHint}`;
      } else {
        wholeStepperLabel = `Sachets cerrados${unitWeightHint}`;
      }
    } else if (Number(item.plana) === 2) {
      if (groupLower.includes('bolsa') || contCode.startsWith('BOLSA_') || item.code === 'SALSA_TOM') {
        wholeStepperLabel = `Enteros / Bolsas cerradas${unitWeightHint}`;
      } else {
        wholeStepperLabel = `Enteros / Tuppers cerrados${unitWeightHint}`;
      }
    } else if (groupLower.includes('bidón') || groupLower.includes('bidon') || contCode.startsWith('BIDON_')) {
      wholeStepperLabel = `Bidones cerrados${unitWeightHint}`;
    }

    return `
      <article class="ingredient-card min-w-0 bg-surface-container border border-l-4 ${cardBorder} rounded-lg p-3 flex flex-col gap-3 qp-transition hover:border-outline" data-card-item="${id}" data-card-kind="weighed">
        ${renderCardHeader(
          item,
          bal,
          renderStatusBadge(hasNeg, counted),
          `<span class="item-output-net font-headline text-sm sm:text-base font-semibold ${netColor} tabular-nums">${escapeHtml(formatQty(calc.netQty, item.base_unit))}</span>`
        )}
        ${renderStepper(item, draft, editable, wholeStepperLabel)}

        <div class="flex flex-col gap-2">
          <div class="flex items-center justify-between gap-2">
            <span class="font-label text-[11px] text-on-surface-variant uppercase tracking-wide">Pesajes en balanza</span>
            ${
              editable
                ? `<button type="button" data-add-weighing="${id}" class="qp-transition qp-press inline-flex items-center gap-1 px-2.5 min-h-[32px] rounded bg-surface-container-high border border-outline-variant hover:border-primary font-label text-[11px] text-primary">${icons.plus('w-3 h-3')}<span>Contenedor</span></button>`
                : ''
            }
          </div>
          ${rowsHtml}
        </div>

        <div class="pt-2 border-t border-outline-variant flex flex-col gap-1">
          <p data-card-formula class="font-label text-[11px] text-on-surface-variant tabular-nums leading-snug">${escapeHtml(formulaText)}</p>
          <p data-card-error class="${hasNeg ? 'flex' : 'hidden'} items-center gap-1.5 font-label text-xs text-error">
            ${icons.alertCircle('w-3.5 h-3.5 shrink-0')}
            <span>Peso bruto menor a la tara del envase</span>
          </p>
        </div>
      </article>
    `;
  }

  function renderIngredientCard(item) {
    const bal = state.balanceByItem[item.id] || {};
    const { draft, weighings, calc, hasNeg, counted } = getItemCalcState(item);
    const editable = isShiftEditable(state.shift?.status);

    const cardBorder = hasNeg
      ? 'border-error border-l-error'
      : counted
      ? 'border-outline-variant border-l-success'
      : 'border-outline-variant border-l-outline';

    if (isCountUnitItem(item)) {
      return renderUnitCard(item, bal, draft, hasNeg, counted, editable, cardBorder);
    }
    return renderWeighedCard(item, bal, draft, weighings, calc, hasNeg, counted, editable, cardBorder);
  }

  function renderPlanaItems(planaNumber) {
    const query = state.searchQuery.trim().toLowerCase();
    const planaItems = state.items.filter((it) => {
      if (Number(it.plana) !== planaNumber) return false;
      if (query) {
        const hay = `${it.name || ''} ${it.code || ''} ${it.ui_group || ''}`.toLowerCase();
        if (!hay.includes(query)) return false;
      }
      const { hasNeg, counted } = getItemCalcState(it);
      if (state.filterMode === 'pending' && counted) return false;
      if (state.filterMode === 'alert' && !hasNeg) return false;
      return true;
    });

    if (planaItems.length === 0) {
      return `
        <div class="bg-surface-container border border-outline-variant rounded-lg p-6 text-center flex flex-col items-center gap-2">
          <span class="text-on-surface-variant">${icons.search('w-5 h-5')}</span>
          <p class="font-body text-sm text-on-surface-variant">
            ${state.searchQuery.trim() || state.filterMode !== 'all' ? 'Ning\u00fan insumo coincide con la b\u00fasqueda o el filtro actual.' : 'No hay insumos activos en esta plana.'}
          </p>
        </div>
      `;
    }

    return `
      <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 items-start">
        ${planaItems.map(renderIngredientCard).join('')}
      </div>
    `;
  }

  function renderFilterPillsInner(planaStats) {
    const filters = [
      { key: 'all', label: `Todos (${planaStats.total})` },
      { key: 'pending', label: `Pendientes (${planaStats.pending})` },
      { key: 'alert', label: `Con alerta (${planaStats.alert})` },
    ];
    return filters
      .map((f) => {
        const active = state.filterMode === f.key;
        const cls = active
          ? 'px-2.5 py-1 rounded bg-primary text-on-primary font-label text-xs whitespace-nowrap transition-colors duration-150'
          : 'px-2.5 py-1 rounded bg-surface border border-outline-variant text-on-surface-variant hover:text-on-surface font-label text-xs whitespace-nowrap transition-colors duration-150';
        return `<button type="button" data-filter-mode="${f.key}" aria-pressed="${active}" class="${cls}">${escapeHtml(f.label)}</button>`;
      })
      .join('');
  }

  function renderCierrePanel() {
    const subTabs = [
      { key: 'plana-1', label: 'Plana 1: Toppings' },
      { key: 'plana-2', label: 'Plana 2: Bases' },
      { key: 'plana-3', label: 'Plana 3: Refrescos' },
    ];

    const subTabButtons = subTabs
      .map((st) => {
        const active = st.key === state.subTab;
        const cls = active
          ? 'px-2.5 py-2 rounded bg-surface-container-high border border-primary text-primary font-label font-bold text-xs sm:text-sm qp-transition text-center truncate'
          : 'px-2.5 py-2 rounded bg-surface-container border border-outline-variant text-on-surface-variant hover:text-on-surface font-label font-bold text-xs sm:text-sm qp-transition text-center truncate';
        return `<button type="button" data-subtab="${st.key}" aria-selected="${active}" class="${cls}">${escapeHtml(st.label)}</button>`;
      })
      .join('');

    const planaNum = currentPlanaNumber();
    const globalStats = computeProgressStats(null);
    const planaStats = computeProgressStats(planaNum);

    return `
      <div class="flex flex-col gap-3">
        <div class="grid grid-cols-3 gap-1.5" role="tablist" aria-label="Planas de cierre">
          ${subTabButtons}
        </div>

        <div class="bg-surface-container border border-outline-variant rounded-lg p-2.5 flex flex-col gap-2">
          <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div class="relative flex-1 min-w-0">
              <span aria-hidden="true" class="absolute left-2.5 top-1/2 -translate-y-1/2 text-on-surface-variant pointer-events-none">
                ${icons.search('w-4 h-4')}
              </span>
              <input
                id="kitchen-search"
                type="search"
                value="${escapeHtml(state.searchQuery)}"
                placeholder="Buscar insumo o código..."
                aria-label="Buscar insumo en la plana"
                class="w-full pl-8 pr-8 py-1.5 rounded bg-surface border border-outline-variant font-body text-xs sm:text-sm text-on-surface placeholder:text-on-surface-muted focus:outline-none focus:border-primary"
              />
              ${
                state.searchQuery
                  ? `<button id="btn-clear-search" type="button" aria-label="Limpiar búsqueda" class="absolute right-2 top-1/2 -translate-y-1/2 text-on-surface-variant hover:text-on-surface p-0.5">${icons.x('w-3.5 h-3.5')}</button>`
                  : ''
              }
            </div>
            <div id="kitchen-filter-counts" class="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5 sm:pb-0">
              ${renderFilterPillsInner(planaStats)}
            </div>
          </div>

          <div class="flex items-center gap-2.5">
            <div class="flex-1 h-1.5 rounded-full bg-surface-container-highest overflow-hidden">
              <div id="kitchen-progress-bar" class="h-full bg-primary transition-all duration-150" style="width: ${globalStats.pct}%"></div>
            </div>
            <span id="kitchen-progress-text" class="font-label text-xs text-on-surface-variant tabular-nums shrink-0">
              ${globalStats.counted} / ${globalStats.total} contados
            </span>
          </div>
        </div>

        <div id="kitchen-plana-content" class="flex flex-col gap-3">
          ${renderPlanaItems(planaNum)}
        </div>
      </div>
    `;
  }

  function renderIziModal() {
    if (!state.showIziModal) return '';

    const pendingDispatches = state.dispatchItems.filter((di) => !di.is_checked).length;
    const warningBanner =
      pendingDispatches > 0
        ? `
        <div class="rounded bg-error text-on-error px-3 py-2 font-body text-body-md flex items-start gap-2">
          ${icons.alertTriangle('w-4 h-4 shrink-0 mt-0.5')}
          <span>Atención: hay ${pendingDispatches} ítem(s) de despacho matutino sin confirmar en "1. Llegada Mañana". Puedes continuar o revisar primero.</span>
        </div>
      `
        : '';

    const recipeRows = state.recipes
      .map((rec) => {
        const qty = state.salesByRecipe[rec.id] ?? 0;
        return `
          <label class="flex items-center justify-between gap-3 bg-surface border border-outline-variant rounded px-3 py-2.5">
            <div class="flex flex-col min-w-0">
              <span class="font-label text-label-md text-on-surface truncate">${escapeHtml(rec.name)}</span>
              <span class="font-label text-label-sm text-on-surface-variant truncate">${escapeHtml(rec.izi_product_name)}</span>
            </div>
            <input type="number" min="0" step="1" data-sale-recipe="${escapeHtml(rec.id)}" value="${escapeHtml(qty)}" class="w-24 px-2.5 py-2 rounded bg-surface-container-high border border-outline-variant font-headline text-body-md text-right text-on-surface tabular-nums focus:outline-none focus:border-primary" />
          </label>
        `;
      })
      .join('');

    return `
      <div class="fixed inset-0 z-50 bg-surface/90 flex items-center justify-center p-gutter-md" role="dialog" aria-modal="true" aria-labelledby="izi-modal-title">
        <div class="w-full max-w-md bg-surface-container border border-outline-variant rounded-lg p-gutter-lg flex flex-col gap-gutter-md max-h-[90vh] overflow-y-auto">
          <div class="flex items-center justify-between gap-2 pb-2 border-b border-outline-variant">
            <h2 id="izi-modal-title" class="font-headline text-title-md text-on-surface">Ventas IZI del Día</h2>
            <button type="button" id="btn-close-izi-modal" class="p-1.5 rounded text-on-surface-variant hover:text-on-surface">${icons.x('w-4 h-4')}</button>
          </div>
          ${warningBanner}
          <p class="font-body text-body-md text-on-surface-variant">
            Ingresa las unidades vendidas según el reporte IZI Soluciones para ejecutar la auditoría determinista + Gemini.
          </p>
          <div class="flex flex-col gap-gutter-xs">
            ${recipeRows || '<p class="font-body text-body-md text-on-surface-variant">Sin recetas activas configuradas.</p>'}
          </div>
          <div class="grid grid-cols-2 gap-gutter-sm pt-2 border-t border-outline-variant">
            <button type="button" id="btn-cancel-izi-modal" ${state.auditLoading ? 'disabled' : ''} class="py-2.5 px-3 rounded bg-surface border border-outline-variant text-on-surface font-label text-label-md">Cancelar</button>
            <button type="button" id="btn-confirm-close-audit" ${state.auditLoading ? 'disabled' : ''} class="py-2.5 px-3 rounded bg-primary text-on-primary hover:bg-primary-hover font-label text-label-md inline-flex items-center justify-center gap-1.5 disabled:opacity-50">
              ${state.auditLoading ? `${icons.refresh('w-4 h-4 animate-spin')}<span>Auditando...</span>` : `${icons.check('w-4 h-4')}<span>Confirmar y Auditar</span>`}
            </button>
          </div>
        </div>
      </div>
    `;
  }

  function renderAuditResultModal() {
    const res = state.auditResult;
    if (!res) return '';
    const isApproved = res.ai_verdict === 'APROBADO';
    const verdictCls = isApproved ? 'bg-success text-on-success' : 'bg-error text-on-error';
    const anomalies = res.prioritized_anomalies || [];

    return `
      <div class="fixed inset-0 z-50 bg-surface/90 flex items-center justify-center p-gutter-md" role="dialog" aria-modal="true">
        <div class="w-full max-w-md bg-surface-container border border-outline-variant rounded-lg p-gutter-lg flex flex-col gap-gutter-md max-h-[90vh] overflow-y-auto">
          <div class="flex items-center justify-between gap-2 pb-2 border-b border-outline-variant">
            <h2 class="font-headline text-title-md text-on-surface">Resultado de Auditoría IA</h2>
            <span class="px-2.5 py-0.5 rounded-sm ${verdictCls} font-label text-label-sm">${escapeHtml(res.ai_verdict)}</span>
          </div>
          <p class="font-body text-body-md text-on-surface">${escapeHtml(res.executive_summary)}</p>
          ${
            anomalies.length > 0
              ? `
            <div class="flex flex-col gap-2">
              <span class="font-label text-label-sm text-primary">Anomalías detectadas (${anomalies.length})</span>
              ${anomalies
                .slice(0, 4)
                .map(
                  (a) => `
                  <div class="bg-surface border border-outline-variant rounded p-2.5 flex flex-col gap-1">
                    <span class="font-label text-label-sm text-on-surface">${escapeHtml(a.title || a.item_name || a.code)}</span>
                    <span class="font-body text-body-md text-on-surface-variant">${escapeHtml(a.detail)}</span>
                  </div>
                `
                )
                .join('')}
            </div>
          `
              : ''
          }
          <button type="button" id="btn-close-audit-result" class="w-full py-2.5 px-4 rounded bg-primary text-on-primary font-label text-label-md">Entendido</button>
        </div>
      </div>
    `;
  }

  function render() {
    const branch = activeBranch();
    const branchCode = branch?.code || 'SUCURSAL';
    const shiftStatus = state.shift?.status || 'abierto';
    const statusBadge = getShiftStatusBadge(shiftStatus);
    const editable = isShiftEditable(shiftStatus);
    const globalStats = computeProgressStats(null);
    const isAdmin = profile.role === 'admin';

    const adminBranchSelector = isAdmin
      ? `
        <span class="text-on-surface-variant text-base sm:text-lg select-none" aria-hidden="true">·</span>
        <div class="relative inline-flex items-center shrink-0">
          <select id="kitchen-branch-select" aria-label="Seleccionar sucursal" class="qp-transition appearance-none bg-transparent [background-image:none] border-0 pl-0.5 pr-5 py-0 font-headline font-bold uppercase text-base sm:text-lg text-primary tracking-wide cursor-pointer focus:outline-none focus:ring-0">
            ${branches
              .map(
                (b) =>
                  `<option value="${escapeHtml(b.id)}" class="bg-surface-container text-on-surface font-sans text-sm" ${b.id === state.activeBranchId ? 'selected' : ''}>${escapeHtml(b.code)}</option>`
              )
              .join('')}
          </select>
          <svg class="w-4 h-4 text-primary/80 pointer-events-none absolute right-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9"></polyline></svg>
        </div>
      `
      : '';

    const tabBase =
      'qp-transition qp-press min-h-[42px] py-2 px-2 rounded font-label font-bold uppercase tracking-wide text-xs sm:text-sm text-center';
    const tabLlegadaCls =
      state.mainTab === 'llegada'
        ? `${tabBase} bg-primary text-on-primary`
        : `${tabBase} text-on-surface-variant hover:text-on-surface`;
    const tabCierreCls =
      state.mainTab === 'cierre'
        ? `${tabBase} bg-primary text-on-primary`
        : `${tabBase} text-on-surface-variant hover:text-on-surface`;

    let mainBody = '';
    if (state.loading) {
      mainBody = `
        <div class="bg-surface-container border border-outline-variant rounded-lg p-6 flex items-center justify-center gap-2 text-on-surface-variant">
          <span class="text-primary animate-spin">${icons.refresh('w-4 h-4')}</span>
          <span class="font-body text-sm">Cargando turno e inventario de ${escapeHtml(branchCode)}...</span>
        </div>
      `;
    } else if (state.error) {
      mainBody = `
        <div class="bg-error text-on-error rounded-lg p-4 flex flex-col gap-1.5">
          <span class="font-label text-sm">Error de carga</span>
          <p class="font-body text-sm">${escapeHtml(state.error)}</p>
        </div>
      `;
    } else {
      const reopenButton = isAdmin
        ? `
          <button id="btn-reopen-shift" type="button" ${state.reopening ? 'disabled' : ''} class="qp-transition qp-press shrink-0 inline-flex items-center justify-center gap-1.5 min-h-[40px] px-3.5 rounded bg-primary text-on-primary hover:bg-primary-hover font-label text-xs sm:text-sm disabled:opacity-60">
            ${state.reopening ? icons.refresh('w-4 h-4 animate-spin') : icons.refresh('w-4 h-4')}
            <span>${state.reopening ? 'Reabriendo...' : 'Reabrir turno'}</span>
          </button>
        `
        : '';
      const lockedBanner = !editable
        ? `
        <div class="bg-surface-container border border-primary rounded-lg p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div class="flex items-start gap-2.5 min-w-0">
            <span class="text-primary mt-0.5 shrink-0">${icons.lock('w-4 h-4')}</span>
            <div class="flex flex-col gap-0.5 min-w-0">
              <span class="font-label text-xs sm:text-sm text-primary">Turno en estado ${escapeHtml(statusBadge.label)}</span>
              <p class="font-body text-xs sm:text-sm text-on-surface-variant">
                Los conteos de cocina est\u00e1n bloqueados por RLS. ${
                  state.latestAudit
                    ? `Veredicto IA: ${escapeHtml(state.latestAudit.ai_verdict)} (${escapeHtml(state.latestAudit.human_status)}).`
                    : 'Esperando revisi\u00f3n de Gerencia.'
                }
              </p>
            </div>
          </div>
          ${reopenButton}
        </div>
      `
        : '';

      mainBody = `
        ${lockedBanner}
        ${state.mainTab === 'llegada' ? renderLlegadaPanel() : renderCierrePanel()}
      `;
    }

    const footerBtnBase =
      'qp-transition qp-press min-h-[40px] py-1.5 px-2.5 sm:px-3.5 rounded font-label text-xs sm:text-sm whitespace-nowrap inline-flex items-center justify-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed';

    root.innerHTML = `
      <div class="min-h-screen flex flex-col bg-surface w-full overflow-x-clip">
        <header class="sticky top-0 z-30 bg-surface/80 backdrop-blur-md border-b-0 px-3 sm:px-5 py-2.5 sm:py-3 after:content-[''] after:absolute after:inset-x-0 after:top-full after:h-4 after:bg-gradient-to-b after:from-surface/75 after:to-transparent after:pointer-events-none">
          <div class="w-full max-w-7xl mx-auto flex flex-wrap md:flex-nowrap items-center justify-between gap-x-2.5 gap-y-2 min-w-0">
            <div class="flex items-center gap-2 min-w-0">
              ${renderBrandLogo({
                variant: 'kitchen',
                title: 'Queen Pizza',
                badge: isAdmin ? '' : branchCode,
                compact: isAdmin,
              })}
              ${adminBranchSelector}
              <span class="hidden sm:inline font-pixel tracking-wider text-xs text-on-surface-variant shrink-0 ml-1">
                ${escapeHtml(formatBoliviaDisplayDate(state.shift?.shift_date || getBoliviaDateISO()))}
              </span>
            </div>
            <div class="flex items-center gap-2 shrink-0">
              ${typeof renderAdminSwitch === 'function' ? renderAdminSwitch() : ''}
              <span id="sync-badge"></span>
              <span class="hidden xl:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full ${statusBadge.cls} font-label text-xs whitespace-nowrap">
                ${icons.checkCircle('w-3.5 h-3.5')}
                <span>${escapeHtml(statusBadge.label)}</span>
              </span>
              <button id="btn-kitchen-logout" type="button" aria-label="Cerrar sesi\u00f3n" class="qp-transition qp-press w-9 h-9 inline-flex items-center justify-center rounded bg-surface-container border border-outline-variant text-on-surface-variant hover:text-on-surface hover:border-outline">
                ${icons.logout('w-4 h-4')}
              </button>
            </div>
          </div>
        </header>

        <nav aria-label="Modos de inventario" class="w-full max-w-7xl mx-auto px-3 sm:px-5 pt-2.5">
          <div class="grid grid-cols-2 gap-1.5 p-1 rounded-lg bg-surface-container border border-outline-variant" role="tablist">
            <button id="tab-llegada" type="button" role="tab" aria-selected="${state.mainTab === 'llegada'}" class="${tabLlegadaCls}">
              1. Llegada Ma\u00f1ana
            </button>
            <button id="tab-cierre" type="button" role="tab" aria-selected="${state.mainTab === 'cierre'}" class="${tabCierreCls}">
              2. Cierre 3 Planas
            </button>
          </div>
        </nav>

        <main class="flex-1 min-w-0 w-full max-w-7xl mx-auto px-3 sm:px-5 py-3 flex flex-col gap-3 pb-6">
          ${mainBody}
        </main>

        <footer class="sticky bottom-0 z-30 bg-surface border-t border-outline-variant">
          <div class="sm:hidden h-1 bg-surface-container-high">
            <div class="kitchen-footer-bar h-full bg-primary transition-all duration-150" style="width: ${globalStats.pct}%"></div>
          </div>
          <div class="px-3 sm:px-5 py-1">
            <div class="w-full max-w-7xl mx-auto flex items-center justify-between gap-3">
              <div class="hidden sm:flex items-center gap-2 min-w-0">
                <div class="w-24 lg:w-40 h-2 rounded-full bg-surface-container-high overflow-hidden shrink-0">
                  <div class="kitchen-footer-bar h-full rounded-full bg-primary transition-all duration-150" style="width: ${globalStats.pct}%"></div>
                </div>
                <span id="kitchen-footer-progress" class="font-label text-xs sm:text-sm text-on-surface tabular-nums shrink-0 whitespace-nowrap">
                  ${globalStats.counted} / ${globalStats.total} contados
                </span>
              </div>
              <div class="flex-1 sm:flex-none grid grid-cols-2 sm:flex sm:items-center gap-2">
                <button id="btn-save-pre" ${editable && !state.loading && !state.preSaving ? '' : 'disabled'} type="button" class="${footerBtnBase} bg-surface-container border border-outline-variant text-on-surface hover:border-primary">
                  ${state.preSaving ? `${icons.refresh('w-3.5 h-3.5 animate-spin')}<span>Guardando...</span>` : 'Guardar Pre-inventario'}
                </button>
                <button id="btn-open-close-modal" ${editable && !state.loading && !state.auditLoading ? '' : 'disabled'} type="button" class="${footerBtnBase} bg-primary text-on-primary hover:bg-primary-hover">
                  Cerrar Turno y Auditar
                </button>
              </div>
            </div>
          </div>
        </footer>
      </div>
      ${renderIziModal()}
      ${renderAuditResultModal()}
    `;

    updateSyncBadgeDOM();
    bindEvents();
  }

  function updateProgressUI() {
    const globalStats = computeProgressStats(null);
    const planaStats = computeProgressStats(currentPlanaNumber());
    const progressText = root.querySelector('#kitchen-progress-text');
    if (progressText) {
      progressText.textContent = `${globalStats.counted} / ${globalStats.total} contados`;
    }
    const progressBar = root.querySelector('#kitchen-progress-bar');
    if (progressBar) {
      progressBar.style.width = `${globalStats.pct}%`;
    }
    root.querySelectorAll('.kitchen-footer-bar').forEach((bar) => {
      bar.style.width = `${globalStats.pct}%`;
    });
    const footerProgress = root.querySelector('#kitchen-footer-progress');
    if (footerProgress) {
      footerProgress.textContent = `${globalStats.counted} / ${globalStats.total} contados`;
    }
    const filtersBox = root.querySelector('#kitchen-filter-counts');
    if (filtersBox) {
      filtersBox.innerHTML = renderFilterPillsInner(planaStats);
      filtersBox.querySelectorAll('[data-filter-mode]').forEach((btn) => {
        btn.addEventListener('click', () => {
          state.filterMode = btn.getAttribute('data-filter-mode') || 'all';
          renderPlanaContentOnly();
        });
      });
    }
  }

  function renderPlanaContentOnly() {
    const contentEl = root.querySelector('#kitchen-plana-content');
    if (!contentEl) {
      render();
      return;
    }
    contentEl.innerHTML = renderPlanaItems(currentPlanaNumber());
    updateProgressUI();
    bindCardInputsOnly(contentEl);
  }

  function refreshSingleCardUI(itemId) {
    const item = state.items.find((it) => it.id === itemId);
    const card = root.querySelector(`[data-card-item="${itemId}"]`);
    if (!item || !card) return;
    const entry = buildCountPayloadEntry(item);
    const { draft, weighings, counted } = getItemCalcState(item);
    const hasNeg = entry.calc.hasNegativeTareError || entry.netQtyCalculated < 0;

    card.classList.remove('border-error', 'border-l-error', 'border-outline-variant', 'border-l-success', 'border-l-outline');
    if (hasNeg) {
      card.classList.add('border-error', 'border-l-error');
    } else if (counted) {
      card.classList.add('border-outline-variant', 'border-l-success');
    } else {
      card.classList.add('border-outline-variant', 'border-l-outline');
    }

    const badge = card.querySelector('.item-status-badge');
    if (badge) {
      badge.innerHTML = renderStatusBadge(hasNeg, counted);
    }

    const out = card.querySelector('.item-output-net');
    if (out) {
      out.textContent = formatQty(entry.netQtyCalculated, item.base_unit);
      out.classList.remove('text-error', 'text-primary', 'text-on-surface');
      out.classList.add(hasNeg ? 'text-error' : counted ? 'text-primary' : 'text-on-surface');
    }

    const formulaEl = card.querySelector('[data-card-formula]');
    if (formulaEl) {
      formulaEl.textContent = formatNetFormula({
        wholeUnits: draft.wholeUnits,
        unitWeightG: draft.unitWeight,
        weighingsList: weighings,
        baseUnit: item.base_unit,
        calc: entry.calc,
      });
    }

    const errEl = card.querySelector('[data-card-error]');
    if (errEl) {
      errEl.classList.toggle('hidden', !hasNeg);
      errEl.classList.toggle('flex', hasNeg);
    }

    card.querySelectorAll('.w-gross').forEach((input) => {
      const idx = Number(input.getAttribute('data-w-idx'));
      const b = entry.calc.breakdown[idx];
      const negRow = Boolean(b?.negativeTareError);
      input.classList.toggle('border-error', negRow);
      input.classList.toggle('text-error', negRow);
      input.classList.toggle('border-outline-variant', !negRow);
      input.classList.toggle('text-on-surface', !negRow);
    });

    card.querySelectorAll('[data-tare-chip]').forEach((chip) => {
      const idx = Number(chip.getAttribute('data-w-idx'));
      const w = (draft.weighings || [])[idx];
      const active = isChipActive(chip.getAttribute('data-tare-value'), w?.tare_g);
      ['bg-primary', 'text-on-primary', 'border-primary', 'bg-surface-container', 'border-outline-variant', 'text-on-surface-variant', 'hover:text-on-surface', 'hover:border-outline'].forEach(
        (cls) => chip.classList.remove(cls)
      );
      chipClass(active)
        .split(' ')
        .forEach((cls) => chip.classList.add(cls));
      chip.setAttribute('aria-pressed', String(active));
    });

    updateProgressUI();
  }

  function applyStep(itemId, direction) {
    const item = state.items.find((it) => it.id === itemId);
    const draft = state.countsByItem[itemId];
    if (!item || !draft) return;
    const step = item.allows_fractions ? 0.5 : 1;
    const next = Math.max(0, Math.round((Number(draft.wholeUnits || 0) + direction * step) * 100) / 100);
    draft.wholeUnits = next;
    const input = root.querySelector(`.item-whole-units[data-item-id="${itemId}"]`);
    if (input) input.value = String(next);
    refreshSingleCardUI(itemId);
    scheduleAutosync(item);
  }

  async function handleReopenShift() {
    if (!state.shift || state.reopening || profile.role !== 'admin') return;
    state.reopening = true;
    render();
    try {
      const { error } = await supabase
        .from('daily_shifts')
        .update({ status: 'abierto', updated_at: new Date().toISOString() })
        .eq('id', state.shift.id);
      if (error) throw error;
      state.shift.status = 'abierto';
      showToast({ type: 'success', message: 'Turno reabierto. La edici\u00f3n de conteos qued\u00f3 habilitada.' });
      await loadShiftData();
    } catch (err) {
      showToast({ type: 'error', message: err?.message || 'No se pudo reabrir el turno.' });
    } finally {
      state.reopening = false;
      render();
    }
  }

  async function handleConfirmDispatchItem(diId, receivedQty = null, diffNote = null) {
    const di = state.dispatchItems.find((row) => row.id === diId);
    if (!di) return;
    const finalReceived = receivedQty === null ? Number(di.sent_qty) : Number(receivedQty);

    const { error } = await supabase
      .from('dispatch_items')
      .update({
        received_qty: finalReceived,
        is_checked: true,
        diff_note: diffNote || null,
      })
      .eq('id', diId);

    if (error) {
      showToast({ type: 'error', message: `Error al actualizar despacho: ${error.message}` });
      return;
    }

    di.received_qty = finalReceived;
    di.is_checked = true;
    di.diff_note = diffNote || null;

    const siblingItems = state.dispatchItems.filter((x) => x.dispatch_id === di.dispatch_id);
    const allChecked = siblingItems.every((x) => x.is_checked);
    const anyDiff = siblingItems.some(
      (x) => x.received_qty !== null && Number(x.received_qty) !== Number(x.sent_qty)
    );
    if (allChecked) {
      await supabase
        .from('dispatches')
        .update({
          status: anyDiff ? 'con_observacion' : 'recibido_ok',
          received_by: profile.id,
          received_at: new Date().toISOString(),
        })
        .eq('id', di.dispatch_id);

      if (state.shift && state.shift.status === 'abierto') {
        await supabase
          .from('daily_shifts')
          .update({ status: 'despacho_recibido' })
          .eq('id', state.shift.id);
        state.shift.status = 'despacho_recibido';
      }
    }

    state.diffModalItemId = null;
    showToast({
      type: 'success',
      message: diffNote ? 'Diferencia reportada en despacho.' : 'Recepción de insumo confirmada.',
    });
    await loadShiftData();
  }

  async function handleSavePreInventario() {
    if (!state.shift || state.preSaving) return;
    const entries = state.items.map((item) => buildCountPayloadEntry(item));
    state.preSaving = true;
    state.syncState = 'syncing';
    render();

    try {
      await syncShiftCountsToSupabase(supabase, {
        shiftId: state.shift.id,
        branchId: state.shift.branch_id,
        stage: 'pre_inventario',
        userId: profile.id,
        entries,
      });

      if (state.shift.status !== 'pre_inventario') {
        const { error: shiftErr } = await supabase
          .from('daily_shifts')
          .update({ status: 'pre_inventario', updated_at: new Date().toISOString() })
          .eq('id', state.shift.id);
        if (shiftErr) throw shiftErr;
        state.shift.status = 'pre_inventario';
      }

      state.syncState = 'synced';
      showToast({ type: 'success', message: 'Pre-inventario guardado correctamente en Supabase.' });
    } catch (err) {
      state.syncState = state.online ? 'error' : 'offline';
      showToast({
        type: 'error',
        message: err?.message || 'No se pudo sincronizar el pre-inventario; respaldo conservado localmente.',
      });
    } finally {
      state.preSaving = false;
      render();
    }
  }

  async function handleCloseShiftAndAudit() {
    if (!state.shift || state.auditLoading) return;
    state.auditLoading = true;
    render();

    try {
      // 1. Guardar ventas IZI del dia (shift_sales)
      const salesRows = state.recipes.map((rec) => ({
        shift_id: state.shift.id,
        branch_id: state.shift.branch_id,
        recipe_id: rec.id,
        qty_sold: Math.max(0, Number(state.salesByRecipe[rec.id] || 0)),
        source: 'izi_report',
      }));

      if (salesRows.length > 0) {
        const { error: salesErr } = await supabase
          .from('shift_sales')
          .upsert(salesRows, { onConflict: 'shift_id,recipe_id' });
        if (salesErr) throw salesErr;
      }

      // 2. Guardar conteo final (stage = 'cierre') ANTES de cambiar daily_shifts.status a 'cerrado' (regla RLS)
      const entries = state.items.map((item) => buildCountPayloadEntry(item));
      await syncShiftCountsToSupabase(supabase, {
        shiftId: state.shift.id,
        branchId: state.shift.branch_id,
        stage: 'cierre',
        userId: profile.id,
        entries,
      });

      // 3. Cerrar turno en daily_shifts
      const closedAt = new Date().toISOString();
      const { error: closeErr } = await supabase
        .from('daily_shifts')
        .update({
          status: 'cerrado',
          closed_by: profile.id,
          closed_at: closedAt,
          updated_at: closedAt,
        })
        .eq('id', state.shift.id);
      if (closeErr) throw closeErr;
      state.shift.status = 'cerrado';

      // 4. Llamar a POST /api/audit_shift con JWT
      const token = await getAccessToken();
      if (!token) {
        throw new Error('Sesión expirada (401). Vuelve a iniciar sesión para auditar.');
      }

      const resp = await fetch('/api/audit_shift', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ shift_id: state.shift.id }),
      });

      let jsonBody = {};
      try {
        jsonBody = await resp.json();
      } catch {
        jsonBody = {};
      }

      if (resp.status === 401) {
        throw new Error('No autorizado (401): tu sesión expiró al solicitar la auditoría.');
      }
      if (resp.status === 429) {
        throw new Error('Límite de solicitudes alcanzado (429). Reintenta en unos segundos.');
      }
      if (!resp.ok) {
        throw new Error(jsonBody?.error?.message || `Error HTTP ${resp.status} en auditoría.`);
      }

      state.showIziModal = false;
      state.auditResult = jsonBody;
      state.shift.status = jsonBody.ai_verdict === 'EN_REVISION' ? 'en_revision' : 'cerrado';
      showToast({ type: 'success', message: `Turno cerrado y auditado (${jsonBody.ai_verdict}).` });
      await loadShiftData();
    } catch (err) {
      showToast({ type: 'error', message: err?.message || 'Error al cerrar y auditar el turno.' });
    } finally {
      state.auditLoading = false;
      render();
    }
  }

  function bindCardInputsOnly(scopeEl = root) {
    scopeEl.querySelectorAll('.item-whole-units').forEach((input) => {
      input.addEventListener('input', (e) => {
        const itemId = e.target.getAttribute('data-item-id');
        const item = state.items.find((it) => it.id === itemId);
        if (!item || !state.countsByItem[itemId]) return;
        state.countsByItem[itemId].wholeUnits = Math.max(0, Number(e.target.value) || 0);
        refreshSingleCardUI(itemId);
        scheduleAutosync(item);
      });
    });

    scopeEl.querySelectorAll('[data-step-dec]').forEach((btn) => {
      btn.addEventListener('click', () => applyStep(btn.getAttribute('data-step-dec'), -1));
    });
    scopeEl.querySelectorAll('[data-step-inc]').forEach((btn) => {
      btn.addEventListener('click', () => applyStep(btn.getAttribute('data-step-inc'), 1));
    });

    scopeEl.querySelectorAll('[data-tare-chip]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const itemId = btn.getAttribute('data-tare-chip');
        const idx = Number(btn.getAttribute('data-w-idx'));
        const value = btn.getAttribute('data-tare-value');
        const item = state.items.find((it) => it.id === itemId);
        const weighing = state.countsByItem[itemId]?.weighings[idx];
        if (!item || !weighing) return;
        const card = btn.closest('[data-card-item]');
        const tareInput = card?.querySelector(`.w-tare[data-w-idx="${idx}"]`);
        if (value === 'manual') {
          weighing.container_id = null;
          tareInput?.focus();
          tareInput?.select();
          refreshSingleCardUI(itemId);
          return;
        }
        const tare = Number(value) || 0;
        weighing.tare_g = tare;
        const matching = state.containers.find((c) => Number(c.tare_grams) === tare);
        weighing.container_id = matching?.id || null;
        if (tareInput) tareInput.value = String(tare);
        refreshSingleCardUI(itemId);
        scheduleAutosync(item);
      });
    });

    scopeEl.querySelectorAll('.w-gross').forEach((input) => {
      input.addEventListener('input', (e) => {
        const itemId = e.target.getAttribute('data-item-id');
        const idx = Number(e.target.getAttribute('data-w-idx'));
        const item = state.items.find((it) => it.id === itemId);
        if (!item || !state.countsByItem[itemId]?.weighings[idx]) return;
        state.countsByItem[itemId].weighings[idx].gross_g = Math.max(0, Number(e.target.value) || 0);
        refreshSingleCardUI(itemId);
        scheduleAutosync(item);
      });
    });

    scopeEl.querySelectorAll('.w-tare').forEach((input) => {
      input.addEventListener('input', (e) => {
        const itemId = e.target.getAttribute('data-item-id');
        const idx = Number(e.target.getAttribute('data-w-idx'));
        const item = state.items.find((it) => it.id === itemId);
        const weighing = state.countsByItem[itemId]?.weighings[idx];
        if (!item || !weighing) return;
        const tare = Math.max(0, Number(e.target.value) || 0);
        weighing.tare_g = tare;
        const matching = state.containers.find((c) => Number(c.tare_grams) === tare);
        weighing.container_id = matching?.id || null;
        refreshSingleCardUI(itemId);
        scheduleAutosync(item);
      });
    });

    scopeEl.querySelectorAll('[data-add-weighing]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const itemId = btn.getAttribute('data-add-weighing');
        const item = state.items.find((it) => it.id === itemId);
        if (!item || !state.countsByItem[itemId]) return;
        state.countsByItem[itemId].weighings.push({
          gross_g: 0,
          tare_g: 0,
          container_id: null,
        });
        renderPlanaContentOnly();
      });
    });

    scopeEl.querySelectorAll('[data-remove-weighing]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const itemId = btn.getAttribute('data-remove-weighing');
        const idx = Number(btn.getAttribute('data-w-idx'));
        const item = state.items.find((it) => it.id === itemId);
        if (!item || !state.countsByItem[itemId]) return;
        state.countsByItem[itemId].weighings.splice(idx, 1);
        scheduleAutosync(item);
        renderPlanaContentOnly();
      });
    });
  }

  function bindEvents() {
    root.querySelector('#btn-kitchen-logout')?.addEventListener('click', () => onSignOut());
    root.querySelector('#btn-reopen-shift')?.addEventListener('click', handleReopenShift);
    root.querySelector('#kitchen-branch-select')?.addEventListener('change', (e) => {
      state.activeBranchId = e.target.value;
      loadShiftData();
    });

    root.querySelector('#tab-llegada')?.addEventListener('click', () => {
      state.mainTab = 'llegada';
      render();
    });
    root.querySelector('#tab-cierre')?.addEventListener('click', () => {
      state.mainTab = 'cierre';
      render();
    });

    root.querySelectorAll('[data-subtab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.subTab = btn.getAttribute('data-subtab');
        render();
      });
    });

    root.querySelector('#kitchen-search')?.addEventListener('input', (e) => {
      state.searchQuery = e.target.value || '';
      renderPlanaContentOnly();
    });

    root.querySelector('#btn-clear-search')?.addEventListener('click', () => {
      state.searchQuery = '';
      render();
      root.querySelector('#kitchen-search')?.focus();
    });

    root.querySelectorAll('[data-filter-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.filterMode = btn.getAttribute('data-filter-mode') || 'all';
        renderPlanaContentOnly();
      });
    });

    // Confirmar y reportar diferencias de despacho
    root.querySelectorAll('[data-confirm-di]').forEach((btn) => {
      btn.addEventListener('click', () => {
        handleConfirmDispatchItem(btn.getAttribute('data-confirm-di'));
      });
    });
    root.querySelectorAll('[data-toggle-diff]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-toggle-diff');
        state.diffModalItemId = state.diffModalItemId === id ? null : id;
        render();
      });
    });
    root.querySelectorAll('[data-cancel-diff]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.diffModalItemId = null;
        render();
      });
    });
    root.querySelectorAll('[data-diff-form]').forEach((form) => {
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const diId = form.getAttribute('data-diff-form');
        const fd = new FormData(form);
        handleConfirmDispatchItem(
          diId,
          Number(fd.get('received_qty')),
          String(fd.get('diff_note') || '').trim()
        );
      });
    });

    bindCardInputsOnly(root);

    // Barra inferior
    root.querySelector('#btn-save-pre')?.addEventListener('click', handleSavePreInventario);
    root.querySelector('#btn-open-close-modal')?.addEventListener('click', () => {
      state.showIziModal = true;
      render();
    });

    // Modal Ventas IZI
    root.querySelectorAll('[data-sale-recipe]').forEach((input) => {
      input.addEventListener('input', (e) => {
        const recipeId = e.target.getAttribute('data-sale-recipe');
        state.salesByRecipe[recipeId] = Math.max(0, Number(e.target.value) || 0);
      });
    });
    root.querySelector('#btn-close-izi-modal')?.addEventListener('click', () => {
      state.showIziModal = false;
      render();
    });
    root.querySelector('#btn-cancel-izi-modal')?.addEventListener('click', () => {
      state.showIziModal = false;
      render();
    });
    root.querySelector('#btn-confirm-close-audit')?.addEventListener('click', handleCloseShiftAndAudit);
    root.querySelector('#btn-close-audit-result')?.addEventListener('click', () => {
      state.auditResult = null;
      render();
    });
  }

  const unsubNetwork = subscribeNetworkStatus(
    () => {
      state.online = true;
      flushPendingCounts();
    },
    () => {
      state.online = false;
      state.syncState = 'offline';
      updateSyncBadgeDOM();
    }
  );

  loadShiftData();

  return () => {
    destroyed = true;
    if (syncTimer) clearTimeout(syncTimer);
    unsubNetwork();
  };
}
