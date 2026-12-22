import { createClient } from '@supabase/supabase-js';

/**
 * Inicialización centralizada del cliente de Supabase para Trimexi.com.
 * Lee exclusivamente variables públicas de Vite (nunca service_role ni secretos).
 */
const supabaseUrl = import.meta.env.VITE_SUPABASE_URL?.trim() || '';
const supabasePublicKey = (
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
  import.meta.env.VITE_SUPABASE_ANON_KEY ||
  ''
).trim();

export const isSupabaseConfigured = Boolean(supabaseUrl && supabasePublicKey);

if (!isSupabaseConfigured) {
  console.warn(
    '[Trimexi] Supabase no está configurado. Crea `.env.local` a partir de `.env.example` ' +
    'y define VITE_SUPABASE_URL junto con VITE_SUPABASE_PUBLISHABLE_KEY (o VITE_SUPABASE_ANON_KEY).'
  );
}

export const supabase = isSupabaseConfigured
  ? createClient(supabaseUrl, supabasePublicKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
        storageKey: 'trimexi-auth-session'
      },
      global: {
        headers: {
          'X-Client-Info': 'trimexi-web-b2b/1.0.0'
        }
      }
    })
  : null;

/**
 * Devuelve el cliente de Supabase o lanza un error claro si faltan variables de entorno.
 */
export function getSupabaseClient() {
  if (!supabase) {
    throw new Error(
      'Falta configurar la conexión a Supabase. Verifica VITE_SUPABASE_URL y VITE_SUPABASE_PUBLISHABLE_KEY en .env.local.'
    );
  }
  return supabase;
}

/**
 * Comprueba de forma segura si existe una sesión autenticada activa.
 */
export async function getActiveSession() {
  if (!supabase) return null;
  const { data, error } = await supabase.auth.getSession();
  if (error) {
    console.error('[Trimexi] Error al consultar sesión:', error.message);
    return null;
  }
  return data.session;
}
