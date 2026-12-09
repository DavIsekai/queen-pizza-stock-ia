import { icons } from '../lib/icons.js';
import { escapeHtml } from '../lib/utils.js';

const TOAST_CONTAINER_ID = 'qp-toast-container';

const VARIANT_STYLES = {
  success: {
    border: 'border-l-success',
    iconColor: 'text-success',
    icon: icons.checkCircle('w-4 h-4 shrink-0'),
  },
  error: {
    border: 'border-l-error',
    iconColor: 'text-error',
    icon: icons.alertCircle('w-4 h-4 shrink-0'),
  },
  warning: {
    border: 'border-l-primary',
    iconColor: 'text-primary',
    icon: icons.alertTriangle('w-4 h-4 shrink-0'),
  },
  info: {
    border: 'border-l-primary',
    iconColor: 'text-primary',
    icon: icons.checkCircle('w-4 h-4 shrink-0'),
  },
};

function ensureToastContainer() {
  let container = document.getElementById(TOAST_CONTAINER_ID);
  if (!container) {
    container = document.createElement('div');
    container.id = TOAST_CONTAINER_ID;
    container.setAttribute('aria-live', 'polite');
    container.className =
      'fixed bottom-4 right-4 z-50 flex flex-col gap-2 max-w-sm w-[calc(100vw-2rem)] sm:w-96 pointer-events-none';
    document.body.appendChild(container);
  }
  return container;
}

/**
 * Muestra una notificación Flat Matte no intrusiva en la esquina inferior derecha.
 * @param {{ message: string, type?: 'success' | 'error' | 'warning' | 'info', duration?: number }} opts
 */
export function showToast({ message, type = 'info', duration = 3400 } = {}) {
  if (!message || typeof document === 'undefined') return null;

  const container = ensureToastContainer();
  const variant = VARIANT_STYLES[type] || VARIANT_STYLES.info;

  const toast = document.createElement('div');
  toast.setAttribute('role', 'status');
  toast.className = `pointer-events-auto bg-surface-container-high border border-outline-variant border-l-4 ${variant.border} rounded-lg px-3.5 py-2.5 text-on-surface flex items-start gap-2.5 transition-all duration-150 ease-out opacity-0 translate-y-1`;

  toast.innerHTML = `
    <span class="${variant.iconColor} mt-0.5">${variant.icon}</span>
    <p class="text-xs sm:text-sm text-on-surface leading-snug flex-1">${escapeHtml(message)}</p>
    <button
      type="button"
      aria-label="Cerrar notificación"
      class="text-on-surface-muted hover:text-on-surface p-0.5 rounded transition-colors duration-150 shrink-0"
    >
      ${icons.x('w-3.5 h-3.5')}
    </button>
  `;

  let removed = false;
  const dismiss = () => {
    if (removed) return;
    removed = true;
    toast.classList.add('opacity-0', 'translate-y-1');
    toast.classList.remove('opacity-100', 'translate-y-0');
    window.setTimeout(() => {
      toast.remove();
    }, 150);
  };

  const closeBtn = toast.querySelector('button');
  if (closeBtn) {
    closeBtn.addEventListener('click', dismiss);
  }

  container.appendChild(toast);

  window.requestAnimationFrame(() => {
    toast.classList.remove('opacity-0', 'translate-y-1');
    toast.classList.add('opacity-100', 'translate-y-0');
  });

  if (duration > 0) {
    window.setTimeout(dismiss, duration);
  }

  return dismiss;
}
