// ============================================================================
// SUPABASE EDGE FUNCTION: payment-webhook
// ============================================================================
// Receptor oficial de notificaciones Webhook de Mercado Pago con:
//   1. Validación criptográfica HMAC-SHA256 oficial (`x-signature` + `x-request-id` + `data.id`)
//      con comparación en tiempo constante y validación de antigüedad del timestamp.
//   2. Idempotencia estricta mediante `public.webhook_notificacion_pago`.
//   3. Verificación directa obligatoria contra la API oficial de Mercado Pago
//      (`GET https://api.mercadopago.com/v1/payments/{id}`): existencia, pedido,
//      importe exacto, moneda MXN, entorno y cuenta comercial.
//   4. Soporte 3D Secure 2 y actualización atómica vía `fn_confirmar_pago_pasarela`.
// ============================================================================

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'content-type, x-signature, x-request-id',
  'Access-Control-Allow-Methods': 'POST, OPTIONS'
};

function jsonResp(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' }
  });
}

function parsearSignature(header: string | null): { ts: string; v1: string } | null {
  if (!header) return null;
  let ts = '';
  let v1 = '';
  for (const parte of header.split(',')) {
    const [k, v] = parte.split('=').map((s) => s?.trim());
    if (k === 'ts' && v) ts = v;
    if (k === 'v1' && v) v1 = v.toLowerCase();
  }
  if (!/^\d+$/.test(ts) || !/^[0-9a-f]{64}$/.test(v1)) return null;
  return { ts, v1 };
}

function comparacionTiempoConstante(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

async function calcularHmacHex(secreto: string, mensaje: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secreto),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(mensaje));
  return Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function mapearEstadoY3DS(pagoApi: Record<string, unknown>) {
  const raw = String(pagoApi.status ?? '').toLowerCase();
  const detalle = String(pagoApi.status_detail ?? '').toLowerCase();
  const monto = Number(pagoApi.transaction_amount ?? 0);
  const reembolsado = Number(pagoApi.transaction_amount_refunded ?? 0);
  const requiere3ds = Boolean(pagoApi.three_ds_info || detalle.includes('challenge') || detalle.includes('3ds'));

  if (detalle === 'pending_challenge') {
    return { estado: 'requiere_autenticacion', requiere3ds: true, estado3ds: 'challenge_requerido' };
  }
  if (raw === 'approved' && reembolsado > 0 && reembolsado < monto) {
    return { estado: 'reembolsado_parcial', requiere3ds, estado3ds: requiere3ds ? 'autenticado' : 'no_aplica' };
  }

  const mapa: Record<string, string> = {
    approved: 'confirmado',
    authorized: 'autorizado',
    in_process: 'en_procesamiento',
    pending: 'pendiente',
    in_mediation: 'en_disputa',
    rejected: 'rechazado',
    cancelled: 'cancelado',
    refunded: 'reembolsado',
    charged_back: 'en_disputa'
  };

  let estado3ds = 'no_aplica';
  if (requiere3ds) {
    estado3ds = raw === 'approved' ? 'autenticado' : raw === 'rejected' ? 'rechazado' : 'pendiente';
  }

  return { estado: mapa[raw] ?? 'pendiente', requiere3ds, estado3ds };
}

function mapearMetodoPago(paymentTypeId: string): string {
  const tipo = paymentTypeId.toLowerCase();
  if (tipo === 'credit_card') return 'tarjeta_credito';
  if (tipo === 'debit_card') return 'tarjeta_debito';
  if (tipo === 'ticket') return 'oxxo';
  if (tipo === 'bank_transfer') return 'spei_pasarela';
  return 'pasarela_externa';
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return jsonResp({ error: 'Método no permitido.' }, 405);

  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  const webhookSecret = Deno.env.get('MP_WEBHOOK_SECRET') ?? '';
  const mpAccessToken = Deno.env.get('MP_ACCESS_TOKEN') ?? '';
  const mpEnvironment = (Deno.env.get('MP_ENVIRONMENT') ?? 'sandbox').toLowerCase() === 'produccion' ? 'produccion' : 'sandbox';
  const mpCollectorId = Deno.env.get('MP_COLLECTOR_ID') ?? '';
  const maxDriftSeconds = Number(Deno.env.get('MP_WEBHOOK_TOLERANCE_SECONDS') ?? '300');

  if (!supabaseUrl || !serviceRoleKey || !webhookSecret || !mpAccessToken) {
    return jsonResp({ error: 'Faltan secretos de servidor para procesar Webhooks de pago.' }, 500);
  }

  const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey);

  try {
    const url = new URL(req.url);
    const body = await req.json().catch(() => ({}));
    const xSignature = req.headers.get('x-signature');
    const xRequestId = req.headers.get('x-request-id') ?? '';
    const dataId = String(url.searchParams.get('data.id') ?? body?.data?.id ?? '').trim();
    const tipoEvento = String(body?.action ?? body?.type ?? url.searchParams.get('type') ?? 'payment.updated');
    const idEventoExterno = String(body?.id ?? xRequestId ?? `${tipoEvento}-${dataId}-${Date.now()}`);

    // 1. Validar encabezados obligatorios
    const sigParsed = parsearSignature(xSignature);
    if (!sigParsed || !xRequestId || !dataId) {
      await supabaseAdmin.from('webhook_notificacion_pago').insert({
        id_evento_externo: idEventoExterno,
        clave_idempotencia: `invalid-hdr-${xRequestId || Date.now()}-${crypto.randomUUID()}`,
        proveedor: 'mercado_pago',
        tipo_evento: tipoEvento,
        id_transaccion_externa: dataId || null,
        firma_valida: false,
        resultado_validacion: 'encabezados_faltantes',
        estado_procesamiento: 'rechazado',
        detalle_resultado: 'Faltan encabezados x-signature, x-request-id o data.id.'
      });
      return jsonResp({ error: 'Encabezados criptográficos obligatorios faltantes o inválidos.' }, 401);
    }

    // 2. Validar frescura del timestamp (prevenir replay de notificaciones antiguas)
    const ahoraSeg = Math.floor(Date.now() / 1000);
    const tsNum = Number(sigParsed.ts);
    if (Math.abs(ahoraSeg - tsNum) > maxDriftSeconds) {
      await supabaseAdmin.from('webhook_notificacion_pago').insert({
        id_evento_externo: idEventoExterno,
        clave_idempotencia: `expired-${xRequestId}-${sigParsed.ts}`,
        proveedor: 'mercado_pago',
        tipo_evento: tipoEvento,
        id_transaccion_externa: dataId,
        firma_valida: false,
        timestamp_header: tsNum,
        resultado_validacion: 'timestamp_expirado',
        estado_procesamiento: 'rechazado',
        detalle_resultado: 'Notificación fuera de la ventana temporal permitida.'
      });
      return jsonResp({ error: 'Notificación expirada.' }, 401);
    }

    // 3. Reconstruir manifest oficial de Mercado Pago y verificar HMAC-SHA256 en tiempo constante
    const manifest = `id:${dataId.toLowerCase()};request-id:${xRequestId};ts:${sigParsed.ts};`;
    const calculada = await calcularHmacHex(webhookSecret, manifest);
    const firmaValida = comparacionTiempoConstante(calculada, sigParsed.v1);

    if (!firmaValida) {
      await supabaseAdmin.from('webhook_notificacion_pago').insert({
        id_evento_externo: idEventoExterno,
        clave_idempotencia: `bad-sig-${xRequestId}-${sigParsed.ts}-${crypto.randomUUID()}`,
        proveedor: 'mercado_pago',
        tipo_evento: tipoEvento,
        id_transaccion_externa: dataId,
        firma_valida: false,
        timestamp_header: tsNum,
        resultado_validacion: 'firma_invalida',
        estado_procesamiento: 'rechazado',
        detalle_resultado: 'La firma HMAC-SHA256 no coincide con el secreto configurado.'
      });
      return jsonResp({ error: 'Firma criptográfica inválida.' }, 401);
    }

    // 4. Control estricto de idempotencia (evitar reprocesar eventos repetidos)
    const claveIdempotencia = `mp:${tipoEvento}:${dataId}:${xRequestId}`;
    const { data: existente } = await supabaseAdmin
      .from('webhook_notificacion_pago')
      .select('id_webhook_log, estado_procesamiento')
      .eq('clave_idempotencia', claveIdempotencia)
      .maybeSingle();

    if (existente) {
      return jsonResp({ ok: true, idempotente: true, mensaje: 'Notificación ya procesada anteriormente.' }, 200);
    }

    const { data: logRow, error: errLog } = await supabaseAdmin
      .from('webhook_notificacion_pago')
      .insert({
        id_evento_externo: idEventoExterno,
        clave_idempotencia: claveIdempotencia,
        proveedor: 'mercado_pago',
        tipo_evento: tipoEvento,
        id_transaccion_externa: dataId,
        firma_valida: true,
        timestamp_header: tsNum,
        resultado_validacion: 'firma_valida',
        estado_procesamiento: 'recibido',
        payload_resumen: { action: body?.action ?? null, type: body?.type ?? null, data_id: dataId }
      })
      .select('id_webhook_log')
      .single();

    if (errLog) {
      // Condición de carrera concurrente atrapada por UNIQUE(clave_idempotencia)
      return jsonResp({ ok: true, idempotente: true, mensaje: 'Evento concurrente ya registrado.' }, 200);
    }

    // Solo consultamos pagos para eventos de pago o contracargo
    if (!tipoEvento.includes('payment') && !tipoEvento.includes('chargeback')) {
      await supabaseAdmin
        .from('webhook_notificacion_pago')
        .update({ estado_procesamiento: 'ignorado', fecha_procesamiento: new Date().toISOString() })
        .eq('id_webhook_log', logRow.id_webhook_log);
      return jsonResp({ ok: true, ignorado: true }, 200);
    }

    // 5. VERIFICACIÓN DIRECTA OBLIGATORIA CONTRA LA API OFICIAL DE MERCADO PAGO (HTTPS)
    const mpResp = await fetch(`https://api.mercadopago.com/v1/payments/${encodeURIComponent(dataId)}`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${mpAccessToken}` }
    });

    if (!mpResp.ok) {
      await supabaseAdmin
        .from('webhook_notificacion_pago')
        .update({
          resultado_validacion: 'error_api',
          estado_procesamiento: 'error',
          detalle_resultado: `API Mercado Pago devolvió HTTP ${mpResp.status}`,
          fecha_procesamiento: new Date().toISOString()
        })
        .eq('id_webhook_log', logRow.id_webhook_log);
      return jsonResp({ error: 'No se pudo verificar la transacción en la API oficial.' }, 502);
    }

    const pagoApi = await mpResp.json();
    const idPedido = String(pagoApi?.external_reference ?? '').trim();

    // Verificar existencia del pedido
    const { data: pedido } = await supabaseAdmin
      .from('pedido')
      .select('id_pedido, folio, total, estado')
      .eq('id_pedido', idPedido)
      .maybeSingle();

    if (!pedido) {
      await supabaseAdmin
        .from('webhook_notificacion_pago')
        .update({
          resultado_validacion: 'pedido_inexistente',
          estado_procesamiento: 'rechazado',
          detalle_resultado: `external_reference ${idPedido} no corresponde a ningún pedido.`,
          fecha_procesamiento: new Date().toISOString()
        })
        .eq('id_webhook_log', logRow.id_webhook_log);
      return jsonResp({ error: 'Pedido inexistente.' }, 422);
    }

    // Verificar moneda, entorno y cuenta comercial
    const liveEsperado = mpEnvironment === 'produccion';
    if (String(pagoApi.currency_id ?? '').toUpperCase() !== 'MXN') {
      await supabaseAdmin
        .from('webhook_notificacion_pago')
        .update({
          id_pedido: pedido.id_pedido,
          resultado_validacion: 'moneda_inconsistente',
          estado_procesamiento: 'rechazado',
          detalle_resultado: `Moneda recibida: ${pagoApi.currency_id}.`,
          fecha_procesamiento: new Date().toISOString()
        })
        .eq('id_webhook_log', logRow.id_webhook_log);
      return jsonResp({ error: 'Moneda inconsistente.' }, 422);
    }

    if (typeof pagoApi.live_mode === 'boolean' && pagoApi.live_mode !== liveEsperado) {
      await supabaseAdmin
        .from('webhook_notificacion_pago')
        .update({
          id_pedido: pedido.id_pedido,
          resultado_validacion: 'entorno_inconsistente',
          estado_procesamiento: 'rechazado',
          detalle_resultado: `live_mode=${pagoApi.live_mode} no coincide con entorno ${mpEnvironment}.`,
          fecha_procesamiento: new Date().toISOString()
        })
        .eq('id_webhook_log', logRow.id_webhook_log);
      return jsonResp({ error: 'Entorno de transacción inconsistente.' }, 422);
    }

    if (mpCollectorId && String(pagoApi.collector_id ?? '') !== mpCollectorId) {
      await supabaseAdmin
        .from('webhook_notificacion_pago')
        .update({
          id_pedido: pedido.id_pedido,
          resultado_validacion: 'cuenta_inconsistente',
          estado_procesamiento: 'rechazado',
          detalle_resultado: 'La transacción no pertenece al collector_id configurado.',
          fecha_procesamiento: new Date().toISOString()
        })
        .eq('id_webhook_log', logRow.id_webhook_log);
      return jsonResp({ error: 'Cuenta comercial inconsistente.' }, 422);
    }

    // Verificar importe exacto contra el total congelado del pedido
    const montoApi = Math.round(Number(pagoApi.transaction_amount ?? 0) * 100);
    const montoPedido = Math.round(Number(pedido.total ?? 0) * 100);
    if (montoApi !== montoPedido) {
      await supabaseAdmin
        .from('webhook_notificacion_pago')
        .update({
          id_pedido: pedido.id_pedido,
          resultado_validacion: 'monto_inconsistente',
          estado_procesamiento: 'rechazado',
          detalle_resultado: `Importe API (${(montoApi / 100).toFixed(2)}) distinto al pedido (${(montoPedido / 100).toFixed(2)}).`,
          fecha_procesamiento: new Date().toISOString()
        })
        .eq('id_webhook_log', logRow.id_webhook_log);
      return jsonResp({ error: 'Importe inconsistente con el pedido.' }, 422);
    }

    // 6. Mapear estado real y actualizar atómicamente vía RPC (solo metadatos PCI-safe)
    const { estado, requiere3ds, estado3ds } = mapearEstadoY3DS(pagoApi);
    const ultimosCuatro = typeof pagoApi?.card?.last_four_digits === 'string' && /^\d{4}$/.test(pagoApi.card.last_four_digits)
      ? pagoApi.card.last_four_digits
      : null;

    const { data: resRpc, error: errRpc } = await supabaseAdmin.rpc('fn_confirmar_pago_pasarela', {
      p_id_pedido: pedido.id_pedido,
      p_proveedor_pasarela: 'mercado_pago',
      p_id_transaccion_externa: String(pagoApi.id),
      p_estado_normalizado: estado,
      p_estado_pasarela_raw: String(pagoApi.status ?? ''),
      p_detalle_estado: String(pagoApi.status_detail ?? ''),
      p_monto_verificado: Number(pagoApi.transaction_amount),
      p_moneda_verificada: String(pagoApi.currency_id),
      p_metodo_pago: mapearMetodoPago(String(pagoApi.payment_type_id ?? '')),
      p_marca_tarjeta: pagoApi.payment_method_id ? String(pagoApi.payment_method_id).slice(0, 30) : null,
      p_ultimos_cuatro: ultimosCuatro,
      p_requiere_3ds: requiere3ds,
      p_estado_3ds: estado3ds,
      p_monto_reembolsado: Number(pagoApi.transaction_amount_refunded ?? 0),
      p_entorno: mpEnvironment
    });

    if (errRpc) throw new Error(errRpc.message);

    await supabaseAdmin
      .from('webhook_notificacion_pago')
      .update({
        id_pedido: pedido.id_pedido,
        id_pago: resRpc?.id_pago ?? null,
        resultado_validacion: 'procesado_ok',
        estado_procesamiento: 'procesado',
        detalle_resultado: `Transacción ${pagoApi.id} verificada en API oficial con estado ${estado}.`,
        fecha_procesamiento: new Date().toISOString()
      })
      .eq('id_webhook_log', logRow.id_webhook_log);

    return jsonResp({ ok: true, resultado: resRpc }, 200);
  } catch (error) {
    return jsonResp(
      { error: error instanceof Error ? error.message : 'Error interno procesando notificación.' },
      500
    );
  }
});
