/**
 * Calculadora de taras y pesajes multiples.
 * Espejo 1-a-1 de api/_core/reconciliation.py::calculate_net_qty.
 */

function toNumber(value, fallback = 0) {
  if (value === null || value === undefined || value === '') {
    return fallback;
  }
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function round2(value) {
  return Math.round(value * 100) / 100;
}

/**
 * Calcula la cantidad neta total sumando envases cerrados y pesajes parciales.
 * Regla de control interno: si algun pesaje activo tiene gross_g > 0 y gross_g < tare_g,
 * marca hasNegativeTareError = true y conserva el valor negativo exacto.
 *
 * @param {number} wholeUnits
 * @param {number} unitWeightG
 * @param {Array<{ gross_g?: number, tare_g?: number, container_id?: string | null }>} [weighingsList]
 * @returns {{
 *   netQty: number,
 *   wholeNet: number,
 *   weighingsNet: number,
 *   hasNegativeTareError: boolean,
 *   breakdown: Array<{ gross_g: number, tare_g: number, net_g: number, negativeTareError: boolean }>
 * }}
 */
export function calculateNetQty(wholeUnits, unitWeightG, weighingsList = []) {
  const wholeNet = toNumber(wholeUnits, 0) * toNumber(unitWeightG, 0);
  let weighingsNet = 0;
  let hasNegativeTareError = false;
  const breakdown = [];

  for (const entry of weighingsList || []) {
    if (!entry || typeof entry !== 'object') {
      continue;
    }
    const grossG = toNumber(
      entry.gross_g ?? entry.gross_weight_grams ?? entry.gross ?? 0,
      0
    );
    const tareG = toNumber(
      entry.tare_g ?? entry.tare_grams ?? entry.tare_snapshot_grams ?? entry.tare ?? 0,
      0
    );

    // Un pesaje en 0 se considera fila sin pesar para no restar la tara por defecto.
    if (grossG <= 0) {
      breakdown.push({
        gross_g: 0,
        tare_g: round2(tareG),
        net_g: 0,
        negativeTareError: false,
      });
      continue;
    }

    const netG = grossG - tareG;
    const negativeError = grossG > 0 && grossG < tareG;
    if (negativeError) {
      hasNegativeTareError = true;
    }

    weighingsNet += netG;
    breakdown.push({
      gross_g: round2(grossG),
      tare_g: round2(tareG),
      net_g: round2(netG),
      negativeTareError: negativeError,
    });
  }

  const totalNet = wholeNet + weighingsNet;

  return {
    netQty: round2(totalNet),
    wholeNet: round2(wholeNet),
    weighingsNet: round2(weighingsNet),
    hasNegativeTareError,
    breakdown,
  };
}

function formatFormulaNumber(value) {
  const num = Number(value || 0);
  if (!Number.isFinite(num)) return '0';
  return num.toLocaleString('en-US', {
    minimumFractionDigits: Number.isInteger(num) ? 0 : 1,
    maximumFractionDigits: 2,
  });
}

/**
 * Construye una cadena legible con la fórmula exacta de enteros + balanza − taras.
 * Ej: "Enteros: 5,120 g + Balanza: (1,940 − 245) g = 6,815 g neto"
 */
export function formatNetFormula({
  wholeUnits = 0,
  unitWeightG = 0,
  weighingsList = [],
  baseUnit = 'g',
  calc = null,
} = {}) {
  const resolved = calc || calculateNetQty(wholeUnits, unitWeightG, weighingsList);
  const unitLabel = baseUnit === 'unidad' ? 'u' : baseUnit || 'g';
  const activeRows = (resolved.breakdown || []).filter((row) => row.gross_g > 0);
  const parts = [];

  if (resolved.wholeNet > 0) {
    parts.push(`Enteros: ${formatFormulaNumber(resolved.wholeNet)} ${unitLabel}`);
  }

  if (activeRows.length > 0) {
    const terms = activeRows.map(
      (row) => `(${formatFormulaNumber(row.gross_g)} − ${formatFormulaNumber(row.tare_g)})`
    );
    parts.push(`Balanza: ${terms.join(' + ')} ${unitLabel}`);
  }

  if (!parts.length) {
    return 'Sin conteo registrado';
  }

  return `${parts.join(' + ')} = ${formatFormulaNumber(resolved.netQty)} ${unitLabel} neto`;
}

