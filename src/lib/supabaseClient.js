import { createClient } from '@supabase/supabase-js';

/**
 * URL base cruda desde VITE_SUPABASE_URL sin barras finales.
 * @type {string}
 */
const rawSupabaseUrl = (import.meta.env.VITE_SUPABASE_URL || '').trim().replace(/\/+$/, '');

/**
 * Llave publica del proyecto Supabase (inyectada por Vite desde VITE_SUPABASE_ANON_KEY).
 * Compatible tanto con las nuevas llaves `sb_publishable_...` como con claves anon JWT legadas.
 * @type {string}
 */
const supabasePublishableKey = (import.meta.env.VITE_SUPABASE_ANON_KEY || '').trim();

/**
 * Valida defensivamente la URL base de Supabase para prevenir el error
 * "Invalid path specified in request URL" cuando se pega una ruta del Dashboard o REST.
 * @param {string} url
 * @returns {string | null}
 */
function validateSupabaseUrl(url) {
  if (!url) {
    return null;
  }
  const lower = url.toLowerCase();
  if (lower.includes('/dashboard') || lower.includes('/rest/v1')) {
    const message =
      'VITE_SUPABASE_URL inválida: contiene "/dashboard" o "/rest/v1". Usa únicamente la URL base del proyecto (ejemplo: https://tu-proyecto.supabase.co).';
    console.error(`[Queen Pizza] ${message} Valor recibido: ${url}`);
    return message;
  }
  return null;
}

/**
 * Mensaje de error de configuracion si VITE_SUPABASE_URL tiene una ruta invalida.
 * @type {string | null}
 */
export const supabaseConfigError = validateSupabaseUrl(rawSupabaseUrl);

const supabaseUrl = supabaseConfigError ? '' : rawSupabaseUrl;

/**
 * Indica si las variables de entorno requeridas para conectar con Supabase estan configuradas y son validas.
 * @type {boolean}
 */
export const isSupabaseConfigured = Boolean(
  supabaseUrl && supabasePublishableKey && !supabaseConfigError
);

/**
 * Instancia compartida del cliente Supabase para el navegador.
 * Si faltan variables de entorno o la URL es invalida, exporta `null` para permitir
 * validacion controlada en la UI sin romper el montaje inicial.
 */
export const supabase = isSupabaseConfigured
  ? createClient(supabaseUrl, supabasePublishableKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    })
  : null;

/**
 * Devuelve la instancia activa de Supabase o lanza un error explícito si falta configuración.
 * @returns {import('@supabase/supabase-js').SupabaseClient}
 */
export function getSupabaseClient() {
  if (supabaseConfigError) {
    throw new Error(supabaseConfigError);
  }
  if (!supabase) {
    throw new Error(
      'Falta configurar VITE_SUPABASE_URL o VITE_SUPABASE_ANON_KEY en el archivo .env.local.'
    );
  }
  return supabase;
}

/**
 * Obtiene el JWT de sesión vigente para autenticar peticiones hacia /api/*.
 * @returns {Promise<string | null>}
 */
export async function getAccessToken() {
  if (!supabase) {
    return null;
  }
  const { data, error } = await supabase.auth.getSession();
  if (error || !data?.session) {
    return null;
  }
  return data.session.access_token;
}
