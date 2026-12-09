import { renderBrandLogo } from '../components/BrandLogo.js';
import { showToast } from '../components/Toast.js';
import { icons } from '../lib/icons.js';
import { getAccessToken } from '../lib/supabaseClient.js';
import {
  downloadAuthenticatedExcel,
  escapeHtml,
  formatBoliviaDisplayDate,
  formatBoliviaTime,
  formatPct,
  formatQty,
  getBoliviaDateISO,
} from '../lib/utils.js';

function getFlagBadgeClass(flag) {
  if (flag === 'OK') return 'bg-success text-on-success';
  if (flag === 'SIN_RECETA') return 'bg-surface-container-high border border-primary text-primary';
  return 'bg-error text-on-error';
}

function getHumanBadgeClass(humanStatus) {
  if (humanStatus === 'APROBADO') return 'bg-success text-on-success';
  if (humanStatus === 'INVESTIGAR') return 'bg-error text-on-error';
  if (humanStatus === 'AJUSTADO') return 'bg-primary text-on-primary';
  return 'bg-surface-container-high border border-outline-variant text-on-surface-variant';
}

function formatVerdictLabel(verdict) {
  if (verdict === 'EN_REVISION') return 'EN REVISIÓN';
  return String(verdict || 'PENDIENTE');
}

function formatShiftStateLabel(status) {
  const map = {
    abierto: 'Abierto',
    despacho_recibido: 'Despacho recibido',
    pre_inventario: 'Pre-inventario',
    cerrado: 'Cerrado',
    en_revision: 'En revisión',
    aprobado: 'Aprobado',
  };
  return map[status] || String(status || '');
}

function formatChannelLabel(channel) {
  if (channel === 'apps_script_gmail') return 'Correo (Apps Script)';
  if (channel === 'telegram') return 'Telegram';
  if (channel === 'webhook') return 'Webhook';
  return String(channel || '');
}

/**
 * Monta la vista Gerencia / Auditoria IA con control Human-in-the-Loop.
 * @param {HTMLElement} root
 * @param {{
 *   supabase: import('@supabase/supabase-js').SupabaseClient,
 *   profile: Record<string, any>,
 *   branches: Array<Record<string, any>>,
 *   onSignOut: () => Promise<void> | void
 * }} props
 * @returns {() => void}
 */
function renderMermaCell(mermaPct, flag) {
  if (mermaPct === null || mermaPct === undefined || !Number.isFinite(Number(mermaPct))) {
    return `<span class="text-on-surface-variant">—</span>`;
  }
  const pct = Number(mermaPct);
  const isCritical =
    pct > 8 ||
    flag === 'MERMA_ALTA' ||
    flag === 'PESO_NEGATIVO' ||
    flag === 'CONSUMO_NEGATIVO';
  const isWarning = !isCritical && pct >= 5;
  const barCls = isCritical ? 'bg-error' : isWarning ? 'bg-primary' : 'bg-success';
  const txtCls = isCritical ? 'text-error' : isWarning ? 'text-primary' : 'text-on-surface';
  const barWidth = pct === 0 ? 0 : Math.min(100, Math.max(8, Math.round((Math.abs(pct) / 12) * 100)));

  return `
    <div class="inline-flex items-center justify-end gap-2">
      <div class="w-14 h-1.5 rounded-full bg-surface-container-highest overflow-hidden shrink-0" aria-hidden="true">
        <div class="h-full rounded-full ${barCls} qp-transition" style="width: ${barWidth}%"></div>
      </div>
      <span class="${txtCls} tabular-nums">${escapeHtml(formatPct(pct))}</span>
    </div>
  `;
}

function parseAnomalyDetail(rawDetail) {
  const text = String(rawDetail || '').trim();
  if (!text) return { fact: '', hypothesis: '' };

  const hypoMatch = text.match(/Hip[oó]tesis(?:\s+operativa)?\s*:\s*/i);
  let factPart = text;
  let hypoPart = '';

  if (hypoMatch && hypoMatch.index !== undefined) {
    factPart = text.slice(0, hypoMatch.index).trim();
    hypoPart = text.slice(hypoMatch.index + hypoMatch[0].length).trim();
  }

  factPart = factPart
    .replace(/^Hecho\s*(verificado\s*)?(por\s*Python|\(Python\))\s*:\s*/i, '')
    .trim();
  hypoPart = hypoPart.replace(/^Hip[oó]tesis\s*(operativa)?\s*:\s*/i, '').trim();
  return { fact: factPart, hypothesis: hypoPart };
}

function renderAnomalyCard(anomaly) {
  const flag = String(anomaly?.code || 'ANOMALIA').trim().toUpperCase();
  const title = anomaly?.title || anomaly?.item_name || flag;
  const { fact, hypothesis } = parseAnomalyDetail(anomaly?.detail);
  const cleanFact = fact
    .replace(/^Hecho\s*(verificado\s*)?(por\s*Python|\(Python\))\s*:\s*/i, '')
    .trim();
  const cleanHypothesis = hypothesis
    .replace(/^Hip[oó]tesis\s*(operativa)?\s*:\s*/i, '')
    .trim();
  const action = String(anomaly?.recommended_action || '')
    .trim()
    .replace(/^Acci[oó]n\s*(recomendada)?\s*:\s*/i, '')
    .trim();
  const borderAccent = flag === 'SIN_RECETA' ? 'border-l-primary' : 'border-l-error';

  return `
    <li class="bg-surface border border-outline-variant border-l-4 ${borderAccent} rounded-md p-3 flex flex-col gap-1.5">
      <div class="flex flex-wrap items-center gap-2">
        <span class="inline-block px-2 py-0.5 rounded-sm ${getFlagBadgeClass(flag)} font-label text-label-sm shrink-0">${escapeHtml(flag)}</span>
        <strong class="font-title text-sm font-semibold text-on-surface">${escapeHtml(title)}</strong>
      </div>
      ${
        cleanFact
          ? `<p class="font-body text-xs sm:text-sm text-on-surface leading-relaxed"><span class="font-label text-label-sm text-on-surface-variant">Hecho (Python):</span> ${escapeHtml(cleanFact)}</p>`
          : ''
      }
      ${
        cleanHypothesis
          ? `<p class="font-body text-xs sm:text-sm text-on-surface-variant leading-relaxed"><span class="font-label text-label-sm text-on-surface-variant">Hipótesis:</span> ${escapeHtml(cleanHypothesis)}</p>`
          : ''
      }
      ${
        action
          ? `<p class="font-body text-xs sm:text-sm text-primary leading-relaxed"><span class="font-label text-label-sm text-primary">Acción:</span> ${escapeHtml(action)}</p>`
          : ''
      }
    </li>
  `;
}

export function mountAdminAuditPage(root, { supabase, profile, branches, onSignOut, renderAdminSwitch }) {
  const state = {
    selectedDate: getBoliviaDateISO(),
    selectedBranchId: branches[0]?.id || '',
    loading: true,
    error: '',
    shifts: [],
    auditsByShift: {},
    logsByAudit: {},
    balanceFallback: [],
    commentDraft: '',
    hitlLoading: false,
    runningAudit: false,
    reopening: false,
    exportingAll: false,
  };

  let destroyed = false;

  function selectedShift() {
    return state.shifts.find((s) => s.branch_id === state.selectedBranchId) || null;
  }

  function selectedAudit() {
    const shift = selectedShift();
    return shift ? state.auditsByShift[shift.id] || null : null;
  }

  async function loadFallbackBalance() {
    const shift = selectedShift();
    const audit = selectedAudit();
    if (!shift || audit) {
      state.balanceFallback = [];
      return;
    }
    const { data, error } = await supabase.rpc('fn_get_shift_balance', {
      p_shift_id: shift.id,
    });
    if (!error) {
      state.balanceFallback = data || [];
    }
  }

  async function loadDashboard() {
    state.loading = true;
    state.error = '';
    render();

    try {
      const { data: shiftsRows, error: shiftsErr } = await supabase
        .from('daily_shifts')
        .select('*')
        .eq('shift_date', state.selectedDate)
        .order('closed_at', { ascending: false, nullsFirst: false });

      if (destroyed) return;
      if (shiftsErr) throw shiftsErr;

      state.shifts = shiftsRows || [];
      const shiftIds = state.shifts.map((s) => s.id);

      const auditsMap = {};
      const logsMap = {};

      if (shiftIds.length > 0) {
        const { data: auditsRows, error: audErr } = await supabase
          .from('ai_audits')
          .select('*')
          .in('shift_id', shiftIds)
          .order('created_at', { ascending: false });

        if (destroyed) return;
        if (audErr) throw audErr;

        const latestAuditIds = [];
        for (const a of auditsRows || []) {
          if (!auditsMap[a.shift_id]) {
            auditsMap[a.shift_id] = a;
            latestAuditIds.push(a.id);
          }
        }

        if (latestAuditIds.length > 0) {
          const { data: logsRows, error: logsErr } = await supabase
            .from('automation_logs')
            .select('*')
            .in('audit_id', latestAuditIds)
            .order('created_at', { ascending: false });
          if (destroyed) return;
          if (!logsErr) {
            for (const log of logsRows || []) {
              if (!logsMap[log.audit_id]) {
                logsMap[log.audit_id] = [];
              }
              logsMap[log.audit_id].push(log);
            }
          }
        }
      }

      state.auditsByShift = auditsMap;
      state.logsByAudit = logsMap;

      // Priorizar sucursal EN_REVISION o la primera que tenga turno si la actual no tiene
      const hasCurrentShift = state.shifts.some((s) => s.branch_id === state.selectedBranchId);
      if (!hasCurrentShift && state.shifts.length > 0) {
        const inRevisionShift = state.shifts.find(
          (s) => auditsMap[s.id]?.ai_verdict === 'EN_REVISION' || s.status === 'en_revision'
        );
        state.selectedBranchId = (inRevisionShift || state.shifts[0]).branch_id;
      }

      const activeAudit = selectedAudit();
      state.commentDraft = activeAudit?.human_comment || '';
      await loadFallbackBalance();

      if (destroyed) return;
      state.loading = false;
      render();
    } catch (err) {
      if (destroyed) return;
      state.loading = false;
      state.error = err?.message || 'Error cargando tablero de Gerencia IA.';
      render();
    }
  }

  function computeKpis() {
    const totalBranches = branches.length || 6;
    const closedCount = state.shifts.filter((s) =>
      ['cerrado', 'en_revision', 'aprobado'].includes(s.status)
    ).length;
    const closedPct = Math.round((closedCount / totalBranches) * 100);

    const auditsList = Object.values(state.auditsByShift);
    const alertsCount = auditsList.filter((a) => a.ai_verdict === 'EN_REVISION').length;

    const mermas = [];
    for (const a of auditsList) {
      for (const item of a.python_metrics_json?.items_audit || []) {
        if (item.merma_pct !== null && item.merma_pct !== undefined) {
          mermas.push(Number(item.merma_pct));
        }
      }
    }
    const avgMerma =
      mermas.length > 0
        ? mermas.reduce((acc, val) => acc + val, 0) / mermas.length
        : null;

    const latestClosed = state.shifts
      .filter((s) => s.closed_at)
      .sort((a, b) => new Date(b.closed_at).getTime() - new Date(a.closed_at).getTime())[0];

    return {
      totalBranches,
      closedCount,
      closedPct,
      alertsCount,
      avgMerma,
      latestCloseTime: latestClosed ? formatBoliviaTime(latestClosed.closed_at) : '—',
      auditedCount: auditsList.length,
    };
  }

  function renderBranchPills() {
    return branches
      .map((b) => {
        const shift = state.shifts.find((s) => s.branch_id === b.id);
        const audit = shift ? state.auditsByShift[shift.id] : null;
        const isSelected = b.id === state.selectedBranchId;

        const statusTag = audit
          ? formatVerdictLabel(audit.ai_verdict)
          : shift
          ? formatShiftStateLabel(shift.status).toUpperCase()
          : 'SIN TURNO';

        const cls = isSelected
          ? 'bg-surface-container-high border-primary text-primary'
          : 'bg-surface-container border-outline-variant text-on-surface-variant hover:text-on-surface';

        return `
          <button type="button" data-admin-branch="${escapeHtml(b.id)}" class="px-3 py-2 rounded border ${cls} font-label text-label-sm transition-colors duration-state-change">
            ${escapeHtml(b.code)} · ${escapeHtml(statusTag)}
          </button>
        `;
      })
      .join('');
  }

  function renderWebhookLogs(audit) {
    if (!audit) return '';
    const logs = state.logsByAudit[audit.id] || [];
    if (logs.length === 0) {
      return `
        <div class="pt-2 border-t border-outline-variant flex items-center justify-between font-label text-label-sm text-on-surface-variant">
          <span>Estado Webhook / Alertas</span>
          <span>${audit.ai_verdict === 'APROBADO' ? 'Omitido (APROBADO)' : 'Sin registros en automation_logs'}</span>
        </div>
      `;
    }

    const pills = logs
      .map((l) => {
        const badgeCls =
          l.status === 'ok'
            ? 'bg-success text-on-success'
            : l.status === 'error'
            ? 'bg-error text-on-error'
            : 'bg-surface-container-high border border-outline-variant text-on-surface-variant';
        return `<span class="px-2 py-0.5 rounded-sm ${badgeCls} font-label text-label-sm">${escapeHtml(formatChannelLabel(l.channel))}: ${escapeHtml(l.status)}</span>`;
      })
      .join('');

    return `
      <div class="pt-2 border-t border-outline-variant flex flex-wrap items-center justify-between gap-2">
        <span class="font-label text-label-sm text-on-surface-variant">Trazabilidad de Alertas (automation_logs)</span>
        <div class="flex flex-wrap items-center gap-1.5">${pills}</div>
      </div>
    `;
  }

  function renderDetailPanel() {
    const branch = branches.find((b) => b.id === state.selectedBranchId);
    const shift = selectedShift();
    const audit = selectedAudit();

    if (!shift) {
      return `
        <section class="bg-surface-container border border-outline-variant rounded-md p-gutter-xl text-center flex flex-col gap-2">
          <h2 class="font-headline text-title-md text-on-surface inline-flex flex-wrap items-center justify-center gap-2">
            <span>Sucursal ${escapeHtml(branch?.name || '')} sin turno el</span>
            <span class="font-pixel tracking-wider text-xs sm:text-sm text-primary">${escapeHtml(formatBoliviaDisplayDate(state.selectedDate))}</span>
          </h2>
          <p class="font-body text-body-md text-on-surface-variant">Selecciona otra sucursal o cambia la fecha operativa para inspeccionar cierres auditados.</p>
        </section>
      `;
    }

    const itemsAudit = audit?.python_metrics_json?.items_audit || [];
    const anomalies = audit?.anomalies_json || [];
    const verdict = audit?.ai_verdict || (shift.status === 'en_revision' ? 'EN_REVISION' : 'PENDIENTE');
    const verdictBadgeCls =
      verdict === 'APROBADO'
        ? 'bg-success text-on-success'
        : verdict === 'EN_REVISION'
        ? 'bg-error text-on-error'
        : 'bg-surface-container-high border border-outline-variant text-on-surface-variant';

    const summaryBodyHtml = audit
      ? `
        <p class="font-body text-body-md text-on-surface leading-relaxed pt-1">
          ${escapeHtml(audit.ai_summary)}
        </p>
        ${
          anomalies.length > 0
            ? `<ul class="flex flex-col gap-2.5 pt-1">${anomalies.map(renderAnomalyCard).join('')}</ul>`
            : ''
        }
      `
      : `<p class="font-body text-body-md text-on-surface-variant pt-1">Este turno aún no cuenta con auditoría IA ejecutada en ai_audits.</p>`;

    const tableRows = audit
      ? itemsAudit
          .map((it) => {
            const flag = it.python_flag || 'OK';
            const mermaCls =
              flag === 'MERMA_ALTA' || flag === 'PESO_NEGATIVO' || flag === 'CONSUMO_NEGATIVO'
                ? 'text-error'
                : 'text-on-surface';

            return `
              <tr class="hover:bg-surface-container-high qp-transition">
                <td class="px-gutter-md py-3 font-body text-body-md text-on-surface">${escapeHtml(it.item_name)}</td>
                <td class="px-gutter-md py-3 font-body text-body-md text-on-surface-variant text-right tabular-nums">${escapeHtml(formatQty(it.inicio_hoy, it.base_unit))}</td>
                <td class="px-gutter-md py-3 font-body text-body-md text-on-surface text-right tabular-nums">${escapeHtml(formatQty(it.fin_hoy, it.base_unit))}</td>
                <td class="px-gutter-md py-3 font-label text-label-md text-on-surface text-right tabular-nums">${escapeHtml(formatQty(it.consumo_real, it.base_unit))}</td>
                <td class="px-gutter-md py-3 font-body text-body-md text-on-surface-variant text-right tabular-nums">${escapeHtml(formatQty(it.consumo_teorico, it.base_unit))}</td>
                <td class="px-gutter-md py-3 font-label text-label-md text-right">${renderMermaCell(it.merma_pct, flag)}</td>
                <td class="px-gutter-md py-3 text-right">
                  <span class="inline-block px-2 py-0.5 rounded-sm ${getFlagBadgeClass(flag)} font-label text-label-sm">${escapeHtml(flag)}</span>
                </td>
              </tr>
            `;
          })
          .join('')
      : state.balanceFallback
          .map(
            (r) => `
            <tr class="hover:bg-surface-container-high">
              <td class="px-gutter-md py-3 font-body text-body-md text-on-surface">${escapeHtml(r.item_name)}</td>
              <td class="px-gutter-md py-3 font-body text-body-md text-on-surface-variant text-right tabular-nums">${escapeHtml(formatQty(r.inicio_hoy, r.base_unit))}</td>
              <td class="px-gutter-md py-3 font-body text-body-md text-on-surface text-right tabular-nums">${escapeHtml(formatQty(r.fin_hoy, r.base_unit))}</td>
              <td class="px-gutter-md py-3 font-label text-label-md text-on-surface text-right tabular-nums">${escapeHtml(formatQty(r.consumo_real, r.base_unit))}</td>
              <td class="px-gutter-md py-3 font-body text-body-md text-on-surface-variant text-right tabular-nums">—</td>
              <td class="px-gutter-md py-3 font-label text-label-md text-on-surface-variant text-right tabular-nums">—</td>
              <td class="px-gutter-md py-3 text-right"><span class="inline-block px-2 py-0.5 rounded-sm bg-surface-container-high border border-outline-variant font-label text-label-sm text-on-surface-variant">SIN_AUDITAR</span></td>
            </tr>
          `
          )
          .join('');

    return `
      <section aria-label="Detalle de cierre auditado" class="flex flex-col gap-gutter-md">
        <div class="bg-surface-container border border-outline-variant rounded-md p-gutter-md flex flex-wrap items-center justify-between gap-gutter-sm">
          <div class="flex flex-wrap items-center gap-gutter-sm">
            <span class="font-headline text-title-md text-on-surface inline-flex items-center gap-2">
              <span>Sucursal ${escapeHtml(branch?.code || '')}</span>
              <span class="text-on-surface-variant" aria-hidden="true">·</span>
              <span class="font-semibold tabular-nums text-primary text-sm">${escapeHtml(formatBoliviaDisplayDate(shift.shift_date))}</span>
            </span>
            <span class="font-label text-label-sm text-on-surface-variant tabular-nums">
              Estado turno: ${escapeHtml(formatShiftStateLabel(shift.status))} · ${itemsAudit.length || state.balanceFallback.length} ítems
            </span>
            ${
              audit
                ? `<span class="px-2 py-0.5 rounded-sm ${getHumanBadgeClass(audit.human_status)} font-label text-label-sm">HITL: ${escapeHtml(audit.human_status)}</span>`
                : ''
            }
          </div>
          <div class="flex flex-wrap items-center gap-gutter-xs">
            ${
              !['abierto', 'despacho_recibido', 'pre_inventario'].includes(String(shift.status || ''))
                ? `
              <button id="btn-admin-reopen-shift" ${state.reopening ? 'disabled' : ''} type="button" class="qp-transition qp-press px-3 py-1.5 rounded bg-surface border border-outline-variant hover:border-outline font-label text-label-sm text-on-surface-variant hover:text-on-surface inline-flex items-center gap-1.5 disabled:opacity-50">
                ${icons.lock('w-3.5 h-3.5')}
                <span>${state.reopening ? 'Reabriendo...' : 'Reabrir turno'}</span>
              </button>
            `
                : ''
            }
            <button id="btn-run-audit" ${state.runningAudit ? 'disabled' : ''} type="button" class="qp-transition qp-press px-3 py-1.5 rounded bg-surface-container-high border border-outline-variant hover:border-primary font-label text-label-sm text-primary inline-flex items-center gap-1.5 disabled:opacity-50">
              ${icons.refresh(`w-3.5 h-3.5 ${state.runningAudit ? 'animate-spin' : ''}`)}
              <span>${state.runningAudit ? 'Auditando...' : audit ? 'Re-auditar Turno' : 'Ejecutar Auditoría IA'}</span>
            </button>
            <span class="inline-flex items-center gap-1.5 px-3 py-1 rounded-sm ${verdictBadgeCls} font-label text-label-sm">
              ${icons.alertCircle('w-3.5 h-3.5')}
              <span>${escapeHtml(formatVerdictLabel(verdict))}</span>
            </span>
          </div>
        </div>

        <article class="bg-surface-container border border-outline-variant rounded-md p-gutter-md flex flex-col gap-gutter-sm">
          <header class="flex items-center justify-between gap-gutter-sm pb-gutter-xs border-b border-outline-variant">
            <div class="flex items-center gap-gutter-sm">
              <span class="text-primary shrink-0">${icons.sparkles('w-4 h-4')}</span>
              <h2 class="font-headline text-title-md text-on-surface">Resumen Ejecutivo IA (Gemini)</h2>
            </div>
            <span class="font-label text-label-sm text-primary">
              ${escapeHtml(audit ? `${audit.model_used} · ${audit.prompt_version}` : 'Motor Python + Gemini 3.6 Flash')}
            </span>
          </header>
          ${summaryBodyHtml}
          ${renderWebhookLogs(audit)}
        </article>

        <article class="bg-surface-container border border-outline-variant rounded-md overflow-hidden">
          <header class="px-gutter-md py-3 border-b border-outline-variant flex items-center justify-between">
            <h3 class="font-headline text-title-md text-on-surface">Tabla Comparativa de Auditoría</h3>
            <span class="font-label text-label-sm text-on-surface-variant tabular-nums">Tolerancia estándar: 8.0%</span>
          </header>
          <div class="max-h-[calc(100vh-300px)] overflow-auto">
            <table class="w-full text-left border-collapse">
              <thead class="sticky top-0 z-10">
                <tr class="bg-surface-container-high border-b border-outline-variant">
                  <th class="px-gutter-md py-3 font-label text-label-sm text-on-surface-variant">Insumo</th>
                  <th class="px-gutter-md py-3 font-label text-label-sm text-on-surface-variant text-right">Inicio Hoy</th>
                  <th class="px-gutter-md py-3 font-label text-label-sm text-on-surface-variant text-right">Fin Hoy</th>
                  <th class="px-gutter-md py-3 font-label text-label-sm text-on-surface-variant text-right">Consumo Real</th>
                  <th class="px-gutter-md py-3 font-label text-label-sm text-on-surface-variant text-right">Consumo Teórico (IZI)</th>
                  <th class="px-gutter-md py-3 font-label text-label-sm text-on-surface-variant text-right">Merma %</th>
                  <th class="px-gutter-md py-3 font-label text-label-sm text-on-surface-variant text-right">Bandera Python</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-outline-variant tabular-nums">
                ${tableRows || '<tr><td colspan="7" class="px-gutter-md py-6 text-center text-on-surface-variant">Sin datos registrados en este turno.</td></tr>'}
              </tbody>
            </table>
          </div>
        </article>

        <footer class="bg-surface-container border border-outline-variant rounded-md p-gutter-md flex flex-col lg:flex-row items-stretch lg:items-center gap-gutter-md">
          <div class="flex-1 flex flex-col gap-1">
            <label for="audit-comment" class="font-label text-label-sm text-on-surface-variant">Observación de Gerencia (Human-in-the-Loop)</label>
            <input id="audit-comment" type="text" value="${escapeHtml(state.commentDraft)}" placeholder="Nota de auditoría o instrucción..." class="w-full px-3 py-2.5 rounded bg-surface border border-outline-variant font-body text-body-md text-on-surface placeholder:text-on-surface-variant focus:outline-none focus:border-primary" />
          </div>
          <div class="flex flex-wrap items-center gap-gutter-sm lg:pt-5">
            <button id="btn-hitl-approve" ${!audit || state.hitlLoading ? 'disabled' : ''} type="button" class="inline-flex items-center justify-center gap-gutter-xs px-gutter-md py-2.5 rounded bg-success text-on-success font-label text-label-md disabled:opacity-50">
              ${icons.check('w-4 h-4')}
              <span>Aprobar Cierre</span>
            </button>
            <button id="btn-hitl-adjust" ${!audit || state.hitlLoading ? 'disabled' : ''} type="button" class="inline-flex items-center justify-center gap-gutter-xs px-gutter-md py-2.5 rounded bg-surface-container-high border border-outline-variant text-on-surface hover:border-primary font-label text-label-md disabled:opacity-50">
              <span class="text-primary">${icons.edit('w-4 h-4')}</span>
              <span>Solicitar Ajuste</span>
            </button>
            <button id="btn-hitl-investigate" ${!audit || state.hitlLoading ? 'disabled' : ''} type="button" class="inline-flex items-center justify-center gap-gutter-xs px-gutter-md py-2.5 rounded bg-error text-on-error font-label text-label-md disabled:opacity-50">
              ${icons.search('w-4 h-4')}
              <span>Marcar para Investigar</span>
            </button>
          </div>
        </footer>
      </section>
    `;
  }

  function render() {
    const kpis = computeKpis();

    root.innerHTML = `
      <div class="min-h-screen flex flex-col bg-surface text-on-surface overflow-x-clip">
        <header class="sticky top-0 z-30 bg-surface/80 backdrop-blur-md border-b-0 px-3 sm:px-6 py-2.5 sm:py-3 after:content-[''] after:absolute after:inset-x-0 after:top-full after:h-4 after:bg-gradient-to-b after:from-surface/75 after:to-transparent after:pointer-events-none">
          <div class="w-full max-w-[1440px] mx-auto flex flex-wrap items-center justify-between gap-3">
            <div class="flex flex-wrap items-center gap-3 min-w-0">
              ${renderBrandLogo({
                variant: 'management',
                title: 'Queen Pizza',
                badge: 'GERENCIA IA',
                subtitle: 'Auditoría IA y Revisión HITL de Cierres',
              })}
              ${typeof renderAdminSwitch === 'function' ? renderAdminSwitch() : ''}
            </div>

            <div class="flex flex-wrap items-center justify-end gap-2 ml-auto shrink-0">
              <label id="admin-date-trigger" class="relative inline-flex items-center gap-1.5 px-3 py-2 rounded bg-surface-container border border-outline-variant hover:border-primary text-on-surface cursor-pointer qp-transition">
                ${icons.calendar('w-3.5 h-3.5 text-primary shrink-0')}
                <span class="font-pixel tracking-wider text-xs text-on-surface whitespace-nowrap">${escapeHtml(formatBoliviaDisplayDate(state.selectedDate))}</span>
                <input id="admin-date-picker" type="date" aria-label="Fecha de auditoría" value="${escapeHtml(state.selectedDate)}" class="absolute inset-0 w-full h-full opacity-0 cursor-pointer" />
              </label>
              <button id="btn-admin-export-all" ${state.exportingAll ? 'disabled' : ''} type="button" class="qp-transition qp-press px-3 py-2 rounded bg-surface-container border border-outline-variant hover:border-primary text-on-surface font-label text-xs sm:text-sm inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50">
                ${state.exportingAll ? icons.refresh('w-4 h-4 animate-spin text-primary') : icons.fileSpreadsheet('w-4 h-4 text-primary')}
                <span>${state.exportingAll ? 'Exportando...' : 'Exportar Consolidado (.xlsx)'}</span>
              </button>
              <button id="btn-admin-logout" type="button" class="qp-transition qp-press px-3 py-2 rounded bg-surface-container border border-outline-variant text-on-surface-variant hover:text-on-surface hover:border-outline font-label text-xs sm:text-sm inline-flex items-center gap-1.5 whitespace-nowrap">
                ${icons.logout('w-4 h-4')}
                <span>Cerrar sesión</span>
              </button>
            </div>
          </div>
        </header>

        <main class="flex-1 w-full max-w-[1440px] mx-auto px-3 sm:px-6 py-4 sm:py-5 flex flex-col gap-4 sm:gap-6">
        <div class="flex flex-wrap items-center gap-1.5" role="group" aria-label="Seleccionar sucursal en revisión">
          ${renderBranchPills()}
        </div>

        <section aria-label="Indicadores ejecutivos" class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          <article class="bg-surface-container border border-outline-variant rounded-md p-gutter-md flex flex-col gap-gutter-xs">
            <div class="flex items-center justify-between">
              <span class="font-label text-label-sm text-on-surface-variant">Sucursales Cerradas (${kpis.closedCount}/${kpis.totalBranches})</span>
              <span class="text-primary shrink-0">${icons.store('w-4 h-4')}</span>
            </div>
            <div class="flex items-baseline justify-between pt-1">
              <span class="font-headline text-headline-md text-on-surface tabular-nums">${kpis.closedCount} / ${kpis.totalBranches}</span>
              <span class="px-2 py-0.5 rounded-sm bg-success text-on-success font-label text-label-sm tabular-nums">${kpis.closedPct}%</span>
            </div>
          </article>

          <article class="bg-surface-container border border-outline-variant rounded-md p-gutter-md flex flex-col gap-gutter-xs">
            <div class="flex items-center justify-between">
              <span class="font-label text-label-sm text-on-surface-variant">Alertas En Revisión</span>
              <span class="text-on-surface-variant shrink-0">${icons.alertTriangle('w-4 h-4')}</span>
            </div>
            <div class="flex items-baseline justify-between pt-1">
              <span class="font-headline text-headline-md text-on-surface tabular-nums">${kpis.alertsCount}</span>
              <span class="px-2 py-0.5 rounded-sm ${kpis.alertsCount > 0 ? 'bg-error text-on-error' : 'bg-success text-on-success'} font-label text-label-sm">EN REVISIÓN</span>
            </div>
          </article>

          <article class="bg-surface-container border border-outline-variant rounded-md p-gutter-md flex flex-col gap-gutter-xs">
            <div class="flex items-center justify-between">
              <span class="font-label text-label-sm text-on-surface-variant">Merma Promedio</span>
              <span class="text-primary shrink-0">${icons.trend('w-4 h-4')}</span>
            </div>
            <div class="flex items-baseline justify-between pt-1">
              <span class="font-headline text-headline-md text-primary tabular-nums">${kpis.avgMerma !== null ? escapeHtml(`${kpis.avgMerma.toFixed(2)}%`) : '—'}</span>
              <span class="font-label text-label-sm text-on-surface-variant tabular-nums">Umbral 8.0%</span>
            </div>
          </article>

          <article class="bg-surface-container border border-outline-variant rounded-md p-gutter-md flex flex-col gap-gutter-xs">
            <div class="flex items-center justify-between">
              <span class="font-label text-label-sm text-on-surface-variant">Última Hora de Cierre</span>
              <span class="text-on-surface-variant shrink-0">${icons.clock('w-4 h-4')}</span>
            </div>
            <div class="flex items-baseline justify-between pt-1">
              <span class="font-headline text-headline-md text-on-surface tabular-nums">${escapeHtml(kpis.latestCloseTime)}</span>
              <span class="font-label text-label-sm text-on-surface-variant tabular-nums">${kpis.auditedCount} auditadas</span>
            </div>
          </article>
        </section>

        ${
          state.loading
            ? `<div class="bg-surface-container border border-outline-variant rounded-md p-gutter-xl flex items-center justify-center gap-2 text-on-surface-variant"><span class="text-primary animate-spin">${icons.refresh('w-4 h-4')}</span><span>Cargando auditorías...</span></div>`
            : state.error
            ? `<div class="bg-error text-on-error rounded-md p-gutter-md">${escapeHtml(state.error)}</div>`
            : renderDetailPanel()
        }
        </main>
      </div>
    `;

    bindEvents();
  }

  async function handleHitlDecision(humanStatus, shiftStatus) {
    const shift = selectedShift();
    const audit = selectedAudit();
    if (!shift || !audit || state.hitlLoading) return;

    state.hitlLoading = true;
    render();
    try {
      const nowIso = new Date().toISOString();
      const { error: audErr } = await supabase
        .from('ai_audits')
        .update({
          human_status: humanStatus,
          human_comment: state.commentDraft.trim() || null,
          reviewed_by: profile.id,
          reviewed_at: nowIso,
        })
        .eq('id', audit.id);
      if (audErr) throw audErr;

      const { error: shiftErr } = await supabase
        .from('daily_shifts')
        .update({ status: shiftStatus, updated_at: nowIso })
        .eq('id', shift.id);
      if (shiftErr) throw shiftErr;

      showToast({
        type: 'success',
        message: `Decisión registrada: ${humanStatus} (turno ${shiftStatus}).`,
      });
      await loadDashboard();
    } catch (err) {
      showToast({ type: 'error', message: err?.message || 'Error al guardar decisión HITL.' });
    } finally {
      state.hitlLoading = false;
      render();
    }
  }

  async function handleReopenShift() {
    const shift = selectedShift();
    if (!shift || state.reopening) return;
    state.reopening = true;
    render();
    try {
      const { error } = await supabase
        .from('daily_shifts')
        .update({ status: 'abierto', updated_at: new Date().toISOString() })
        .eq('id', shift.id);
      if (error) throw error;
      showToast({
        type: 'success',
        message: 'Turno reabierto. La edición en Cocina quedó habilitada.',
      });
      await loadDashboard();
    } catch (err) {
      showToast({ type: 'error', message: err?.message || 'No se pudo reabrir el turno.' });
    } finally {
      state.reopening = false;
      render();
    }
  }

  function bindEvents() {
    root.querySelector('#btn-admin-logout')?.addEventListener('click', () => onSignOut());
    root.querySelector('#btn-admin-reopen-shift')?.addEventListener('click', handleReopenShift);

    const adminDatePicker = root.querySelector('#admin-date-picker');
    root.querySelector('#admin-date-trigger')?.addEventListener('click', () => {
      if (adminDatePicker && typeof adminDatePicker.showPicker === 'function') {
        try {
          adminDatePicker.showPicker();
        } catch {
          // Navegadores que abren el picker de forma nativa al pulsar el input
        }
      }
    });
    adminDatePicker?.addEventListener('change', (e) => {
      state.selectedDate = e.target.value || getBoliviaDateISO();
      loadDashboard();
    });

    root.querySelectorAll('[data-admin-branch]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        state.selectedBranchId = btn.getAttribute('data-admin-branch');
        const activeAudit = selectedAudit();
        state.commentDraft = activeAudit?.human_comment || '';
        await loadFallbackBalance();
        render();
      });
    });

    root.querySelector('#audit-comment')?.addEventListener('input', (e) => {
      state.commentDraft = e.target.value;
    });

    root.querySelector('#btn-hitl-approve')?.addEventListener('click', () =>
      handleHitlDecision('APROBADO', 'aprobado')
    );
    root.querySelector('#btn-hitl-adjust')?.addEventListener('click', () =>
      handleHitlDecision('AJUSTADO', 'en_revision')
    );
    root.querySelector('#btn-hitl-investigate')?.addEventListener('click', () =>
      handleHitlDecision('INVESTIGAR', 'en_revision')
    );

    root.querySelector('#btn-run-audit')?.addEventListener('click', async () => {
      const shift = selectedShift();
      if (!shift || state.runningAudit) return;
      state.runningAudit = true;
      render();
      try {
        const token = await getAccessToken();
        if (!token) throw new Error('Sesión expirada (401).');
        const resp = await fetch('/api/audit_shift', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ shift_id: shift.id }),
        });
        const body = await resp.json().catch(() => ({}));
        if (resp.status === 401) {
          throw new Error('No autorizado (401): tu sesión expiró al solicitar la auditoría.');
        }
        if (resp.status === 429) {
          throw new Error('Límite de solicitudes alcanzado (429). Reintenta en unos segundos.');
        }
        if (!resp.ok) {
          throw new Error(body?.error?.message || `Error HTTP ${resp.status} ejecutando auditoría.`);
        }
        showToast({
          type: 'success',
          message: `Auditoría ejecutada: ${formatVerdictLabel(body.ai_verdict)}`,
        });
        await loadDashboard();
      } catch (err) {
        showToast({ type: 'error', message: err?.message || 'No se pudo ejecutar la auditoría.' });
      } finally {
        state.runningAudit = false;
        render();
      }
    });

    root.querySelector('#btn-admin-export-all')?.addEventListener('click', async () => {
      const referenceShift = selectedShift() || state.shifts[0];
      if (!referenceShift) {
        showToast({ type: 'error', message: 'No existen turnos en la fecha seleccionada para exportar.' });
        return;
      }
      state.exportingAll = true;
      render();
      try {
        const token = await getAccessToken();
        const filename = await downloadAuthenticatedExcel({
          shiftId: referenceShift.id,
          mode: 'all',
          accessToken: token,
          fallbackDate: state.selectedDate,
        });
        showToast({ type: 'success', message: `Consolidado descargado: ${filename}` });
      } catch (err) {
        showToast({ type: 'error', message: err?.message || 'Error al descargar consolidado.' });
      } finally {
        state.exportingAll = false;
        render();
      }
    });
  }

  loadDashboard();

  return () => {
    destroyed = true;
  };
}
