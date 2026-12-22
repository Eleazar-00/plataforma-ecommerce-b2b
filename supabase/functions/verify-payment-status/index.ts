// ============================================================================
// SUPABASE EDGE FUNCTION: verify-payment-status
// ============================================================================
// Permite a la pantalla de confirmación/retorno consultar el estado REAL de un
// pago registrado en el backend (nunca confiar en parámetros de la URL de retorno).
// Aplica aislamiento B2B estricto: solo comprador, proveedor del pedido o admin.
// ============================================================================

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS'
};

function jsonResp(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' }
  });
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return jsonResp({ error: 'Método no permitido.' }, 405);

  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) return jsonResp({ error: 'Falta token de autorización.' }, 401);

    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
    const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey);

    const token = authHeader.replace(/^Bearer\s+/i, '');
    const { data: userData, error: authErr } = await supabaseAdmin.auth.getUser(token);
    if (authErr || !userData?.user) return jsonResp({ error: 'Sesión inválida.' }, 401);

    const { id_pedido } = await req.json();
    if (!id_pedido) return jsonResp({ error: 'id_pedido es obligatorio.' }, 400);

    const { data: usuario } = await supabaseAdmin
      .from('usuario')
      .select('id_usuario, id_empresa, estado, usuario_rol(rol:id_rol(nombre_rol))')
      .eq('auth_user_id', userData.user.id)
      .maybeSingle();

    if (!usuario || usuario.estado !== 'activo') return jsonResp({ error: 'Usuario no autorizado.' }, 403);

    const esAdmin = (usuario.usuario_rol || []).some(
      (r: { rol?: { nombre_rol?: string } }) => r.rol?.nombre_rol === 'admin'
    );

    const { data: pedido } = await supabaseAdmin
      .from('pedido')
      .select('id_pedido, folio, total, estado, id_empresa_compradora, id_empresa_proveedora')
      .eq('id_pedido', id_pedido)
      .maybeSingle();

    if (!pedido) return jsonResp({ error: 'Pedido no encontrado.' }, 404);

    const esParte =
      usuario.id_empresa === pedido.id_empresa_compradora ||
      usuario.id_empresa === pedido.id_empresa_proveedora;

    if (!esAdmin && !esParte) {
      return jsonResp({ error: 'Acceso denegado: el pedido pertenece a otra empresa.' }, 403);
    }

    const { data: pagos } = await supabaseAdmin
      .from('pago')
      .select('id_pago, metodo_pago, proveedor_pasarela, id_transaccion_externa, monto, moneda, estado, estado_pasarela_raw, marca_tarjeta, ultimos_cuatro, requiere_3ds, estado_3ds, verificado_en_api, fecha_pago, fecha_confirmacion')
      .eq('id_pedido', id_pedido)
      .order('fecha_pago', { ascending: false });

    return jsonResp({
      ok: true,
      pedido: {
        id_pedido: pedido.id_pedido,
        folio: pedido.folio,
        total: pedido.total,
        estado: pedido.estado
      },
      ultimo_pago: pagos?.[0] ?? null,
      pagos: pagos ?? [],
      aviso: 'Estado consultado directamente en el servidor; los parámetros de URL no aprueban transacciones.'
    });
  } catch (error) {
    return jsonResp({ error: error instanceof Error ? error.message : 'Error consultando estado del pago.' }, 500);
  }
});
