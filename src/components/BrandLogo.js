/**
 * Imagotipo oficial reutilizable de Queen Pizza (Flat Matte).
 * Usa /images/queen-pizza-logo.png con fallback SVG vectorial limpio.
 */

export const BRAND_LOGO_PATH = '/images/queen-pizza-logo.png';

export const BRAND_SVG_PATHS = `
  <path d="M5 13L9 7L16 11L23 7L27 13L25 20H7L5 13Z"></path>
  <path d="M16 13L20.5 24.5C17.6 25.5 14.4 25.5 11.5 24.5L16 13Z"></path>
  <circle cx="16" cy="19.5" r="1" fill="currentColor" stroke="none"></circle>
  <circle cx="14.5" cy="22" r="0.9" fill="currentColor" stroke="none"></circle>
  <circle cx="17.5" cy="22" r="0.9" fill="currentColor" stroke="none"></circle>
`.trim();

const MARK_SIZE_CLASSES = {
  sm: { box: 'w-10 h-10 sm:w-11 sm:h-11 rounded-md bg-black p-0', img: 'w-full h-full', svg: 'w-5 h-5' },
  md: { box: 'w-10 h-10 sm:w-11 sm:h-11 rounded-md bg-black p-0', img: 'w-full h-full', svg: 'w-5 h-5' },
  lg: { box: 'w-24 h-24 rounded-xl bg-black p-0', img: 'w-full h-full', svg: 'w-12 h-12' },
};

/**
 * Escapa caracteres HTML especiales para prevenir inyeccion en plantillas.
 * @param {string} value
 * @returns {string}
 */
export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Renderiza el contenedor del imagotipo oficial con fallback SVG vectorial.
 * @param {{ size?: 'sm' | 'md' | 'lg', className?: string }} [options]
 * @returns {string}
 */
export function renderBrandMark({ size = 'md', className = '' } = {}) {
  const palette = MARK_SIZE_CLASSES[size] || MARK_SIZE_CLASSES.md;
  const extraClass = className ? ` ${escapeHtml(className)}` : '';

  return `
    <div class="${palette.box} border border-outline-variant flex items-center justify-center text-primary shrink-0 overflow-hidden${extraClass}">
      <img
        src="${BRAND_LOGO_PATH}"
        alt="Queen Pizza"
        data-brand-logo-img
        class="${palette.img} object-contain"
      />
      <svg class="${palette.svg} hidden" viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        ${BRAND_SVG_PATHS}
      </svg>
    </div>
  `.trim();
}

/**
 * Renderiza el componente BrandLogo adaptado al contexto visual de la pantalla.
 * @param {{
 *   variant?: 'login' | 'kitchen' | 'warehouse' | 'management',
 *   title?: string,
 *   subtitle?: string,
 *   badge?: string
 * }} [options]
 * @returns {string}
 */
export function renderBrandLogo({
  variant = 'kitchen',
  title = 'Queen Pizza',
  subtitle = '',
  badge = '',
  compact = false,
} = {}) {
  const safeTitle = escapeHtml(title);
  const safeSubtitle = escapeHtml(subtitle);
  const safeBadge = escapeHtml(badge);

  if (variant === 'login') {
    const resolvedSubtitle = safeSubtitle || 'Stock & Auditoría IA';
    return `
      <div class="flex flex-col items-center text-center gap-gutter-sm">
        ${renderBrandMark({ size: 'lg' })}
        <div class="flex flex-col gap-1">
          <span class="font-headline text-headline-md text-on-surface">${safeTitle}</span>
          <span class="font-body text-body-md text-on-surface-variant">${resolvedSubtitle}</span>
        </div>
      </div>
    `.trim();
  }

  if (variant === 'warehouse') {
    const resolvedSubtitle = safeSubtitle || 'Almacén Central';
    return `
      <div class="flex items-center gap-2.5 min-w-0">
        ${renderBrandMark({ size: 'md' })}
        <div class="flex flex-col min-w-0">
          <span class="font-headline font-bold text-base text-on-surface truncate leading-tight">${safeTitle}</span>
          <span class="font-headline font-bold uppercase text-[11px] tracking-wider text-primary truncate">${resolvedSubtitle}</span>
        </div>
      </div>
    `.trim();
  }

  if (variant === 'management') {
    const resolvedSubtitle = safeSubtitle || 'Auditoría IA y Revisión de Cierres';
    const contextTag = safeBadge || 'GERENCIA IA';
    return `
      <div class="flex items-center gap-2.5 min-w-0">
        ${renderBrandMark({ size: 'md' })}
        <div class="flex flex-col min-w-0">
          <div class="flex items-center gap-1.5 min-w-0 flex-wrap">
            <span class="font-headline font-bold text-base sm:text-lg text-on-surface leading-tight shrink-0">${safeTitle}</span>
            <span class="text-on-surface-variant text-base sm:text-lg leading-tight select-none" aria-hidden="true">·</span>
            <span class="font-headline font-bold uppercase text-base sm:text-lg text-primary tracking-wide leading-tight shrink-0">${contextTag}</span>
          </div>
          <span class="font-body text-xs text-on-surface-variant leading-snug">${resolvedSubtitle}</span>
        </div>
      </div>
    `.trim();
  }

  // Variante por defecto: 'kitchen' (Header operativo unificado sin recuadro para sucursal)
  const branchTextHtml = safeBadge
    ? `<span class="text-on-surface-variant text-base sm:text-lg select-none" aria-hidden="true">·</span><span class="font-headline font-bold uppercase text-base sm:text-lg text-primary tracking-wide shrink-0">${safeBadge}</span>`
    : '';
  const titleCls = compact
    ? 'hidden sm:inline font-headline font-bold text-base sm:text-lg text-on-surface tracking-tight shrink-0'
    : 'font-headline font-bold text-base sm:text-lg text-on-surface tracking-tight shrink-0';

  return `
    <div class="flex items-center gap-2 min-w-0">
      ${renderBrandMark({ size: 'md' })}
      <span class="${titleCls}">${safeTitle}</span>
      ${branchTextHtml}
    </div>
  `.trim();
}
