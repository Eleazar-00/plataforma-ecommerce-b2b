// ============================================================================
// SUPABASE EDGE FUNCTION: cfdi-prepare
// ============================================================================
// Prepara la integración fiscal SAT para CFDI 4.0 (Ingreso PUE/PPD) y
// Complemento para Recepción de Pagos 2.0 conforme a la Regla 2.7.1.32 RMF.
//
// REGLAS OBLIGATORIAS:
// - Nunca solicita e.firma, archivos .cer/.key ni contraseñas del SAT al comprador.
// - El CSD del emisor y las credenciales del PAC viven solo en secretos de servidor.
// - Si no hay PAC configurado, NO simula un timbrado: deja uuid_fiscal = NULL y
//   estado_timbrado = 'pendiente_configuracion_pac', documentando lo pendiente.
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

function calcularFechaLimiteRMF(fechaPagoIso: string): string {
  const f = new Date(fechaPagoIso);
  const lim = new Date(Date.UTC(f.getUTCFullYear(), f.getUTCMonth() + 1, 5));
  return lim.toISOString().slice(0, 10);
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return jsonResp({ error: 'Método no permitido.' }, 405);

  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) return jsonResp({ error: 'Falta token de autorización.' }, 401);

    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
    const pacProvider = Deno.env.get('SAT_PAC_PROVIDER') ?? '';
    const pacApiKey = Deno.env.get('SAT_PAC_API_KEY') ?? '';

    const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey);
    const token = authHeader.replace(/^Bearer\s+/i, '');
    const { data: userData, error: authErr } = await supabaseAdmin.auth.getUser(token);
    if (authErr || !userData?.user) return jsonResp({ error: 'Sesión inválida.' }, 401);

    const { id_pedido, id_pago, metodo_pago_sat, tipo_comprobante, num_parcialidad, saldo_anterior, importe_pagado } = await req.json();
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
      .select('*, emisora:id_empresa_proveedora(rfc, razon_social), receptora:id_empresa_compradora(rfc, razon_social)')
      .eq('id_pedido', id_pedido)
      .single();

    if (!pedido) return jsonResp({ error: 'Pedido no encontrado.' }, 404);
    if (!esAdmin && usuario.id_empresa !== pedido.id_empresa_proveedora && usuario.id_empresa !== pedido.id_empresa_compradora) {
      return jsonResp({ error: 'No autorizado para gestionar comprobantes fiscales de este pedido.' }, 403);
    }

    const metodoSat = metodo_pago_sat === 'PPD' ? 'PPD' : 'PUE';
    const tipoComp = tipo_comprobante === 'P_complemento_pago_20' ? 'P_complemento_pago_20' : 'I_ingreso';

    // Regla SAT: No emitir complemento de pago para operaciones PUE
    if (tipoComp === 'P_complemento_pago_20' && metodoSat !== 'PPD') {
      return jsonResp({ error: 'El Complemento para Recepción de Pagos 2.0 aplica únicamente a operaciones PPD (parcialidades o diferido).' }, 400);
    }

    const importe = Number(importe_pagado ?? pedido.total);
    const saldoAnt = Number(saldo_anterior ?? pedido.total);
    const saldoIns = Math.max(0, Number((saldoAnt - importe).toFixed(2)));
    const pacConfigurado = Boolean(pacProvider && pacApiKey);

    const { data: cfdi, error: errIns } = await supabaseAdmin
      .from('comprobante_fiscal_cfdi')
      .insert({
        id_pedido: pedido.id_pedido,
        id_pago: id_pago || null,
        id_empresa_emisora: pedido.id_empresa_proveedora,
        id_empresa_receptora: pedido.id_empresa_compradora,
        tipo_comprobante: tipoComp,
        metodo_pago_sat: metodoSat,
        forma_pago_sat: metodoSat === 'PPD' && tipoComp === 'I_ingreso' ? '99' : '03',
        uso_cfdi: pedido.datos_fiscales_snapshot?.uso_cfdi || 'G03',
        rfc_emisor: pedido.emisora.rfc,
        rfc_receptor: pedido.receptora.rfc,
        subtotal: pedido.subtotal,
        iva: pedido.iva,
        total: pedido.total,
        moneda: 'MXN',
        num_parcialidad: tipoComp === 'P_complemento_pago_20' ? Number(num_parcialidad || 1) : null,
        saldo_anterior: tipoComp === 'P_complemento_pago_20' ? saldoAnt : null,
        importe_pagado: tipoComp === 'P_complemento_pago_20' ? importe : null,
        saldo_insoluto: tipoComp === 'P_complemento_pago_20' ? saldoIns : null,
        uuid_fiscal: null,
        estado_timbrado: pacConfigurado ? 'pendiente_timbrado' : 'pendiente_configuracion_pac',
        fecha_limite_complemento: metodoSat === 'PPD' ? calcularFechaLimiteRMF(new Date().toISOString()) : null,
        pac_proveedor: pacProvider || null,
        observaciones: pacConfigurado
          ? 'Registro preparado para envío al PAC configurado con CSD del emisor.'
          : 'Pendiente configurar SAT_PAC_PROVIDER, SAT_PAC_API_KEY y CSD del emisor en Supabase Secrets. No se simula timbrado.'
      })
      .select()
      .single();

    if (errIns) throw new Error(errIns.message);

    return jsonResp(
      {
        ok: true,
        cfdi,
        pac_configurado: pacConfigurado,
        aviso: pacConfigurado
          ? 'Estructura CFDI lista para timbrado con PAC.'
          : 'Registro fiscal guardado sin simular timbrado; configure las credenciales del PAC y CSD del emisor en el servidor.'
      },
      201
    );
  } catch (error) {
    return jsonResp({ error: error instanceof Error ? error.message : 'Error preparando registro CFDI.' }, 500);
  }
});
