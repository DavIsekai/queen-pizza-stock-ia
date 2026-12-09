/**
 * Cola Offline-First en localStorage y sincronizacion idempotente hacia inventory_counts.
 */

const STORAGE_PREFIX = 'qp_offline_counts_v1_';

function getStorageKey(shiftId) {
  return `${STORAGE_PREFIX}${shiftId}`;
}

/**
 * Carga el mapa local de conteos guardados por item_id para un turno.
 * @param {string} shiftId
 * @returns {Record<string, any>}
 */
export function loadLocalShiftCounts(shiftId) {
  if (!shiftId || typeof window === 'undefined' || !window.localStorage) {
    return {};
  }
  try {
    const raw = window.localStorage.getItem(getStorageKey(shiftId));
    if (!raw) {
      return {};
    }
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

/**
 * Persiste en localStorage el estado actualizado de un item y marca pendingSync.
 * @param {string} shiftId
 * @param {string} itemId
 * @param {Record<string, any>} entry
 */
export function saveLocalItemCount(shiftId, itemId, entry) {
  if (!shiftId || !itemId || typeof window === 'undefined' || !window.localStorage) {
    return;
  }
  const current = loadLocalShiftCounts(shiftId);
  current[itemId] = {
    ...entry,
    updatedAtLocal: new Date().toISOString(),
  };
  try {
    window.localStorage.setItem(getStorageKey(shiftId), JSON.stringify(current));
  } catch {
    // Cuota de almacenamiento llena o bloqueada
  }
}

/**
 * Marca entradas locales como sincronizadas tras confirmar UPSERT en Supabase.
 * @param {string} shiftId
 * @param {string[]} syncedItemIds
 */
export function markLocalCountsSynced(shiftId, syncedItemIds) {
  if (!shiftId || typeof window === 'undefined' || !window.localStorage) {
    return;
  }
  const current = loadLocalShiftCounts(shiftId);
  for (const id of syncedItemIds) {
    if (current[id]) {
      current[id] = { ...current[id], pendingSync: false };
    }
  }
  try {
    window.localStorage.setItem(getStorageKey(shiftId), JSON.stringify(current));
  } catch {
    // Ignorar error de almacenamiento
  }
}

/**
 * Elimina el respaldo local de un turno.
 * @param {string} shiftId
 */
export function clearLocalShiftCounts(shiftId) {
  if (!shiftId || typeof window === 'undefined' || !window.localStorage) {
    return;
  }
  try {
    window.localStorage.removeItem(getStorageKey(shiftId));
  } catch {
    // Ignorar
  }
}

/**
 * Verifica si existen items pendientes de sincronizacion en localStorage.
 * @param {string} shiftId
 * @returns {boolean}
 */
export function hasPendingLocalSync(shiftId) {
  const current = loadLocalShiftCounts(shiftId);
  return Object.values(current).some((entry) => Boolean(entry?.pendingSync));
}

/**
 * Sincroniza un conjunto de conteos hacia public.inventory_counts con UPSERT idempotente.
 * @param {import('@supabase/supabase-js').SupabaseClient} supabase
 * @param {{
 *   shiftId: string,
 *   branchId: string,
 *   stage: 'pre_inventario' | 'cierre',
 *   userId: string | null,
 *   entries: Array<{
 *     itemId: string,
 *     wholeUnits: number,
 *     unitWeightSnapshot: number,
 *     weighings: Array<{ gross_g: number, tare_g: number, container_id: string | null }>,
 *     primaryContainerId: string | null,
 *     primaryTareGrams: number,
 *     totalGrossGrams: number,
 *     netQtyCalculated: number,
 *     notes?: string | null
 *   }>
 * }} params
 */
export async function syncShiftCountsToSupabase(
  supabase,
  { shiftId, branchId, stage, userId, entries }
) {
  if (!entries || entries.length === 0) {
    return { count: 0 };
  }

  const nowIso = new Date().toISOString();
  const rows = entries.map((entry) => ({
    shift_id: shiftId,
    branch_id: branchId,
    item_id: entry.itemId,
    stage,
    whole_units: Number(entry.wholeUnits || 0),
    unit_weight_snapshot: Number(entry.unitWeightSnapshot || 0),
    gross_weight_grams: Number(entry.totalGrossGrams || 0),
    container_id: entry.primaryContainerId || null,
    tare_snapshot_grams: Number(entry.primaryTareGrams || 0),
    net_qty_calculated: Number(entry.netQtyCalculated || 0),
    weighings_json: entry.weighings || [],
    notes: entry.notes || null,
    updated_by: userId || null,
    updated_at: nowIso,
  }));

  const { error } = await supabase
    .from('inventory_counts')
    .upsert(rows, { onConflict: 'shift_id,item_id,stage' });

  if (error) {
    throw error;
  }

  markLocalCountsSynced(
    shiftId,
    entries.map((entry) => entry.itemId)
  );

  return { count: rows.length };
}

/**
 * Suscribe listeners de conectividad del navegador y devuelve funcion de limpieza.
 * @param {() => void} onOnline
 * @param {() => void} onOffline
 * @returns {() => void}
 */
export function subscribeNetworkStatus(onOnline, onOffline) {
  if (typeof window === 'undefined') {
    return () => {};
  }
  window.addEventListener('online', onOnline);
  window.addEventListener('offline', onOffline);
  return () => {
    window.removeEventListener('online', onOnline);
    window.removeEventListener('offline', onOffline);
  };
}
