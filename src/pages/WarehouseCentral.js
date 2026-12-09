import { renderBrandLogo } from '../components/BrandLogo.js';
import { showToast } from '../components/Toast.js';
import { icons } from '../lib/icons.js';
import { getAccessToken } from '../lib/supabaseClient.js';
import {
  downloadAuthenticatedExcel,
  escapeHtml,
  formatBoliviaDisplayDate,
  formatBoliviaTime,
  formatNumber,
  formatQty,
  formatUnit,
  getBoliviaDateISO,
  getOrCreateTodayShift,
} from '../lib/utils.js';

function formatDispatchType(type) {
  if (type === 'almacen_manana') return 'Almacén Mañana';
  if (type === 'compra_proveedor') return 'Compra Proveedor';
  return String(type || '');
}

function formatDispatchStatus(status) {
  if (status === 'recibido_ok') return 'Recibido OK';
  if (status === 'con_observacion') return 'Con observación';
  if (status === 'enviado') return 'Enviado';
  return String(status || '');
}

function branchPillBadge(shift, audit) {
  if (!shift) {
    return { label: 'Sin turno', cls: 'bg-surface-container-high border border-outline-variant text-on-surface-variant' };
  }
  if (audit?.ai_verdict === 'EN_REVISION' || shift.status === 'en_revision') {
    return { label: 'Alerta', cls: 'bg-error text-on-error' };
  }
  if (shift.status === 'cerrado' || shift.status === 'aprobado') {
    return { label: 'Cerrado', cls: 'bg-success text-on-success' };
  }
  if (shift.status === 'pre_inventario') {
    return { label: 'Pre-inv.', cls: 'bg-primary text-on-primary' };
  }
  return { label: 'Abierto', cls: 'bg-surface-container-high border border-outline-variant text-on-surface' };
}

/**
 * Monta el modulo de Almacen Central Desktop.
 * @param {HTMLElement} root
 * @param {{
 *   supabase: import('@supabase/supabase-js').SupabaseClient,
 *   profile: Record<string, any>,
 *   branches: Array<Record<string, any>>,
 *   onSignOut: () => Promise<void> | void
 * }} props
 * @returns {() => void}
 */
export function mountWarehouseCentralPage(
  root,
  { supabase, profile, branches, onSignOut, renderAdminSwitch }
) {
  const defaultBranch = branches.find((b) => b.code === 'SKY') || branches[0] || null;

  const state = {
    section: 'izi', // 'despachos' | 'cierres' | 'izi' | 'catalogo'
    selectedDate: getBoliviaDateISO(),
    selectedBranchId: defaultBranch?.id || '',
    loading: true,
    error: '',
    items: [],
    containers: [],
    shiftsByBranch: {},
    auditsByShift: {},
    balanceRows: [],
    dispatchesToday: [],
    dispatchDraftQty: {}, // { [itemId]: number }
    dispatchPlanaFilter: 0, // 0 = todas
    tableFilterPlana: 0, // 0 = todas | 1 | 2 | 3 (Cierres e IZI)
    onlyMovementCierres: true,
    onlyMovementIzi: false,
    dispatchType: 'almacen_manana',
    dispatchNote: '',
    sendingDispatch: false,
    exportingExcel: false,
    copiedIzi: false,
  };

  let destroyed = false;

  function selectedBranch() {
    return branches.find((b) => b.id === state.selectedBranchId) || null;
  }

  async function loadBalanceForSelectedBranch() {
    const shift = state.shiftsByBranch[state.selectedBranchId] || null;
    if (!shift) {
      state.balanceRows = [];
      return;
    }
    const { data, error } = await supabase.rpc('fn_get_shift_balance', {
      p_shift_id: shift.id,
    });
    if (error) throw error;
    state.balanceRows = data || [];
  }

  async function loadAllData() {
    state.loading = true;
    state.error = '';
    render();

    try {
      const [
        { data: itemsRows, error: itemsErr },
        { data: contRows, error: contErr },
        { data: shiftsRows, error: shiftsErr },
      ] = await Promise.all([
        supabase
          .from('items')
          .select('*')
          .eq('active', true)
          .order('izi_sort_order', { ascending: true }),
        supabase.from('containers').select('*').eq('active', true).order('name', { ascending: true }),
        supabase.from('daily_shifts').select('*').eq('shift_date', state.selectedDate),
      ]);

      if (destroyed) return;
      if (itemsErr) throw itemsErr;
      if (contErr) throw contErr;
      if (shiftsErr) throw shiftsErr;

      state.items = itemsRows || [];
      state.containers = contRows || [];

      const shiftsMap = {};
      const shiftIds = [];
      for (const s of shiftsRows || []) {
        shiftsMap[s.branch_id] = s;
        shiftIds.push(s.id);
      }
      state.shiftsByBranch = shiftsMap;

      const auditsMap = {};
      let dispatchesRows = [];
      if (shiftIds.length > 0) {
        const [{ data: auditData, error: auditErr }, { data: dispData, error: dispErr }] =
          await Promise.all([
            supabase
              .from('ai_audits')
              .select('*')
              .in('shift_id', shiftIds)
              .order('created_at', { ascending: false }),
            supabase
              .from('dispatches')
              .select('*')
              .in('shift_id', shiftIds)
              .order('sent_at', { ascending: false }),
          ]);
        if (auditErr) throw auditErr;
        if (dispErr) throw dispErr;

        for (const a of auditData || []) {
          if (!auditsMap[a.shift_id]) {
            auditsMap[a.shift_id] = a;
          }
        }
        dispatchesRows = dispData || [];
      }

      if (destroyed) return;
      state.auditsByShift = auditsMap;
      state.dispatchesToday = dispatchesRows;

      await loadBalanceForSelectedBranch();
      if (destroyed) return;

      state.loading = false;
      render();
    } catch (err) {
      if (destroyed) return;
      state.loading = false;
      state.error = err?.message || 'Error al cargar datos de Almacén Central.';
      render();
    }
  }

  function renderBranchStrip() {
    const pills = branches
      .map((b) => {
        const isSelected = b.id === state.selectedBranchId;
        const shift = state.shiftsByBranch[b.id];
        const audit = shift ? state.auditsByShift[shift.id] : null;
        const badge = branchPillBadge(shift, audit);
        const cardCls = isSelected
          ? 'bg-surface-container-high border-primary'
          : 'bg-surface-container border-outline-variant hover:border-primary';
        const titleCls = isSelected ? 'text-primary' : 'text-on-surface';

        return `
          <button type="button" data-select-branch="${escapeHtml(b.id)}" aria-pressed="${isSelected}" class="text-left ${cardCls} border rounded p-3 flex flex-col gap-2 qp-transition qp-press qp-focus-ring">
            <span class="font-label text-label-md ${titleCls} truncate">${escapeHtml(b.code)}</span>
            <span class="self-start px-2 py-0.5 rounded-sm ${badge.cls} font-label text-label-sm">${escapeHtml(badge.label)}</span>
          </button>
        `;
      })
      .join('');

    const closedCount = branches.filter((b) => {
      const st = state.shiftsByBranch[b.id]?.status;
      return st === 'cerrado' || st === 'en_revision' || st === 'aprobado';
    }).length;
    const pendingCount = branches.length - closedCount;

    return `
      <section aria-label="Estado de sucursales" class="flex flex-col gap-gutter-sm">
        <div class="flex items-center justify-between">
          <h2 class="font-label text-label-md text-on-surface-variant">Estado de Sucursales (${branches.length})</h2>
          <span class="font-label text-label-sm text-on-surface-variant tabular-nums">${closedCount} cerradas · ${pendingCount} abiertas/pendientes</span>
        </div>
        <div class="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-gutter-sm">
          ${pills}
        </div>
      </section>
    `;
  }

  function hasMovement(...values) {
    return values.some((v) => v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v)) && Number(v) !== 0);
  }

  function renderTableFilters(section, shown, total) {
    const movementOn = section === 'cierres' ? state.onlyMovementCierres : state.onlyMovementIzi;
    const pills = [0, 1, 2, 3]
      .map((p) => {
        const active = state.tableFilterPlana === p;
        const cls = active
          ? 'bg-primary text-on-primary border border-primary'
          : 'bg-surface border border-outline-variant text-on-surface-variant hover:text-on-surface hover:border-outline';
        return `<button type="button" id="wh-filter-plana-${p}" data-table-plana="${p}" aria-pressed="${active}" class="px-2.5 py-1 rounded ${cls} font-label text-xs qp-transition qp-press qp-focus-ring">${p === 0 ? 'Todas' : `P${p}`}</button>`;
      })
      .join('');

    const toggleTrack = movementOn ? 'bg-primary' : 'bg-surface-container-highest';
    const toggleKnob = movementOn ? 'translate-x-4 bg-on-primary' : 'translate-x-0 bg-on-surface-variant';

    return `
      <div class="px-gutter-md py-2.5 border-b border-outline-variant flex flex-wrap items-center gap-x-4 gap-y-2">
        <div class="flex items-center gap-1" role="group" aria-label="Filtrar por plana">
          ${pills}
        </div>
        <button type="button" id="wh-toggle-movement" data-wh-movement="${section}" role="switch" aria-checked="${movementOn}" class="inline-flex items-center gap-2 px-1 py-1 rounded font-label text-xs text-on-surface-variant hover:text-on-surface qp-transition qp-focus-ring">
          <span class="relative inline-flex w-9 h-5 shrink-0 items-center rounded-full ${toggleTrack} border border-outline-variant px-0.5 qp-transition" aria-hidden="true">
            <span class="inline-block w-3.5 h-3.5 rounded-full ${toggleKnob} qp-transition"></span>
          </span>
          <span class="${movementOn ? 'text-on-surface' : ''}">Solo con movimiento</span>
        </button>
        <span id="wh-row-counter" class="ml-auto font-label text-xs text-on-surface-variant tabular-nums">${shown} de ${total} insumos</span>
      </div>
    `;
  }

  function renderEmptyFilterRow(colspan) {
    return `
      <tr>
        <td colspan="${colspan}" class="px-gutter-md py-10 text-center">
          <div class="flex flex-col items-center gap-2">
            <p class="font-body text-xs sm:text-sm text-on-surface">Ningún insumo coincide con los filtros actuales.</p>
            <p class="font-body text-xs text-on-surface-variant">Prueba con otra plana o desactiva «Solo con movimiento».</p>
            <button type="button" data-wh-clear-filters class="mt-1 px-3 py-1.5 rounded bg-surface border border-outline-variant text-on-surface hover:border-primary font-label text-xs qp-transition qp-press qp-focus-ring">Mostrar todos los insumos</button>
          </div>
        </td>
      </tr>
    `;
  }

  function renderIziSection() {
    const branch = selectedBranch();
    const shift = state.shiftsByBranch[state.selectedBranchId];
    const audit = shift ? state.auditsByShift[shift.id] : null;
    const auditItemsMap = {};
    for (const entry of audit?.python_metrics_json?.items_audit || []) {
      auditItemsMap[entry.item_id] = entry;
    }

    const balByItem = Object.fromEntries(state.balanceRows.map((r) => [r.item_id, r]));
    const sortedItems = [...state.items].sort(
      (a, b) => Number(a.izi_sort_order || 9999) - Number(b.izi_sort_order || 9999)
    );

    const visibleItems = sortedItems.filter((item) => {
      if (state.tableFilterPlana !== 0 && Number(item.plana) !== state.tableFilterPlana) return false;
      if (state.onlyMovementIzi) {
        const bal = balByItem[item.id] || {};
        const aud = auditItemsMap[item.id] || {};
        return hasMovement(
          bal.inicio_hoy,
          bal.despacho_hoy,
          bal.fin_hoy ?? aud.fin_hoy,
          bal.consumo_real ?? aud.consumo_real,
          aud.variacion_qty
        );
      }
      return true;
    });

    const rowsHtml = visibleItems
      .map((item) => {
        const bal = balByItem[item.id] || {};
        const aud = auditItemsMap[item.id] || {};
        const finHoy = bal.fin_hoy ?? aud.fin_hoy ?? null;
        const consumoReal = bal.consumo_real ?? aud.consumo_real ?? null;
        const variacion = aud.variacion_qty ?? null;
        const flag = aud.python_flag || 'OK';

        const varBadge =
          variacion === null
            ? '<span class="inline-block px-2 py-0.5 rounded-sm bg-surface-container-high border border-outline-variant text-on-surface-variant font-label text-label-sm">—</span>'
            : flag === 'OK'
            ? `<span class="inline-block px-2 py-0.5 rounded-sm bg-success text-on-success font-label text-label-sm">${escapeHtml(formatQty(variacion, item.base_unit))}</span>`
            : `<span class="inline-block px-2 py-0.5 rounded-sm bg-error text-on-error font-label text-label-sm">${escapeHtml(formatQty(variacion, item.base_unit))}</span>`;

        return `
          <tr data-izi-row="${escapeHtml(item.id)}" class="hover:bg-surface-container-high qp-transition">
            <td class="px-gutter-md py-2.5 font-label text-label-md text-on-surface-variant tabular-nums">${String(item.izi_sort_order || 0).padStart(2, '0')}</td>
            <td class="px-gutter-md py-2.5 font-body text-xs sm:text-sm text-on-surface">
              <div class="flex flex-col">
                <span>${escapeHtml(item.izi_name || item.name)}</span>
                <span class="font-label text-label-sm text-on-surface-variant">${escapeHtml(item.name)}</span>
              </div>
            </td>
            <td class="px-gutter-md py-2.5 font-label text-label-lg text-primary text-right tabular-nums">${escapeHtml(formatQty(finHoy, item.base_unit))}</td>
            <td class="px-gutter-md py-2.5 font-body text-xs sm:text-sm text-on-surface text-right tabular-nums">${escapeHtml(formatQty(consumoReal, item.base_unit))}</td>
            <td class="px-gutter-md py-2.5 text-right tabular-nums">${varBadge}</td>
          </tr>
        `;
      })
      .join('');

    const columnPreview = sortedItems
      .map((item) => {
        const bal = balByItem[item.id] || {};
        const val = bal.fin_hoy ?? 0;
        return `
          <div class="flex items-center justify-between font-label text-label-md">
            <span class="text-on-surface-variant truncate pr-2">${String(item.izi_sort_order || 0).padStart(2, '0')} · ${escapeHtml(item.izi_name || item.name)}</span>
            <span class="text-primary tabular-nums">${escapeHtml(formatNumber(val))}</span>
          </div>
        `;
      })
      .join('');

    const anomalies = audit?.anomalies_json || [];
    const alertCard =
      anomalies.length > 0
        ? `
        <article class="bg-surface-container border border-error rounded-md p-gutter-md flex flex-col gap-gutter-sm">
          <div class="flex items-center justify-between">
            <h3 class="font-title text-title-md text-on-surface">Desviación Detectada</h3>
            <span class="px-2 py-0.5 rounded-sm bg-error text-on-error font-label text-label-sm">${anomalies.length} Alerta(s)</span>
          </div>
          <p class="font-body text-xs sm:text-sm text-on-surface-variant">${escapeHtml(anomalies[0].detail || anomalies[0].title)}</p>
        </article>
      `
        : `
        <article class="bg-surface-container border border-outline-variant hover:border-outline qp-transition rounded-md p-gutter-md flex flex-col gap-gutter-sm">
          <div class="flex items-center justify-between">
            <h3 class="font-title text-title-md text-on-surface">Estado de Desviaciones</h3>
            <span class="px-2 py-0.5 rounded-sm bg-success text-on-success font-label text-label-sm">Sin alertas</span>
          </div>
          <p class="font-body text-xs sm:text-sm text-on-surface-variant">
            ${shift ? 'No se registran anomalías críticas en la sucursal seleccionada.' : 'La sucursal aún no ha abierto turno para esta fecha.'}
          </p>
        </article>
      `;

    return `
      ${renderBranchStrip()}
      <section class="grid grid-cols-1 xl:grid-cols-12 gap-gutter-md items-start">
        <article class="xl:col-span-8 min-w-0 bg-surface-container border border-outline-variant hover:border-outline qp-transition rounded-md overflow-hidden">
          <header class="px-gutter-md py-3.5 border-b border-outline-variant flex flex-wrap items-center justify-between gap-gutter-sm">
            <div class="flex flex-wrap items-center gap-gutter-sm">
              <h2 class="font-headline text-title-md text-on-surface">Vista Lista para IZI Soluciones</h2>
              <span class="px-2 py-0.5 rounded-sm bg-surface-container-high border border-outline-variant font-label text-label-sm text-primary">
                Sucursal ${escapeHtml(branch?.code || '')}
              </span>
            </div>
            <span class="font-label text-label-sm text-on-surface-variant">Secuencia IZI</span>
          </header>
          ${renderTableFilters('izi', visibleItems.length, sortedItems.length)}
          <div class="max-h-[calc(100vh-280px)] overflow-auto rounded-lg border border-outline-variant m-gutter-sm sm:m-gutter-md">
            <table class="w-full text-left border-collapse">
              <thead class="sticky top-0 z-10 bg-surface-container-high">
                <tr class="border-b border-outline-variant">
                  <th scope="col" class="sticky top-0 z-10 bg-surface-container-high px-gutter-md py-3 font-label text-label-sm text-on-surface-variant whitespace-nowrap">Orden IZI</th>
                  <th scope="col" class="sticky top-0 z-10 bg-surface-container-high px-gutter-md py-3 font-label text-label-sm text-on-surface-variant">Insumo</th>
                  <th scope="col" class="sticky top-0 z-10 bg-surface-container-high px-gutter-md py-3 font-label text-label-sm text-on-surface-variant text-right whitespace-nowrap">Stock Final Neto</th>
                  <th scope="col" class="sticky top-0 z-10 bg-surface-container-high px-gutter-md py-3 font-label text-label-sm text-on-surface-variant text-right whitespace-nowrap">Consumo Real</th>
                  <th scope="col" class="sticky top-0 z-10 bg-surface-container-high px-gutter-md py-3 font-label text-label-sm text-on-surface-variant text-right">Variación</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-outline-variant tabular-nums">
                ${rowsHtml || renderEmptyFilterRow(5)}
              </tbody>
            </table>
          </div>
        </article>

        <aside class="xl:col-span-4 flex flex-col gap-gutter-md">
          <article class="bg-surface-container border border-outline-variant hover:border-outline qp-transition rounded-md p-gutter-md flex flex-col gap-gutter-md">
            <header class="flex items-center justify-between">
              <h3 class="font-title text-title-md text-on-surface">Columna Stock Final Neto</h3>
              <span class="font-label text-label-sm text-on-surface-variant tabular-nums">${sortedItems.length} filas</span>
            </header>
            <p class="font-body text-xs sm:text-sm text-on-surface-variant">Valores numéricos listos para pegar en la plantilla de IZI Soluciones. Siempre incluye todos los insumos en secuencia IZI.</p>
            <div class="bg-surface border border-outline-variant rounded p-3 flex flex-col gap-1.5 max-h-96 overflow-y-auto tabular-nums">
              ${columnPreview}
            </div>
          </article>
          ${alertCard}
        </aside>
      </section>
    `;
  }

  function renderDespachosSection() {
    const branchesById = Object.fromEntries(branches.map((b) => [b.id, b]));
    const filteredItems = state.items.filter(
      (it) => state.dispatchPlanaFilter === 0 || Number(it.plana) === state.dispatchPlanaFilter
    );

    const itemRows = filteredItems
      .map((item) => {
        const val = state.dispatchDraftQty[item.id] ?? '';
        const step = item.allows_fractions ? '0.5' : '1';
        return `
          <tr class="hover:bg-surface-container-high qp-transition">
            <td class="px-gutter-md py-2 font-label text-label-sm text-on-surface-variant whitespace-nowrap">Plana ${item.plana}</td>
            <td class="px-gutter-md py-2 font-body text-xs sm:text-sm text-on-surface">${escapeHtml(item.name)}</td>
            <td class="px-gutter-md py-2 font-label text-label-sm text-on-surface-variant whitespace-nowrap">${escapeHtml(formatUnit(item.base_unit))}</td>
            <td class="px-gutter-md py-2 text-right">
              <input type="number" min="0" step="${step}" inputmode="decimal" data-dispatch-qty="${escapeHtml(item.id)}" aria-label="Cantidad a enviar de ${escapeHtml(item.name)}" value="${escapeHtml(val)}" placeholder="0" class="w-28 px-2.5 py-1.5 rounded bg-surface border border-outline-variant hover:border-outline text-right font-body text-xs sm:text-sm text-on-surface tabular-nums qp-transition focus:outline-none focus:border-primary" />
            </td>
          </tr>
        `;
      })
      .join('');

    const recentDispatches = state.dispatchesToday
      .map((d) => {
        const br = branchesById[d.branch_id];
        const statusCls =
          d.status === 'recibido_ok'
            ? 'bg-success text-on-success'
            : d.status === 'con_observacion'
            ? 'bg-error text-on-error'
            : 'bg-surface-container-high border border-outline-variant text-primary';
        return `
          <div class="flex items-center justify-between gap-2 bg-surface border border-outline-variant hover:border-outline qp-transition rounded px-3 py-2.5">
            <div class="flex flex-col min-w-0">
              <span class="font-label text-label-md text-on-surface truncate">${escapeHtml(br?.code || 'SUC')} · ${escapeHtml(formatDispatchType(d.dispatch_type))}</span>
              <span class="font-label text-label-sm text-on-surface-variant tabular-nums">Enviado: ${escapeHtml(formatBoliviaTime(d.sent_at))}</span>
            </div>
            <span class="px-2 py-0.5 rounded-sm ${statusCls} font-label text-label-sm whitespace-nowrap">${escapeHtml(formatDispatchStatus(d.status))}</span>
          </div>
        `;
      })
      .join('');

    return `
      <section class="grid grid-cols-1 xl:grid-cols-12 gap-gutter-md items-start">
        <article class="xl:col-span-8 min-w-0 bg-surface-container border border-outline-variant hover:border-outline qp-transition rounded-md overflow-hidden flex flex-col">
          <header class="px-gutter-md py-3.5 border-b border-outline-variant flex flex-wrap items-center justify-between gap-gutter-sm">
            <div class="flex flex-wrap items-center gap-gutter-sm">
              <h2 class="font-headline text-title-md text-on-surface">Nuevo Despacho a Sucursal</h2>
              <select id="dispatch-branch-select" aria-label="Sucursal destino" class="px-3 py-1.5 rounded bg-surface border border-outline-variant hover:border-outline font-label text-xs sm:text-sm text-primary qp-transition focus:outline-none focus:border-primary">
                ${branches
                  .map(
                    (b) =>
                      `<option value="${escapeHtml(b.id)}" ${b.id === state.selectedBranchId ? 'selected' : ''}>${escapeHtml(b.name)}</option>`
                  )
                  .join('')}
              </select>
              <select id="dispatch-type-select" aria-label="Tipo de despacho" class="px-3 py-1.5 rounded bg-surface border border-outline-variant hover:border-outline font-label text-xs sm:text-sm text-on-surface qp-transition focus:outline-none focus:border-primary">
                <option value="almacen_manana" ${state.dispatchType === 'almacen_manana' ? 'selected' : ''}>Almacén Mañana</option>
                <option value="compra_proveedor" ${state.dispatchType === 'compra_proveedor' ? 'selected' : ''}>Compra Proveedor</option>
              </select>
            </div>
            <div class="flex items-center gap-1" role="group" aria-label="Filtrar por plana">
              ${[0, 1, 2, 3]
                .map((p) => {
                  const active = state.dispatchPlanaFilter === p;
                  const cls = active
                    ? 'bg-primary text-on-primary border border-primary'
                    : 'bg-surface border border-outline-variant text-on-surface-variant hover:text-on-surface hover:border-outline';
                  return `<button type="button" data-plana-filter="${p}" aria-pressed="${active}" class="px-2.5 py-1 rounded ${cls} font-label text-xs qp-transition qp-press qp-focus-ring">${p === 0 ? 'Todas' : `P${p}`}</button>`;
                })
                .join('')}
            </div>
          </header>

          <div class="max-h-[calc(100vh-320px)] overflow-auto">
            <table class="w-full text-left border-collapse">
              <thead class="sticky top-0 z-10 bg-surface-container-high">
                <tr class="border-b border-outline-variant">
                  <th scope="col" class="sticky top-0 z-10 bg-surface-container-high px-gutter-md py-2.5 font-label text-label-sm text-on-surface-variant">Plana</th>
                  <th scope="col" class="sticky top-0 z-10 bg-surface-container-high px-gutter-md py-2.5 font-label text-label-sm text-on-surface-variant">Insumo</th>
                  <th scope="col" class="sticky top-0 z-10 bg-surface-container-high px-gutter-md py-2.5 font-label text-label-sm text-on-surface-variant">Unidad</th>
                  <th scope="col" class="sticky top-0 z-10 bg-surface-container-high px-gutter-md py-2.5 font-label text-label-sm text-on-surface-variant text-right whitespace-nowrap">Cantidad Enviada</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-outline-variant tabular-nums">
                ${itemRows}
              </tbody>
            </table>
          </div>

          <footer class="px-gutter-md py-3 border-t border-outline-variant flex flex-wrap items-center justify-between gap-gutter-sm">
            <input id="dispatch-note-input" type="text" aria-label="Nota general del despacho" value="${escapeHtml(state.dispatchNote)}" placeholder="Nota general del despacho (opcional)..." class="flex-1 min-w-[200px] min-h-[40px] px-3 py-2 rounded bg-surface border border-outline-variant hover:border-outline font-body text-xs sm:text-sm text-on-surface qp-transition focus:outline-none focus:border-primary" />
            <button id="btn-send-dispatch" ${state.sendingDispatch ? 'disabled' : ''} type="button" class="inline-flex items-center justify-center gap-2 min-h-[40px] px-gutter-md py-2 rounded bg-primary text-on-primary hover:bg-primary-hover font-label text-xs sm:text-sm qp-transition qp-press qp-focus-ring disabled:opacity-50">
              ${state.sendingDispatch ? icons.refresh('w-4 h-4 animate-spin') : icons.truck('w-4 h-4')}
              <span>${state.sendingDispatch ? 'Enviando...' : 'Enviar Despacho a Sucursal'}</span>
            </button>
          </footer>
        </article>

        <aside class="xl:col-span-4 bg-surface-container border border-outline-variant hover:border-outline qp-transition rounded-md p-gutter-md flex flex-col gap-gutter-sm">
          <h3 class="font-title text-title-md text-on-surface">Despachos del Día (${state.dispatchesToday.length})</h3>
          ${recentDispatches || '<p class="font-body text-xs sm:text-sm text-on-surface-variant">Aún no hay despachos enviados en esta fecha.</p>'}
        </aside>
      </section>
    `;
  }

  function renderCierresSection() {
    const branch = selectedBranch();
    const sortedByPlana = [...state.balanceRows].sort((a, b) => Number(a.plana) - Number(b.plana));
    const visibleRows = sortedByPlana.filter((r) => {
      if (state.tableFilterPlana !== 0 && Number(r.plana) !== state.tableFilterPlana) return false;
      if (state.onlyMovementCierres) {
        return hasMovement(r.inicio_hoy, r.despacho_hoy, r.fin_hoy, r.consumo_real);
      }
      return true;
    });

    const rowsHtml = visibleRows
      .map(
        (r) => `
        <tr class="hover:bg-surface-container-high qp-transition">
          <td class="px-gutter-md py-2.5 font-label text-label-sm text-on-surface-variant whitespace-nowrap">Plana ${r.plana}</td>
          <td class="px-gutter-md py-2.5 font-body text-xs sm:text-sm text-on-surface">${escapeHtml(r.item_name)}</td>
          <td class="px-gutter-md py-2.5 font-body text-xs sm:text-sm text-on-surface-variant text-right tabular-nums">${escapeHtml(formatQty(r.fin_ayer, r.base_unit))}</td>
          <td class="px-gutter-md py-2.5 font-body text-xs sm:text-sm text-on-surface-variant text-right tabular-nums">+${escapeHtml(formatQty(r.despacho_hoy, r.base_unit))}</td>
          <td class="px-gutter-md py-2.5 font-label text-label-md text-on-surface text-right tabular-nums">${escapeHtml(formatQty(r.inicio_hoy, r.base_unit))}</td>
          <td class="px-gutter-md py-2.5 font-label text-label-md text-primary text-right tabular-nums">${escapeHtml(formatQty(r.fin_hoy, r.base_unit))}</td>
          <td class="px-gutter-md py-2.5 font-label text-label-md text-on-surface text-right tabular-nums">${escapeHtml(formatQty(r.consumo_real, r.base_unit))}</td>
        </tr>
      `
      )
      .join('');

    const emptyRow =
      sortedByPlana.length === 0
        ? '<tr><td colspan="7" class="px-gutter-md py-10 text-center font-body text-xs sm:text-sm text-on-surface-variant">La sucursal seleccionada no tiene turno registrado para esta fecha.</td></tr>'
        : renderEmptyFilterRow(7);

    return `
      ${renderBranchStrip()}
      <article class="min-w-0 bg-surface-container border border-outline-variant hover:border-outline qp-transition rounded-md overflow-hidden">
        <header class="px-gutter-md py-3.5 border-b border-outline-variant flex flex-wrap items-center justify-between gap-gutter-sm">
          <h2 class="font-headline text-title-md text-on-surface">Balance de 3 Planas — ${escapeHtml(branch?.name || '')}</h2>
          <span class="font-pixel tracking-wider text-xs text-primary">${escapeHtml(formatBoliviaDisplayDate(state.selectedDate))}</span>
        </header>
        ${renderTableFilters('cierres', visibleRows.length, sortedByPlana.length)}
        <div class="max-h-[calc(100vh-280px)] overflow-auto rounded-lg border border-outline-variant m-gutter-sm sm:m-gutter-md">
          <table class="w-full text-left border-collapse">
            <thead class="sticky top-0 z-10 bg-surface-container-high">
              <tr class="border-b border-outline-variant">
                <th scope="col" class="sticky top-0 z-10 bg-surface-container-high px-gutter-md py-3 font-label text-label-sm text-on-surface-variant">Plana</th>
                <th scope="col" class="sticky top-0 z-10 bg-surface-container-high px-gutter-md py-3 font-label text-label-sm text-on-surface-variant">Insumo</th>
                <th scope="col" class="sticky top-0 z-10 bg-surface-container-high px-gutter-md py-3 font-label text-label-sm text-on-surface-variant text-right whitespace-nowrap">Fin Ayer</th>
                <th scope="col" class="sticky top-0 z-10 bg-surface-container-high px-gutter-md py-3 font-label text-label-sm text-on-surface-variant text-right">Despacho</th>
                <th scope="col" class="sticky top-0 z-10 bg-surface-container-high px-gutter-md py-3 font-label text-label-sm text-on-surface-variant text-right whitespace-nowrap">Inicio Hoy</th>
                <th scope="col" class="sticky top-0 z-10 bg-surface-container-high px-gutter-md py-3 font-label text-label-sm text-on-surface-variant text-right whitespace-nowrap">Fin Hoy</th>
                <th scope="col" class="sticky top-0 z-10 bg-surface-container-high px-gutter-md py-3 font-label text-label-sm text-on-surface-variant text-right whitespace-nowrap">Consumo Real</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-outline-variant tabular-nums">
              ${rowsHtml || emptyRow}
            </tbody>
          </table>
        </div>
      </article>
    `;
  }

  function renderCatalogoSection() {
    const canEdit = profile.role === 'admin';
    const contRows = state.containers
      .map(
        (c) => `
        <tr>
          <td class="px-gutter-md py-2.5 font-label text-label-sm text-primary">${escapeHtml(c.code)}</td>
          <td class="px-gutter-md py-2.5 font-body text-body-md text-on-surface">${escapeHtml(c.name)}</td>
          <td class="px-gutter-md py-2.5 text-right tabular-nums font-body text-body-md text-on-surface">
            ${
              canEdit
                ? `<input type="number" step="1" min="0" data-edit-tare="${escapeHtml(c.id)}" value="${escapeHtml(c.tare_grams)}" class="w-24 px-2 py-1 rounded bg-surface border border-outline-variant text-right text-on-surface" />`
                : escapeHtml(formatQty(c.tare_grams, 'g'))
            }
          </td>
          <td class="px-gutter-md py-2.5 text-right tabular-nums font-body text-body-md text-on-surface">
            ${
              canEdit
                ? `<input type="number" step="1" min="0" data-edit-unitw="${escapeHtml(c.id)}" value="${escapeHtml(c.net_unit_weight_grams)}" class="w-24 px-2 py-1 rounded bg-surface border border-outline-variant text-right text-on-surface" />`
                : escapeHtml(formatQty(c.net_unit_weight_grams, 'g'))
            }
          </td>
          ${
            canEdit
              ? `<td class="px-gutter-md py-2.5 text-right"><button type="button" data-save-container="${escapeHtml(c.id)}" class="px-2.5 py-1 rounded bg-primary text-on-primary hover:bg-primary-hover font-label text-label-sm qp-transition qp-press qp-focus-ring">Guardar</button></td>`
              : ''
          }
        </tr>
      `
      )
      .join('');

    const itemRows = state.items
      .map(
        (it) => `
        <tr>
          <td class="px-gutter-md py-2.5 font-label text-label-sm text-on-surface-variant tabular-nums">${it.izi_sort_order}</td>
          <td class="px-gutter-md py-2.5 font-body text-body-md text-on-surface">${escapeHtml(it.name)}</td>
          <td class="px-gutter-md py-2.5 font-label text-label-sm text-on-surface-variant">${escapeHtml(it.izi_name || '')}</td>
          <td class="px-gutter-md py-2.5 font-label text-xs text-primary">${escapeHtml(it.ui_group || 'General')}</td>
          <td class="px-gutter-md py-2.5 font-label text-label-sm text-on-surface-variant">Plana ${it.plana} (${escapeHtml(formatUnit(it.base_unit))})</td>
          <td class="px-gutter-md py-2.5 text-right tabular-nums font-body text-body-md text-on-surface">
            ${
              canEdit
                ? `<input type="number" step="0.5" min="0" data-edit-merma="${escapeHtml(it.id)}" value="${escapeHtml(it.merma_threshold_pct)}" class="w-20 px-2 py-1 rounded bg-surface border border-outline-variant text-right text-on-surface" />`
                : `${escapeHtml(it.merma_threshold_pct)}%`
            }
          </td>
          ${
            canEdit
              ? `<td class="px-gutter-md py-2.5 text-right"><button type="button" data-save-item="${escapeHtml(it.id)}" class="px-2.5 py-1 rounded bg-primary text-on-primary hover:bg-primary-hover font-label text-label-sm qp-transition qp-press qp-focus-ring">Guardar</button></td>`
              : ''
          }
        </tr>
      `
      )
      .join('');

    return `
      <div class="flex flex-col gap-gutter-lg">
        <article class="bg-surface-container border border-outline-variant rounded-md overflow-hidden">
          <header class="px-gutter-md py-3 border-b border-outline-variant flex items-center justify-between">
            <h2 class="font-headline text-title-md text-on-surface">Envases y Taras (${state.containers.length})</h2>
            <span class="font-label text-label-sm text-on-surface-variant">${canEdit ? 'Modo edición Admin' : 'Solo lectura (Almacén)'}</span>
          </header>
          <div class="overflow-x-auto">
            <table class="w-full text-left border-collapse">
              <thead>
                <tr class="bg-surface-container-high border-b border-outline-variant">
                  <th class="px-gutter-md py-2.5 font-label text-label-sm text-on-surface-variant">Código</th>
                  <th class="px-gutter-md py-2.5 font-label text-label-sm text-on-surface-variant">Envase</th>
                  <th class="px-gutter-md py-2.5 font-label text-label-sm text-on-surface-variant text-right">Tara (g)</th>
                  <th class="px-gutter-md py-2.5 font-label text-label-sm text-on-surface-variant text-right">Peso Neto Unidad (g)</th>
                  ${canEdit ? '<th class="px-gutter-md py-2.5"></th>' : ''}
                </tr>
              </thead>
              <tbody class="divide-y divide-outline-variant">${contRows}</tbody>
            </table>
          </div>
        </article>

        <article class="bg-surface-container border border-outline-variant rounded-md overflow-hidden">
          <header class="px-gutter-md py-3 border-b border-outline-variant flex items-center justify-between">
            <h2 class="font-headline text-title-md text-on-surface">Catálogo de Insumos (${state.items.length})</h2>
            <span class="font-label text-label-sm text-on-surface-variant">Umbral merma por insumo</span>
          </header>
          <div class="overflow-x-auto">
            <table class="w-full text-left border-collapse">
              <thead>
                <tr class="bg-surface-container-high border-b border-outline-variant">
                  <th class="px-gutter-md py-2.5 font-label text-label-sm text-on-surface-variant">IZI</th>
                  <th class="px-gutter-md py-2.5 font-label text-label-sm text-on-surface-variant">Insumo</th>
                  <th class="px-gutter-md py-2.5 font-label text-label-sm text-on-surface-variant">Nombre IZI</th>
                  <th class="px-gutter-md py-2.5 font-label text-label-sm text-on-surface-variant">Envase / Grupo</th>
                  <th class="px-gutter-md py-2.5 font-label text-label-sm text-on-surface-variant">Plana / Unidad</th>
                  <th class="px-gutter-md py-2.5 font-label text-label-sm text-on-surface-variant text-right">Umbral Merma</th>
                  ${canEdit ? '<th class="px-gutter-md py-2.5"></th>' : ''}
                </tr>
              </thead>
              <tbody class="divide-y divide-outline-variant">${itemRows}</tbody>
            </table>
          </div>
        </article>
      </div>
    `;
  }

  function render() {
    const navItems = [
      { key: 'despachos', label: 'Despachos Mañana', icon: icons.truck('w-4 h-4 shrink-0') },
      { key: 'cierres', label: 'Cierres por Sucursal', icon: icons.store('w-4 h-4 shrink-0') },
      { key: 'izi', label: 'Modo IZI Soluciones', icon: icons.table('w-4 h-4 shrink-0') },
      { key: 'catalogo', label: 'Catálogo y Taras', icon: icons.scale('w-4 h-4 shrink-0') },
    ];

    const prevScrollTop = root.querySelector('#wh-main-panel')?.scrollTop || 0;

    const navSidebarHtml = navItems
      .map((item) => {
        const active = item.key === state.section;
        const cls = active
          ? 'bg-surface-container-high border border-primary text-primary'
          : 'text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high border border-transparent';
        return `
          <button type="button" data-wh-section="${item.key}" aria-current="${active ? 'page' : 'false'}" class="w-full text-left flex items-center gap-2.5 px-3 py-2 rounded ${cls} font-label text-xs sm:text-sm qp-transition qp-press qp-focus-ring">
            ${item.icon}
            <span class="truncate">${escapeHtml(item.label)}</span>
          </button>
        `;
      })
      .join('');

    const navHorizontalHtml = navItems
      .map((item) => {
        const active = item.key === state.section;
        const cls = active
          ? 'bg-surface-container-high border border-primary text-primary'
          : 'bg-surface border border-outline-variant text-on-surface-variant hover:text-on-surface hover:border-outline';
        return `
          <button type="button" data-wh-section="${item.key}" aria-current="${active ? 'page' : 'false'}" class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded ${cls} font-label text-xs whitespace-nowrap shrink-0 qp-transition qp-press qp-focus-ring">
            ${item.icon}
            <span>${escapeHtml(item.label)}</span>
          </button>
        `;
      })
      .join('');

    const closedCount = branches.filter((b) => {
      const st = state.shiftsByBranch[b.id]?.status;
      return st === 'cerrado' || st === 'en_revision' || st === 'aprobado';
    }).length;

    let workspaceBody = '';
    if (state.loading) {
      workspaceBody = `
        <div class="bg-surface-container border border-outline-variant rounded-lg p-6 flex items-center justify-center gap-2 text-on-surface-variant text-xs sm:text-sm">
          <span class="text-primary animate-spin">${icons.refresh('w-4 h-4')}</span>
          <span>Cargando consolidado de Almacén Central...</span>
        </div>
      `;
    } else if (state.error) {
      workspaceBody = `<div class="bg-error text-on-error rounded-lg p-4 text-xs sm:text-sm">${escapeHtml(state.error)}</div>`;
    } else if (state.section === 'despachos') {
      workspaceBody = renderDespachosSection();
    } else if (state.section === 'cierres') {
      workspaceBody = renderCierresSection();
    } else if (state.section === 'catalogo') {
      workspaceBody = renderCatalogoSection();
    } else {
      workspaceBody = renderIziSection();
    }

    const adminSwitchHtml = renderAdminSwitch ? renderAdminSwitch() : '';
    const showTableActions = state.section === 'cierres' || state.section === 'izi';
    const tableActionsHtml = showTableActions
      ? `
              <button id="btn-wh-export-excel" ${state.exportingExcel ? 'disabled' : ''} type="button" class="inline-flex items-center gap-1.5 px-3 py-2 rounded bg-surface-container border border-outline-variant text-on-surface hover:border-primary font-label text-xs sm:text-sm qp-transition qp-press qp-focus-ring disabled:opacity-50">
                ${state.exportingExcel ? icons.refresh('w-4 h-4 animate-spin text-primary') : icons.fileSpreadsheet('w-4 h-4 text-on-surface-variant')}
                <span>${state.exportingExcel ? 'Generando...' : 'Exportar Excel (.xlsx)'}</span>
              </button>
              <button id="btn-wh-copy-izi" type="button" class="inline-flex items-center gap-1.5 px-3 py-2 rounded bg-primary text-on-primary hover:bg-primary-hover font-label text-xs sm:text-sm qp-transition qp-press qp-focus-ring">
                ${icons.copy('w-4 h-4')}
                <span>${state.copiedIzi ? 'Columna Copiada' : 'Copiar Columna para IZI'}</span>
              </button>`
      : '';

    root.innerHTML = `
      <div class="min-h-screen lg:min-h-0 flex flex-col lg:flex-row lg:h-screen lg:overflow-hidden bg-surface text-on-surface overflow-x-hidden">
        <aside class="hidden lg:flex w-60 shrink-0 h-screen bg-surface-container border-r border-outline-variant p-4 flex-col justify-between gap-6">
          <div class="flex flex-col gap-5">
            <div class="pb-4 border-b border-outline-variant">
              ${renderBrandLogo({
                variant: 'warehouse',
                title: 'Queen Pizza',
                subtitle: 'Almacén Central',
              })}
            </div>
            <nav aria-label="Navegación principal" class="flex flex-col gap-1.5">
              ${navSidebarHtml}
            </nav>
          </div>

          <div class="pt-4 border-t border-outline-variant flex flex-col gap-3">
            <div class="flex items-center justify-between">
              <div class="flex flex-col">
                <span class="font-label text-xs text-on-surface">Estado Turnos</span>
                <span class="font-label text-xs text-on-surface-variant tabular-nums">${closedCount} de ${branches.length} sucursales</span>
              </div>
              <span class="w-2.5 h-2.5 rounded-full bg-primary" aria-hidden="true"></span>
            </div>
            <button id="btn-wh-logout" type="button" class="w-full inline-flex items-center justify-center gap-2 px-3 py-2 rounded bg-surface border border-outline-variant text-on-surface-variant hover:text-on-surface hover:border-outline font-label text-xs qp-transition qp-press qp-focus-ring">
              ${icons.logout('w-4 h-4')}
              <span>Cerrar sesión</span>
            </button>
          </div>
        </aside>

        <main id="wh-main-panel" class="flex-1 min-w-0 lg:overflow-y-auto px-3 sm:px-5 lg:px-6 pb-4 sm:pb-5 lg:pb-6 flex flex-col gap-4 sm:gap-5">
          <header class="sticky top-0 z-30 -mx-3 sm:-mx-5 lg:-mx-6 px-3 sm:px-5 lg:px-6 py-2.5 sm:py-3 bg-surface/80 backdrop-blur-md border-b-0 flex flex-wrap items-center gap-x-3 gap-y-2 after:content-[''] after:absolute after:inset-x-0 after:top-full after:h-4 after:bg-gradient-to-b after:from-surface/75 after:to-transparent after:pointer-events-none">
            <div class="lg:hidden w-full flex items-center justify-between gap-2 min-w-0">
              <div class="min-w-0 flex-1 overflow-hidden">
                ${renderBrandLogo({
                  variant: 'kitchen',
                  title: 'Queen Pizza',
                  badge: 'ALMACÉN',
                })}
              </div>
              <div class="flex items-center gap-2 shrink-0">
                <span class="px-2.5 py-1 rounded-full bg-surface-container border border-outline-variant font-label text-xs text-on-surface-variant tabular-nums whitespace-nowrap">
                  ${closedCount}/${branches.length} cierres
                </span>
                <button id="btn-wh-logout-mobile" type="button" aria-label="Cerrar sesión" class="w-9 h-9 inline-flex items-center justify-center rounded bg-surface-container border border-outline-variant text-on-surface-variant hover:text-on-surface hover:border-outline qp-transition qp-press qp-focus-ring">
                  ${icons.logout('w-4 h-4')}
                </button>
              </div>
            </div>

            <div class="hidden lg:flex flex-col gap-0.5 min-w-0 shrink-0">
              <div class="flex items-center gap-2 min-w-0">
                <h1 class="font-headline font-bold uppercase text-base text-primary tracking-wide whitespace-nowrap">ALMACÉN CENTRAL</h1>
              </div>
              <p class="hidden 2xl:block font-body text-xs text-on-surface-variant">Despachos matutinos, control de cierres y exportación IZI Soluciones.</p>
            </div>

            ${adminSwitchHtml ? `<div class="max-w-full overflow-x-auto no-scrollbar">${adminSwitchHtml}</div>` : ''}

            <div class="flex flex-wrap items-center justify-end gap-2 w-full lg:w-auto lg:ml-auto">
              <label id="wh-date-trigger" class="relative inline-flex items-center gap-1.5 px-3 py-2 rounded bg-surface-container border border-outline-variant hover:border-primary text-on-surface cursor-pointer qp-transition">
                ${icons.calendar('w-3.5 h-3.5 text-primary shrink-0')}
                <span class="font-pixel tracking-wider text-xs text-on-surface whitespace-nowrap">${escapeHtml(formatBoliviaDisplayDate(state.selectedDate))}</span>
                <input id="wh-date-picker" type="date" aria-label="Fecha de trabajo" value="${escapeHtml(state.selectedDate)}" class="absolute inset-0 w-full h-full opacity-0 cursor-pointer" />
              </label>${tableActionsHtml}
            </div>
          </header>

          <nav aria-label="Navegación principal móvil" class="lg:hidden flex items-center gap-1.5 overflow-x-auto no-scrollbar -mt-1 pb-0.5">
            ${navHorizontalHtml}
          </nav>

          ${workspaceBody}
        </main>
      </div>
    `;

    if (prevScrollTop > 0) {
      const panel = root.querySelector('#wh-main-panel');
      if (panel) panel.scrollTop = prevScrollTop;
    }

    bindEvents();
  }

  function bindEvents() {
    root.querySelector('#btn-wh-logout')?.addEventListener('click', () => onSignOut());
    root.querySelector('#btn-wh-logout-mobile')?.addEventListener('click', () => onSignOut());

    root.querySelectorAll('[data-wh-section]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.section = btn.getAttribute('data-wh-section');
        render();
      });
    });

    const whDatePicker = root.querySelector('#wh-date-picker');
    root.querySelector('#wh-date-trigger')?.addEventListener('click', () => {
      if (whDatePicker && typeof whDatePicker.showPicker === 'function') {
        try {
          whDatePicker.showPicker();
        } catch {
          // Navegadores que abren el picker de forma nativa
        }
      }
    });
    whDatePicker?.addEventListener('change', (e) => {
      state.selectedDate = e.target.value || getBoliviaDateISO();
      loadAllData();
    });

    root.querySelectorAll('[data-table-plana]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.tableFilterPlana = Number(btn.getAttribute('data-table-plana')) || 0;
        render();
      });
    });
    root.querySelector('#wh-toggle-movement')?.addEventListener('click', (e) => {
      const target = e.currentTarget.getAttribute('data-wh-movement');
      if (target === 'cierres') state.onlyMovementCierres = !state.onlyMovementCierres;
      else state.onlyMovementIzi = !state.onlyMovementIzi;
      render();
    });
    root.querySelectorAll('[data-wh-clear-filters]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.tableFilterPlana = 0;
        if (state.section === 'cierres') state.onlyMovementCierres = false;
        else state.onlyMovementIzi = false;
        render();
      });
    });

    root.querySelectorAll('[data-select-branch]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        state.selectedBranchId = btn.getAttribute('data-select-branch');
        await loadBalanceForSelectedBranch();
        render();
      });
    });

    root.querySelector('#btn-wh-copy-izi')?.addEventListener('click', async () => {
      const balByItem = Object.fromEntries(state.balanceRows.map((r) => [r.item_id, r]));
      const sortedItems = [...state.items].sort(
        (a, b) => Number(a.izi_sort_order || 9999) - Number(b.izi_sort_order || 9999)
      );
      const columnText = sortedItems.map((it) => String(balByItem[it.id]?.fin_hoy ?? 0)).join('\n');
      try {
        await navigator.clipboard.writeText(columnText);
        state.copiedIzi = true;
        showToast({ type: 'success', message: 'Columna copiada al portapapeles para IZI.' });
        render();
        setTimeout(() => {
          if (!destroyed) {
            state.copiedIzi = false;
            render();
          }
        }, 1800);
      } catch {
        showToast({ type: 'error', message: 'El navegador bloqueó el acceso al portapapeles.' });
      }
    });

    root.querySelector('#btn-wh-export-excel')?.addEventListener('click', async () => {
      const shift = state.shiftsByBranch[state.selectedBranchId];
      if (!shift) {
        showToast({ type: 'error', message: 'La sucursal seleccionada no tiene turno para exportar.' });
        return;
      }
      state.exportingExcel = true;
      render();
      try {
        const token = await getAccessToken();
        const filename = await downloadAuthenticatedExcel({
          shiftId: shift.id,
          mode: 'branch',
          accessToken: token,
          fallbackDate: state.selectedDate,
        });
        showToast({ type: 'success', message: `Archivo descargado: ${filename}` });
      } catch (err) {
        showToast({ type: 'error', message: err?.message || 'Error al descargar Excel.' });
      } finally {
        state.exportingExcel = false;
        render();
      }
    });

    // Despachos Mañana
    root.querySelector('#dispatch-branch-select')?.addEventListener('change', (e) => {
      state.selectedBranchId = e.target.value;
    });
    root.querySelector('#dispatch-type-select')?.addEventListener('change', (e) => {
      state.dispatchType = e.target.value;
    });
    root.querySelector('#dispatch-note-input')?.addEventListener('input', (e) => {
      state.dispatchNote = e.target.value;
    });
    root.querySelectorAll('[data-plana-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.dispatchPlanaFilter = Number(btn.getAttribute('data-plana-filter'));
        render();
      });
    });
    root.querySelectorAll('[data-dispatch-qty]').forEach((input) => {
      input.addEventListener('input', (e) => {
        const id = e.target.getAttribute('data-dispatch-qty');
        state.dispatchDraftQty[id] = Math.max(0, Number(e.target.value) || 0);
      });
    });

    root.querySelector('#btn-send-dispatch')?.addEventListener('click', async () => {
      const lines = Object.entries(state.dispatchDraftQty).filter(([, qty]) => Number(qty) > 0);
      if (lines.length === 0) {
        showToast({ type: 'error', message: 'Ingresa al menos un insumo con cantidad mayor a 0.' });
        return;
      }

      state.sendingDispatch = true;
      render();
      try {
        const targetShift = await getOrCreateTodayShift(supabase, state.selectedBranchId, profile.id);
        const { data: dispatchRow, error: dispErr } = await supabase
          .from('dispatches')
          .insert({
            shift_id: targetShift.id,
            branch_id: state.selectedBranchId,
            dispatch_type: state.dispatchType,
            status: 'enviado',
            sent_by: profile.id,
            general_note: state.dispatchNote || null,
          })
          .select('*')
          .single();
        if (dispErr) throw dispErr;

        const dispatchItemsPayload = lines.map(([itemId, qty]) => ({
          dispatch_id: dispatchRow.id,
          branch_id: state.selectedBranchId,
          item_id: itemId,
          sent_qty: Number(qty),
          is_checked: false,
        }));

        const { error: diErr } = await supabase.from('dispatch_items').insert(dispatchItemsPayload);
        if (diErr) throw diErr;

        state.dispatchDraftQty = {};
        state.dispatchNote = '';
        showToast({ type: 'success', message: `Despacho enviado (${lines.length} ítems).` });
        await loadAllData();
      } catch (err) {
        showToast({ type: 'error', message: err?.message || 'Error al enviar despacho.' });
      } finally {
        state.sendingDispatch = false;
        render();
      }
    });

    // Edición catálogo (solo Admin)
    root.querySelectorAll('[data-save-container]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.getAttribute('data-save-container');
        const tareVal = Number(root.querySelector(`[data-edit-tare="${id}"]`)?.value || 0);
        const unitWVal = Number(root.querySelector(`[data-edit-unitw="${id}"]`)?.value || 0);
        const { error } = await supabase
          .from('containers')
          .update({ tare_grams: tareVal, net_unit_weight_grams: unitWVal })
          .eq('id', id);
        showToast(
          error
            ? { type: 'error', message: error.message }
            : { type: 'success', message: 'Envase actualizado correctamente.' }
        );
        await loadAllData();
      });
    });
    root.querySelectorAll('[data-save-item]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.getAttribute('data-save-item');
        const mermaVal = Number(root.querySelector(`[data-edit-merma="${id}"]`)?.value || 8);
        const { error } = await supabase
          .from('items')
          .update({ merma_threshold_pct: mermaVal })
          .eq('id', id);
        showToast(
          error
            ? { type: 'error', message: error.message }
            : { type: 'success', message: 'Umbral de merma actualizado.' }
        );
        await loadAllData();
      });
    });
  }

  loadAllData();

  return () => {
    destroyed = true;
  };
}
