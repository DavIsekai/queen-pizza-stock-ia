import { icons } from './lib/icons.js';
import {
  getSupabaseClient,
  isSupabaseConfigured,
  supabase,
  supabaseConfigError,
} from './lib/supabaseClient.js';
import { escapeHtml } from './lib/utils.js';
import { mountAdminAuditPage } from './pages/AdminAudit.js';
import { mountKitchenInventoryPage } from './pages/KitchenInventory.js';
import { mountLoginPage } from './pages/Login.js';
import { mountWarehouseCentralPage } from './pages/WarehouseCentral.js';

/**
 * Conmutador compacto de vistas para el rol admin (se integra dentro del header de cada vista).
 * Los clics se delegan en el contenedor de la vista, por lo que sobrevive a los re-render.
 */
function renderAdminSwitch(activeRoute) {
  const tabs = [
    { key: 'admin', label: 'Gerencia IA', short: 'Gerencia' },
    { key: 'warehouse', label: 'Almacén Central', short: 'Almacén' },
    { key: 'kitchen', label: 'Vista Cocina', short: 'Cocina' },
  ];

  const buttons = tabs
    .map((tab) => {
      const isActive = tab.key === activeRoute;
      const cls = isActive
        ? 'bg-primary text-on-primary'
        : 'text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high';
      return `<button type="button" data-admin-route="${tab.key}" aria-pressed="${isActive}" class="qp-transition qp-press px-2.5 py-1 rounded font-label text-xs font-medium whitespace-nowrap ${cls}"><span class="hidden lg:inline">${escapeHtml(tab.label)}</span><span class="lg:hidden">${escapeHtml(tab.short)}</span></button>`;
    })
    .join('');

  return `<div id="admin-nav-bar" role="group" aria-label="Cambiar vista (Administrador)" class="inline-flex items-center gap-0.5 p-0.5 rounded-md bg-surface border border-outline-variant shrink-0">${buttons}</div>`;
}

function renderLoadingState(root, message = 'Cargando sesión operativa...') {
  root.innerHTML = `
    <div class="min-h-screen bg-surface text-on-surface flex items-center justify-center p-gutter-lg">
      <div class="bg-surface-container border border-outline-variant rounded-md px-gutter-lg py-gutter-md flex items-center gap-3">
        <span class="text-primary animate-spin">${icons.refresh('w-4 h-4')}</span>
        <span class="font-body text-body-md text-on-surface">${escapeHtml(message)}</span>
      </div>
    </div>
  `;
}

/**
 * Inicializa el enrutador principal de Queen Pizza basado en sesion y rol.
 * @param {HTMLElement | null} root
 */
export async function initRouter(root) {
  if (!root) return;

  let currentCleanup = null;
  let adminActiveRoute = 'admin';

  const runCleanup = () => {
    if (typeof currentCleanup === 'function') {
      currentCleanup();
      currentCleanup = null;
    }
  };

  const handleSignOut = async () => {
    try {
      if (supabase) {
        await supabase.auth.signOut();
      }
    } finally {
      adminActiveRoute = 'admin';
      await resolveAndRender();
    }
  };

  const renderLogin = (initialError = '') => {
    runCleanup();
    currentCleanup = mountLoginPage(root, {
      initialError,
      onAuthenticated: () => resolveAndRender(),
    });
  };

  const renderRoleView = ({ profile, branches, route }) => {
    runCleanup();
    root.innerHTML = '';

    const cleanupFns = [];

    const viewContainer = document.createElement('div');
    root.appendChild(viewContainer);

    if (profile.role === 'admin') {
      const onSwitchClick = (event) => {
        const btn = event.target.closest('[data-admin-route]');
        if (!btn) return;
        const nextRoute = btn.getAttribute('data-admin-route');
        if (nextRoute && nextRoute !== adminActiveRoute) {
          adminActiveRoute = nextRoute;
          renderRoleView({ profile, branches, route: adminActiveRoute });
        }
      };
      viewContainer.addEventListener('click', onSwitchClick);
      cleanupFns.push(() => viewContainer.removeEventListener('click', onSwitchClick));
    }

    const commonProps = {
      supabase: getSupabaseClient(),
      profile,
      branches,
      onSignOut: handleSignOut,
      // HTML del conmutador de vistas (solo admin); cada vista lo integra en su propio header
      renderAdminSwitch: () => (profile.role === 'admin' ? renderAdminSwitch(route) : ''),
    };

    let pageCleanup = null;
    if (route === 'kitchen') {
      pageCleanup = mountKitchenInventoryPage(viewContainer, commonProps);
    } else if (route === 'warehouse') {
      pageCleanup = mountWarehouseCentralPage(viewContainer, commonProps);
    } else {
      pageCleanup = mountAdminAuditPage(viewContainer, commonProps);
    }

    if (typeof pageCleanup === 'function') {
      cleanupFns.push(pageCleanup);
    }

    currentCleanup = () => {
      cleanupFns.forEach((fn) => fn());
    };
  };

  async function resolveAndRender() {
    if (!isSupabaseConfigured || !supabase) {
      renderLogin(
        supabaseConfigError ||
          'Variables VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY no configuradas. Revisa .env.local.'
      );
      return;
    }

    renderLoadingState(root, 'Verificando sesión y perfil...');

    try {
      const { data: sessionData, error: sessionErr } = await supabase.auth.getSession();
      if (sessionErr || !sessionData?.session) {
        renderLogin();
        return;
      }

      const userId = sessionData.session.user.id;
      const [{ data: profile, error: profileErr }, { data: branches, error: branchesErr }] =
        await Promise.all([
          supabase
            .from('profiles')
            .select('id, full_name, role, branch_id, active')
            .eq('id', userId)
            .maybeSingle(),
          supabase
            .from('branches')
            .select('id, code, name, active')
            .eq('active', true)
            .order('code', { ascending: true }),
        ]);

      if (profileErr || !profile) {
        await supabase.auth.signOut();
        renderLogin('Tu usuario no tiene un perfil operativo configurado en public.profiles.');
        return;
      }

      if (!profile.active) {
        await supabase.auth.signOut();
        renderLogin('Tu cuenta se encuentra inactiva. Contacta con Gerencia.');
        return;
      }

      if (branchesErr) {
        renderLogin(`No se pudo cargar el catálogo de sucursales: ${branchesErr.message}`);
        return;
      }

      const branchesList = branches || [];
      let targetRoute = 'kitchen';
      if (profile.role === 'almacen') {
        targetRoute = 'warehouse';
      } else if (profile.role === 'admin') {
        targetRoute = adminActiveRoute;
      }

      renderRoleView({
        profile,
        branches: branchesList,
        route: targetRoute,
      });
    } catch (err) {
      renderLogin(err?.message || 'Error inesperado cargando la sesión.');
    }
  }

  if (supabase) {
    supabase.auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_OUT') {
        adminActiveRoute = 'admin';
        renderLogin();
      }
    });
  }

  await resolveAndRender();
}
