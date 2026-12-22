/**
 * Punto de entrada compatible con la estructura scripts/ del proyecto.
 * Re-exporta el cliente oficial de Supabase definido en src/lib/supabaseClient.js.
 */
export {
  supabase,
  isSupabaseConfigured,
  getSupabaseClient,
  getActiveSession
} from '../src/lib/supabaseClient.js';
