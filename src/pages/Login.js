import { renderBrandLogo } from '../components/BrandLogo.js';
import { icons } from '../lib/icons.js';
import {
  getSupabaseClient,
  isSupabaseConfigured,
  supabaseConfigError,
} from '../lib/supabaseClient.js';
import { escapeHtml } from '../lib/utils.js';

const OVEN_IMAGE_PATH = '/images/horno-queen-pizza.jpg';

/**
 * Monta la vista de inicio de sesión y devuelve función cleanup.
 * @param {HTMLElement} root
 * @param {{ onAuthenticated: () => Promise<void> | void, initialError?: string }} options
 * @returns {() => void}
 */
export function mountLoginPage(root, { onAuthenticated, initialError = '' }) {
  // Limpieza preventiva: no almacenar correos ni datos personales en localStorage
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.removeItem('qp_remembered_email');
    } catch {
      // Ignorar si el almacenamiento esta restringido
    }
  }

  const resolvedInitialError = initialError || supabaseConfigError || '';

  const errorBanner = resolvedInitialError
    ? `<div id="login-error" role="alert" class="rounded bg-error text-on-error px-3 py-2.5 font-body text-body-md flex items-start gap-2">${icons.alertCircle('w-4 h-4 shrink-0 mt-0.5')}<span>${escapeHtml(resolvedInitialError)}</span></div>`
    : `<div id="login-error" role="alert" class="hidden rounded bg-error text-on-error px-3 py-2.5 font-body text-body-md items-start gap-2"></div>`;

  root.innerHTML = `
    <main class="min-h-screen grid grid-cols-1 md:grid-cols-12 bg-surface text-on-surface">
      <!-- Panel Izquierdo: Fotografía del Horno Artesanal y Scrim Flat Matte -->
      <section class="relative md:col-span-6 h-44 sm:h-52 md:h-auto md:min-h-screen bg-surface-container flex flex-col justify-end overflow-hidden p-4 sm:p-6 lg:p-section">
        <img
          src="${OVEN_IMAGE_PATH}"
          alt="Horno artesanal a leña de Queen Pizza"
          data-oven-bg-img
          class="absolute inset-0 w-full h-full object-cover"
        />
        <div class="absolute inset-0 bg-gradient-to-t from-surface via-surface/75 to-surface/20" aria-hidden="true"></div>
        <div class="hidden md:block absolute inset-y-0 right-0 w-24 bg-gradient-to-l from-surface to-transparent" aria-hidden="true"></div>

        <div class="relative z-10 max-w-lg flex flex-col gap-1.5 md:gap-gutter-sm">
          <div class="w-10 h-1 rounded-full bg-primary" aria-hidden="true"></div>
          <h1 class="font-display text-lg sm:text-xl md:text-2xl lg:text-display-lg text-on-surface text-balance leading-tight">
            Queen Pizza · Control de Inventarios
          </h1>
          <p class="hidden sm:block font-body text-xs md:text-sm lg:text-body-lg text-on-surface-variant text-pretty">
            Plataforma operativa de Stock y Auditoría IA para gestión de insumos, taras, despachos y conciliación IZI Soluciones en tiempo real.
          </p>
        </div>
      </section>

      <!-- Panel Derecho: Tarjeta de Autenticación -->
      <section class="md:col-span-6 flex items-center justify-center p-4 sm:p-6 lg:p-section bg-surface">
        <article class="w-full max-w-md bg-surface-container border border-outline-variant rounded-lg p-5 sm:p-6 lg:p-gutter-xl flex flex-col gap-4 md:gap-gutter-lg">
          <header class="flex flex-col items-center text-center">
            ${renderBrandLogo({
              variant: 'login',
              title: 'Queen Pizza Stock & Auditoría IA',
              subtitle: 'Ingresa tus credenciales para acceder al panel',
            })}
          </header>

          ${errorBanner}

          <form id="login-form" class="flex flex-col gap-gutter-md" novalidate>
            <div class="w-full flex flex-col gap-gutter-xs">
              <label for="email" class="font-label text-label-md text-on-surface">Correo electrónico</label>
              <div class="relative flex items-center">
                <span aria-hidden="true" class="absolute left-3.5 text-on-surface-variant pointer-events-none">
                  ${icons.mail('w-4 h-4')}
                </span>
                <input
                  id="email"
                  name="email"
                  type="email"
                  autocomplete="email"
                  inputmode="email"
                  placeholder="operaciones@queenpizza.bo"
                  required
                  class="w-full pl-10 pr-gutter-md py-3 rounded bg-surface-container-high border border-outline-variant text-body-md text-on-surface placeholder:text-on-surface-variant focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary transition-colors duration-state-change"
                />
              </div>
            </div>

            <div class="w-full flex flex-col gap-gutter-xs">
              <label for="password" class="font-label text-label-md text-on-surface">Contraseña</label>
              <div class="relative flex items-center">
                <span aria-hidden="true" class="absolute left-3.5 text-on-surface-variant pointer-events-none">
                  ${icons.lock('w-4 h-4')}
                </span>
                <input
                  id="password"
                  name="password"
                  type="password"
                  autocomplete="current-password"
                  placeholder="Ingresa tu contraseña"
                  required
                  class="w-full pl-10 pr-11 py-3 rounded bg-surface-container-high border border-outline-variant text-body-md text-on-surface placeholder:text-on-surface-variant focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary transition-colors duration-state-change"
                />
                <button
                  id="toggle-password"
                  type="button"
                  aria-label="Mostrar contraseña"
                  aria-pressed="false"
                  class="absolute right-2.5 p-1.5 rounded text-on-surface-variant hover:text-on-surface transition-colors duration-state-change"
                >
                  <span id="eye-open">${icons.eye('w-4 h-4')}</span>
                  <span id="eye-closed" class="hidden">${icons.eyeOff('w-4 h-4')}</span>
                </button>
              </div>
            </div>

            <div class="flex items-center justify-between pt-gutter-xs">
              <label class="inline-flex items-center gap-gutter-sm cursor-pointer select-none">
                <input
                  type="checkbox"
                  id="remember"
                  name="remember"
                  class="w-4 h-4 rounded-sm bg-surface-container-high border-outline-variant text-primary focus:ring-primary focus:ring-offset-surface-container"
                />
                <span class="font-body text-body-md text-on-surface-variant">Recordar sesión</span>
              </label>
            </div>

            <div class="pt-gutter-xs">
              <button
                id="btn-login-submit"
                type="submit"
                class="w-full inline-flex items-center justify-center gap-gutter-sm px-gutter-lg py-3 rounded bg-primary text-on-primary font-label text-label-lg transition-colors duration-state-change hover:bg-primary-hover disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <span id="login-submit-label">Ingresar</span>
              </button>
            </div>
          </form>
        </article>
      </section>
    </main>
  `;

  const passwordInput = root.querySelector('#password');
  const toggleBtn = root.querySelector('#toggle-password');
  const eyeOpen = root.querySelector('#eye-open');
  const eyeClosed = root.querySelector('#eye-closed');
  const form = root.querySelector('#login-form');
  const emailInput = root.querySelector('#email');
  const errorBox = root.querySelector('#login-error');
  const submitBtn = root.querySelector('#btn-login-submit');
  const submitLabel = root.querySelector('#login-submit-label');

  function showError(message) {
    if (!errorBox) return;
    errorBox.className =
      'rounded bg-error text-on-error px-3 py-2.5 font-body text-body-md flex items-start gap-2';
    errorBox.innerHTML = `${icons.alertCircle('w-4 h-4 shrink-0 mt-0.5')}<span>${escapeHtml(message)}</span>`;
  }

  function clearError() {
    if (!errorBox) return;
    errorBox.className = 'hidden';
    errorBox.innerHTML = '';
  }

  const handleToggle = () => {
    if (!passwordInput || !toggleBtn || !eyeOpen || !eyeClosed) return;
    const isPassword = passwordInput.type === 'password';
    passwordInput.type = isPassword ? 'text' : 'password';
    toggleBtn.setAttribute('aria-pressed', String(isPassword));
    toggleBtn.setAttribute('aria-label', isPassword ? 'Ocultar contraseña' : 'Mostrar contraseña');
    eyeOpen.classList.toggle('hidden', isPassword);
    eyeClosed.classList.toggle('hidden', !isPassword);
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    clearError();

    if (supabaseConfigError) {
      showError(supabaseConfigError);
      return;
    }

    if (!isSupabaseConfigured) {
      showError(
        'Falta configurar VITE_SUPABASE_URL y VITE_SUPABASE_ANON_KEY en las variables de entorno.'
      );
      return;
    }

    const email = (emailInput?.value || '').trim();
    const password = passwordInput?.value || '';
    if (!email || !password) {
      showError('Ingresa tu correo electrónico y contraseña.');
      return;
    }

    if (submitBtn) submitBtn.disabled = true;
    if (submitLabel) submitLabel.textContent = 'Verificando credenciales...';

    try {
      const supabase = getSupabaseClient();
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) {
        throw error;
      }

      await onAuthenticated();
    } catch (err) {
      const rawMsg = String(err?.message || '');
      const friendlyMsg = rawMsg.toLowerCase().includes('invalid login credentials')
        ? 'Correo o contraseña incorrectos. Verifica tus datos e intenta nuevamente.'
        : rawMsg || 'No se pudo iniciar sesión en Supabase Auth.';
      showError(friendlyMsg);
      if (submitBtn) submitBtn.disabled = false;
      if (submitLabel) submitLabel.textContent = 'Ingresar';
    }
  };

  toggleBtn?.addEventListener('click', handleToggle);
  form?.addEventListener('submit', handleSubmit);

  return () => {
    toggleBtn?.removeEventListener('click', handleToggle);
    form?.removeEventListener('submit', handleSubmit);
  };
}
