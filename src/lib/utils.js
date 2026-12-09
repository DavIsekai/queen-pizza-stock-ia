/**
 * Utilidades operativas compartidas (Bolivia UTC-4, sanitizacion XSS,
 * formateo tabular-nums, manejo de turnos diarios y descarga autenticada Excel).
 */

const BOLIVIA_TZ = 'America/La_Paz';
const BOLIVIA_MONTHS_ES = ['ENE', 'FEB', 'MAR', 'ABR', 'MAY', 'JUN', 'JUL', 'AGO', 'SEP', 'OCT', 'NOV', 'DIC'];

/**
 * Retorna la fecha operativa actual en Bolivia (America/La_Paz, UTC-4) en formato YYYY-MM-DD.
 * @param {Date} [date]
 * @returns {string}
 */
export function getBoliviaDateISO(date = new Date()) {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: BOLIVIA_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return formatter.format(date);
}

/**
 * Formatea una fecha ISO (YYYY-MM-DD) al formato visual de Bolivia DD-MES-AA (ej. 08-DIC-26).
 * @param {string | null | undefined} isoDate
 * @returns {string}
 */
export function formatBoliviaDisplayDate(isoDate) {
  const raw = String(isoDate || '').trim();
  const match = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) {
    return raw || '—';
  }
  const [, year, month, day] = match;
  const mon = BOLIVIA_MONTHS_ES[Number(month) - 1] || month;
  return `${day}-${mon}-${year.slice(-2)}`;
}

/**
 * Formatea una marca ISO a hora local de Bolivia (HH:mm hrs).
 * @param {string | null | undefined} isoString
 * @returns {string}
 */
export function formatBoliviaTime(isoString) {
  if (!isoString) {
    return '—';
  }
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) {
    return '—';
  }
  const formatted = new Intl.DateTimeFormat('es-BO', {
    timeZone: BOLIVIA_TZ,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date);
  return `${formatted} hrs`;
}

/**
 * Sanitiza texto proveniente de usuario, base de datos o IA antes de insertarlo en HTML.
 * @param {unknown} str
 * @returns {string}
 */
export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Formatea valores numericos preservando el signo negativo exacto.
 * @param {number | string | null | undefined} value
 * @param {{ maxDecimals?: number }} [options]
 * @returns {string}
 */
export function formatNumber(value, { maxDecimals = 2 } = {}) {
  if (value === null || value === undefined || value === '') {
    return '—';
  }
  const num = Number(value);
  if (Number.isNaN(num)) {
    return '—';
  }
  return num.toLocaleString('en-US', {
    minimumFractionDigits: 0,
    maximumFractionDigits: maxDecimals,
  });
}

/**
 * Normaliza nombres de unidades de base de datos para visualizacion ortografica en UI.
 * @param {string} [unit]
 * @returns {string}
 */
export function formatUnit(unit = '') {
  const key = String(unit || '').trim();
  if (key === 'porcion') return 'porción';
  return key;
}

/**
 * Formatea una cantidad junto a su unidad operativa.
 * @param {number | string | null | undefined} value
 * @param {string} [unit]
 * @returns {string}
 */
export function formatQty(value, unit = '') {
  const formatted = formatNumber(value);
  if (formatted === '—') {
    return '—';
  }
  const displayUnit = formatUnit(unit);
  return displayUnit ? `${formatted} ${displayUnit}` : formatted;
}

/**
 * Formatea porcentaje de variacion/merma con signo explicito.
 * @param {number | string | null | undefined} value
 * @returns {string}
 */
export function formatPct(value) {
  if (value === null || value === undefined || value === '') {
    return '—';
  }
  const num = Number(value);
  if (Number.isNaN(num)) {
    return '—';
  }
  const prefix = num > 0 ? '+' : '';
  return `${prefix}${num.toFixed(2)}%`;
}

/**
 * Obtiene o crea de forma idempotente el turno diario de hoy (fecha Bolivia) para una sucursal.
 * @param {import('@supabase/supabase-js').SupabaseClient} supabase
 * @param {string} branchId
 * @param {string | null} [openedBy]
 * @returns {Promise<Record<string, any>>}
 */
export async function getOrCreateTodayShift(supabase, branchId, openedBy = null) {
  if (!branchId) {
    throw new Error('Se requiere una sucursal válida para abrir o consultar el turno.');
  }

  const shiftDate = getBoliviaDateISO();

  const { data: existing, error: selectErr } = await supabase
    .from('daily_shifts')
    .select('*')
    .eq('branch_id', branchId)
    .eq('shift_date', shiftDate)
    .maybeSingle();

  if (selectErr) {
    throw selectErr;
  }
  if (existing) {
    return existing;
  }

  const payload = {
    branch_id: branchId,
    shift_date: shiftDate,
    status: 'abierto',
  };
  if (openedBy) {
    payload.opened_by = openedBy;
  }

  const { data: upserted, error: upsertErr } = await supabase
    .from('daily_shifts')
    .upsert(payload, { onConflict: 'branch_id,shift_date' })
    .select('*')
    .single();

  if (upsertErr) {
    throw upsertErr;
  }
  return upserted;
}

/**
 * Descarga un archivo Excel desde /api/export_excel enviando Authorization Bearer JWT + Blob.
 * Nunca usa window.open para garantizar envio de credenciales.
 * @param {{ shiftId: string, mode?: 'branch' | 'all', accessToken: string, fallbackDate?: string }} params
 * @returns {Promise<string>} Nombre del archivo descargado
 */
export async function downloadAuthenticatedExcel({
  shiftId,
  mode = 'branch',
  accessToken,
  fallbackDate = getBoliviaDateISO(),
}) {
  if (!accessToken) {
    throw new Error('No hay sesión activa para descargar el reporte Excel.');
  }
  const url = `/api/export_excel?shift_id=${encodeURIComponent(shiftId)}&mode=${encodeURIComponent(mode)}`;
  const response = await fetch(url, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });

  const contentType = (response.headers.get('content-type') || '').toLowerCase();

  if (contentType.includes('text/html')) {
    throw new Error(
      'El servidor Python de /api no está activo. Ejecuta `npm run api:dev` en una segunda terminal o prueba en Vercel.'
    );
  }

  if (!response.ok) {
    let message = `Error HTTP ${response.status} al exportar Excel.`;
    try {
      const errJson = await response.json();
      if (errJson?.error?.message) {
        message = errJson.error.message;
      }
    } catch {
      // Respuesta no JSON
    }
    throw new Error(message);
  }

  if (!contentType.includes('spreadsheetml') && !contentType.includes('octet-stream')) {
    throw new Error(
      `Respuesta inesperada al exportar Excel (Content-Type: ${contentType || 'desconocido'}).`
    );
  }

  const disposition = response.headers.get('Content-Disposition') || '';
  const match = disposition.match(/filename="?([^"]+)"?/i);
  const filename = match ? match[1] : `queen_pizza_cierre_${fallbackDate}.xlsx`;

  const blob = await response.blob();
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = objectUrl;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(objectUrl);
  return filename;
}
