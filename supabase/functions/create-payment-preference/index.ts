// ============================================================================
// SUPABASE EDGE FUNCTION: create-payment-preference
// ============================================================================
// Crea una preferencia segura en la API oficial de Mercado Pago (Checkout Pro)
// calculando el total EXCLUSIVAMENTE desde PostgreSQL (nunca desde el navegador).
//
// SEGURIDAD:
// - MP_ACCESS_TOKEN vive exclusivamente en Supabase Secrets (nunca en frontend).
// - Comunicación saliente obligatoria por HTTPS (TLS 1.2/1.3).
// - binary_mode: false para habilitar flujo de autenticación 3D Secure 2.
// - Trimexi nunca solicita, recibe ni almacena números completos de tarjeta ni CVV.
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

function esHttpsSeguro(url: string, permitirLocal: boolean): boolean {
  try {
    const parsed = new URL(url);
    if (parsed.protocol === 'https:') return true;
    return permitirLocal && (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1');
  } catch {
    return false;
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return jsonResp({ error: 'Método no permitido.' }, 405);

  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) return jsonResp({ error: 'Falta token de autorización.' }, 401);

    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
    const mpAccessToken = Deno.env.get('MP_ACCESS_TOKEN') ?? '';
    const mpEnvironment = (Deno.env.get('MP_ENVIRONMENT') ?? 'sandbox').toLowerCase() === 'produccion' ? 'produccion' : 'sandbox';
    const appBaseUrl = Deno.env.get('APP_BASE_URL') ?? 'https://trimexi.com';
    const webhookUrl = Deno.env.get('MP_WEBHOOK_URL') ?? `${supabaseUrl}/functions/v1/payment-webhook`;

    if (!supabaseUrl || !serviceRoleKey) {
      return jsonResp({ error: 'Configuración base de Supabase incompleta.' }, 500);
    }

    if (!mpAccessToken) {
      return jsonResp(
        {
          error: 'La pasarela Mercado Pago aún no tiene configurada la credencial MP_ACCESS_TOKEN en Supabase Secrets.',
          requiere_configuracion: true,
          entorno: mpEnvironment
        },
        503
      );
    }

    const permitirLocal = mpEnvironment === 'sandbox';
    if (!esHttpsSeguro(webhookUrl, permitirLocal) || !esHttpsSeguro(appBaseUrl, permitirLocal)) {
      return jsonResp({ error: 'Las URLs de retorno y Webhook deben usar HTTPS obligatorio.' }, 400);
    }

    const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey);
    const token = authHeader.replace(/^Bearer\s+/i, '');
    const { data: userData, error: authErr } = await supabaseAdmin.auth.getUser(token);
    if (authErr || !userData?.user) return jsonResp({ error: 'Sesión inválida o expirada.' }, 401);

    const body = await req.json();
    const idPedido = String(body?.id_pedido ?? '').trim();
    const metodoPagoSat = body?.metodo_pago_sat === 'PPD' ? 'PPD' : 'PUE';

    if (!idPedido) return jsonResp({ error: 'El campo id_pedido es obligatorio.' }, 400);

    // 1. Verificar usuario empresarial y pertenencia al pedido
    const { data: usuario, error: errUsr } = await supabaseAdmin
      .from('usuario')
      .select('id_usuario, id_empresa, nombre, correo, estado')
      .eq('auth_user_id', userData.user.id)
      .single();

    if (errUsr || !usuario || usuario.estado !== 'activo') {
      return jsonResp({ error: 'Usuario empresarial inactivo o no encontrado.' }, 403);
    }

    const { data: pedido, error: errPed } = await supabaseAdmin
      .from('pedido')
      .select('id_pedido, folio, id_empresa_compradora, id_empresa_proveedora, subtotal, descuento, envio, iva, total, estado')
      .eq('id_pedido', idPedido)
      .single();

    if (errPed || !pedido) return jsonResp({ error: 'Pedido no encontrado.' }, 404);

    if (pedido.id_empresa_compradora !== usuario.id_empresa) {
      return jsonResp({ error: 'No autorizado para iniciar el pago de un pedido de otra empresa.' }, 403);
    }

    if (pedido.estado !== 'pendiente_pago') {
      return jsonResp({ error: `El pedido ${pedido.folio} no está pendiente de pago (estado actual: ${pedido.estado}).` }, 409);
    }

    const montoTotalServidor = Number(pedido.total);
    if (!Number.isFinite(montoTotalServidor) || montoTotalServidor <= 0) {
      return jsonResp({ error: 'El importe calculado en servidor para el pedido es inválido.' }, 400);
    }

    // 2. Construir preferencia oficial de Mercado Pago (siempre importe de BD, nunca del cliente)
    const retornoBase = `${appBaseUrl.replace(/\/$/, '')}/paginas/pagos/registrar-pago.html?retorno_pasarela=1&pedido=${pedido.id_pedido}`;
    const preferenciaPayload = {
      items: [
        {
          id: pedido.folio,
          title: `Pedido Mayorista Trimexi ${pedido.folio}`,
          description: `Operación B2B — Subtotal + envío + IVA 16% (verificado en servidor)`,
          quantity: 1,
          currency_id: 'MXN',
          unit_price: Number(montoTotalServidor.toFixed(2))
        }
      ],
      payer: {
        name: usuario.nombre,
        email: usuario.correo
      },
      external_reference: pedido.id_pedido,
      notification_url: webhookUrl,
      back_urls: {
        success: `${retornoBase}&resultado=exito`,
        pending: `${retornoBase}&resultado=pendiente`,
        failure: `${retornoBase}&resultado=fallo`
      },
      auto_return: 'approved',
      // binary_mode: false permite 3D Secure 2 (challenge bancario y estados pendientes de autenticación)
      binary_mode: false,
      statement_descriptor: 'TRIMEXI B2B',
      metadata: {
        id_pedido: pedido.id_pedido,
        folio: pedido.folio,
        id_empresa_compradora: pedido.id_empresa_compradora,
        id_empresa_proveedora: pedido.id_empresa_proveedora,
        id_usuario_comprador: usuario.id_usuario,
        entorno: mpEnvironment,
        metodo_pago_sat: metodoPagoSat
      }
    };

    const mpResp = await fetch('https://api.mercadopago.com/checkout/preferences', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${mpAccessToken}`,
        'Content-Type': 'application/json',
        'X-Idempotency-Key': `pref-${pedido.id_pedido}-${Date.now()}`
      },
      body: JSON.stringify(preferenciaPayload)
    });

    const mpData = await mpResp.json();
    if (!mpResp.ok || !mpData?.id) {
      return jsonResp(
        { error: mpData?.message || 'Mercado Pago rechazó la creación de la preferencia de pago.' },
        502
      );
    }

    // 3. Registrar intento de pago pendiente en public.pago (sin datos sensibles de tarjeta)
    const { data: pagoCreado, error: errPago } = await supabaseAdmin
      .from('pago')
      .insert({
        id_pedido: pedido.id_pedido,
        id_empresa_compradora: pedido.id_empresa_compradora,
        id_usuario_registra: usuario.id_usuario,
        metodo_pago: 'pasarela_externa',
        proveedor_pasarela: 'mercado_pago',
        id_preferencia_externa: String(mpData.id),
        monto: Number(montoTotalServidor.toFixed(2)),
        moneda: 'MXN',
        referencia: `MP-PREF-${String(mpData.id).slice(0, 40)}`,
        estado: 'pendiente',
        estado_pasarela_raw: 'preference_created',
        entorno_pasarela: mpEnvironment,
        metodo_pago_sat: metodoPagoSat,
        verificado_en_api: false
      })
      .select('id_pago, estado, monto, moneda, entorno_pasarela')
      .single();

    if (errPago) throw new Error(errPago.message);

    const checkoutUrl = mpEnvironment === 'produccion' ? mpData.init_point : mpData.sandbox_init_point || mpData.init_point;

    return jsonResp(
      {
        ok: true,
        id_pago: pagoCreado.id_pago,
        id_preferencia: mpData.id,
        checkout_url: checkoutUrl,
        entorno: mpEnvironment,
        monto_servidor: montoTotalServidor,
        moneda: 'MXN',
        aviso: 'El pago solo se confirmará tras validación criptográfica del Webhook y verificación directa con la API de Mercado Pago.'
      },
      201
    );
  } catch (error) {
    return jsonResp(
      { error: error instanceof Error ? error.message : 'Error interno al crear la preferencia de pago.' },
      500
    );
  }
});
