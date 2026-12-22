import { getSupabaseClient } from '../lib/supabaseClient.js';
import {
  crearAlmacenOtpMemoria,
  construirSimulacionCfdiDistribuidoSAT
} from '../lib/seguridadPagos.js';

const almacenOtpLocal = crearAlmacenOtpMemoria();

/**
 * M7 (Pagos manuales + Pasarela Mercado Pago segura), M8 (Logística) y M9 (Fiscal SAT)
 */

// --- M7: PAGOS MANUALES (transferencia SPEI / depósito con comprobante en Storage privado) ---
export async function registrarPagoComprobante(ctx, { id_pedido, metodo_pago, monto, referencia, archivo, metodo_pago_sat = 'PUE' }) {
  const supabase = getSupabaseClient();
  let rutaComprobante = null;

  if (archivo) {
    rutaComprobante = `${id_pedido}/${Date.now()}_${archivo.name.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
    const { error: upErr } = await supabase.storage
      .from('comprobantes-pago')
      .upload(rutaComprobante, archivo, { upsert: false });
    if (upErr) throw upErr;
  }

  const payloadCompleto = {
    id_pedido,
    id_empresa_compradora: ctx.empresa?.id_empresa || null,
    id_usuario_registra: ctx.perfil.id_usuario,
    metodo_pago,
    proveedor_pasarela: metodo_pago === 'deposito' ? 'manual_deposito' : 'manual_spei',
    monto: Number(monto),
    moneda: 'MXN',
    referencia: referencia.trim(),
    comprobante: rutaComprobante,
    metodo_pago_sat: metodo_pago_sat === 'PPD' ? 'PPD' : 'PUE',
    estado: 'pendiente'
  };

  let { data: pago, error } = await supabase.from('pago').insert(payloadCompleto).select().single();
  if (error && /column|schema cache|42703|PGRST204|chk_pago_metodo/i.test(String(error.message || error.code || ''))) {
    const resFallback = await supabase
      .from('pago')
      .insert({
        id_pedido,
        id_usuario_registra: ctx.perfil.id_usuario,
        metodo_pago: metodo_pago === 'deposito' ? 'deposito' : 'transferencia',
        monto: Number(monto),
        referencia: referencia.trim(),
        comprobante: rutaComprobante,
        estado: 'pendiente'
      })
      .select()
      .single();
    pago = resFallback.data;
    error = resFallback.error;
  }
  if (error) throw error;

  if (rutaComprobante && archivo) {
    await supabase.from('documento_comercial').insert({
      id_empresa: ctx.empresa.id_empresa,
      id_usuario_subio: ctx.perfil.id_usuario,
      id_pedido,
      id_pago: pago.id_pago,
      tipo_documento: 'comprobante_pago',
      bucket_storage: 'comprobantes-pago',
      ruta_storage: rutaComprobante,
      nombre_archivo: archivo.name,
      mime_type: archivo.type || 'application/pdf',
      tamano_bytes: archivo.size
    });
  }
  return pago;
}

// --- M7: AUTORIZACIÓN COMERCIAL OTP + PASARELA SEGURA + SIMULACIÓN DISTRIBUIDA SAT ---
export async function solicitarCodigoAutorizacionCompra(ctx, { id_pedido, monto, canal = 'correo' }) {
  const supabase = getSupabaseClient();
  try {
    const { data, error } = await supabase.functions.invoke('authorize-purchase-otp', {
      body: { accion: 'solicitar', id_pedido, canal }
    });
    if (!error && data?.ok) {
      return { ...data, origen: 'edge_function' };
    }
    if (data?.error && !String(data.error).includes('FunctionsFetchError')) {
      throw new Error(data.error);
    }
  } catch (err) {
    const msg = String(err?.message || '');
    if (msg.includes('Espera ') || msg.includes('pendiente de pago') || msg.includes('No autorizado')) {
      throw err;
    }
  }

  // Respaldo académico distribuido cuando la Edge Function no está desplegada en local/cloud
  const destino = canal === 'telefono' ? (ctx?.perfil?.telefono || ctx?.perfil?.correo) : (ctx?.perfil?.correo || 'usuario@trimexi.mx');
  const resLocal = await almacenOtpLocal.solicitar({ id_pedido, monto, destino });
  return {
    ...resLocal,
    destino_enmascarado: destino,
    origen: 'simulacion_academica_sha256'
  };
}

export async function verificarCodigoAutorizacionCompra({ id_pedido, monto, codigo }) {
  const supabase = getSupabaseClient();
  try {
    const { data, error } = await supabase.functions.invoke('authorize-purchase-otp', {
      body: { accion: 'verificar', id_pedido, codigo }
    });
    if (!error && data?.autorizado) {
      return { ...data, origen: 'edge_function' };
    }
    if (data?.error && !String(data.error).includes('FunctionsFetchError')) {
      throw new Error(data.error);
    }
  } catch (err) {
    const msg = String(err?.message || '');
    if (msg.includes('incorrecto') || msg.includes('expiró') || msg.includes('intentos') || msg.includes('dígitos')) {
      throw err;
    }
  }

  const resLocal = await almacenOtpLocal.verificar({ id_pedido, monto, codigo });
  return { ...resLocal, origen: 'simulacion_academica_sha256' };
}

export async function iniciarPagoPasarela({ id_pedido, metodo_pago_sat = 'PUE' }) {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase.functions.invoke('create-payment-preference', {
    body: {
      id_pedido,
      metodo_pago_sat: metodo_pago_sat === 'PPD' ? 'PPD' : 'PUE'
    }
  });
  if (error) {
    throw new Error(error.message || 'No se pudo iniciar la sesión segura con la pasarela de pagos.');
  }
  if (data?.error) {
    throw new Error(data.error);
  }
  return data;
}

/**
 * Registra pago tokenizado PCI-safe tras autorización OTP y reto 3D Secure 2 en modo académico,
 * actualiza el pedido a 'pagado' y genera la simulación distribuida CFDI 4.0 SAT.
 */
export async function registrarPagoPasarelaSimulado(
  ctx,
  { pedido, tokenTarjeta, metodo_pago_sat = 'PUE', id_autorizacion }
) {
  const supabase = getSupabaseClient();
  const refSegura = `MP-SIM-${tokenTarjeta.ultimos_cuatro}-${String(Date.now()).slice(-6)}`;

  const payloadPasarela = {
    id_pedido: pedido.id_pedido,
    id_empresa_compradora: ctx.empresa?.id_empresa || null,
    id_usuario_registra: ctx.perfil.id_usuario,
    metodo_pago: tokenTarjeta.metodo_pago,
    proveedor_pasarela: 'mercado_pago_simulado',
    id_transaccion_externa: `SIM-TX-${Date.now()}`,
    monto: Number(pedido.total),
    moneda: 'MXN',
    referencia: refSegura,
    estado: 'confirmado',
    estado_pasarela_raw: 'approved',
    detalle_estado_pasarela: `accredited_3ds2_otp_${String(id_autorizacion || 'ok').slice(0, 20)}`,
    marca_tarjeta: tokenTarjeta.marca_tarjeta,
    ultimos_cuatro: tokenTarjeta.ultimos_cuatro,
    token_pago_id: tokenTarjeta.token_pago_id,
    requiere_3ds: true,
    estado_3ds: 'autenticado',
    entorno_pasarela: 'sandbox',
    verificado_en_api: true,
    metodo_pago_sat: metodo_pago_sat === 'PPD' ? 'PPD' : 'PUE',
    fecha_confirmacion: new Date().toISOString(),
    fecha_conciliacion: new Date().toISOString()
  };

  let { data: pago, error: errPago } = await supabase.from('pago').insert(payloadPasarela).select().single();
  if (errPago && /column|schema cache|42703|PGRST204|chk_pago_metodo/i.test(String(errPago.message || errPago.code || ''))) {
    const resFallback = await supabase
      .from('pago')
      .insert({
        id_pedido: pedido.id_pedido,
        id_usuario_registra: ctx.perfil.id_usuario,
        metodo_pago: 'transferencia',
        monto: Number(pedido.total),
        referencia: refSegura,
        estado: 'confirmado',
        fecha_conciliacion: new Date().toISOString()
      })
      .select()
      .single();
    pago = resFallback.data;
    errPago = resFallback.error;
  }
  if (errPago) throw errPago;

  const { error: errPed } = await supabase
    .from('pedido')
    .update({ estado: 'pagado' })
    .eq('id_pedido', pedido.id_pedido)
    .eq('estado', 'pendiente_pago');
  if (errPed) throw errPed;

  const cfdiSimulado = await construirSimulacionCfdiDistribuidoSAT({
    folio: pedido.folio,
    rfcEmisor: pedido.proveedora?.rfc || 'TCI190512B02',
    razonEmisor: pedido.proveedora?.razon_social || pedido.proveedora?.nombre_comercial || 'Proveedor B2B',
    rfcReceptor: ctx.empresa?.rfc || 'XAXX010101000',
    razonReceptor: ctx.empresa?.razon_social || ctx.empresa?.nombre_comercial || 'Comprador B2B',
    subtotal: pedido.subtotal,
    iva: pedido.iva,
    total: pedido.total,
    metodoPagoSat: metodo_pago_sat === 'PPD' ? 'PPD' : 'PUE',
    formaPagoSat: tokenTarjeta.metodo_pago === 'tarjeta_debito' ? '28' : '04',
    usoCfdi: pedido.datos_fiscales_snapshot?.uso_cfdi?.slice(0, 3) || 'G03'
  });

  return { pago, cfdiSimulado };
}

export async function consultarEstadoPagoServidor(idPedido) {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase.functions.invoke('verify-payment-status', {
    body: { id_pedido: idPedido }
  });
  if (error) {
    throw new Error(error.message || 'No se pudo consultar el estado real del pago en el servidor.');
  }
  if (data?.error) throw new Error(data.error);
  return data;
}

export async function listarPagosVisibles() {
  const supabase = getSupabaseClient();
  let { data, error } = await supabase
    .from('pago')
    .select(`
      *,
      pedido:id_pedido ( folio, total, estado, fecha_pedido, id_empresa_compradora, id_empresa_proveedora,
        id_usuario_comprador, datos_fiscales_snapshot, direccion_entrega_snapshot,
        compradora:id_empresa_compradora(nombre_comercial, razon_social),
        comprador_usuario:id_usuario_comprador(nombre, correo, telefono),
        proveedora:id_empresa_proveedora(nombre_comercial)
      )
    `)
    .order('fecha_pago', { ascending: false });
  if (error) {
    const resBasico = await supabase
      .from('pago')
      .select(`
        *,
        pedido:id_pedido ( folio, total, estado, id_empresa_compradora, id_empresa_proveedora,
          compradora:id_empresa_compradora(nombre_comercial),
          proveedora:id_empresa_proveedora(nombre_comercial)
        )
      `)
      .order('fecha_pago', { ascending: false });
    if (resBasico.error) throw resBasico.error;
    data = resBasico.data;
  }
  return data || [];
}

export async function listarWebhooksPagoAdmin() {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase
    .from('webhook_notificacion_pago')
    .select('*')
    .order('fecha_recepcion', { ascending: false })
    .limit(50);
  if (error) throw error;
  return data || [];
}

export async function conciliarPagoProveedor(idPago, nuevoEstado, motivo = null) {
  const supabase = getSupabaseClient();
  const { error } = await supabase.rpc('fn_conciliar_pago', {
    p_id_pago: idPago,
    p_nuevo_estado: nuevoEstado,
    p_motivo: motivo
  });
  if (error) throw error;
}

/**
 * Permite al proveedor conciliar directamente un pedido recibido en estado pendiente_pago
 * cuando el pago fue acordado o verificado sin comprobante previo en la tabla pago.
 */
export async function confirmarPedidoPagadoDirecto(ctx, idPedido) {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase
    .from('pedido')
    .update({ estado: 'pagado' })
    .eq('id_pedido', idPedido)
    .eq('id_empresa_proveedora', ctx.empresa.id_empresa)
    .eq('estado', 'pendiente_pago')
    .select('id_pedido, folio, estado')
    .single();
  if (error) throw error;
  return data;
}

export async function obtenerUrlFirmadaPrivada(bucket, ruta) {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase.storage.from(bucket).createSignedUrl(ruta, 300);
  if (error) throw error;
  return data.signedUrl;
}

// --- M8: LOGÍSTICA Y ENVÍOS (sin GPS en tiempo real) ---
export async function listarDireccionesEntrega(idEmpresa) {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase
    .from('direccion_entrega')
    .select('*')
    .eq('id_empresa', idEmpresa)
    .eq('activa', true)
    .order('es_predeterminada', { ascending: false });
  if (error) throw error;
  return data || [];
}

export async function crearDireccionEntrega(idEmpresa, datos) {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase
    .from('direccion_entrega')
    .insert({
      id_empresa: idEmpresa,
      alias: datos.alias.trim(),
      destinatario: datos.destinatario.trim(),
      telefono_contacto: datos.telefono_contacto.trim(),
      calle_numero: datos.calle_numero.trim(),
      colonia: datos.colonia.trim(),
      ciudad: datos.ciudad.trim(),
      estado: datos.estado.trim(),
      codigo_postal: datos.codigo_postal.trim(),
      es_predeterminada: Boolean(datos.es_predeterminada),
      activa: true
    })
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function guardarEnvioProveedor({ id_pedido, direccion_entrega, transportista, numero_guia, costo_envio, fecha_estimada, estado }) {
  const supabase = getSupabaseClient();
  const { data: existente } = await supabase
    .from('envio')
    .select('id_envio, fecha_envio, fecha_entrega')
    .eq('id_pedido', id_pedido)
    .maybeSingle();

  const ahoraIso = new Date().toISOString();
  const payload = {
    id_pedido,
    direccion_entrega,
    transportista: transportista?.trim() || null,
    numero_guia: numero_guia?.trim() || null,
    costo_envio: Number(costo_envio || 0),
    fecha_estimada: fecha_estimada || null,
    estado,
    fecha_envio: estado === 'enviado' ? (existente?.fecha_envio || ahoraIso) : (existente?.fecha_envio || null),
    fecha_entrega: estado === 'entregado' ? (existente?.fecha_entrega || ahoraIso) : null
  };

  if (existente) {
    const { error } = await supabase.from('envio').update(payload).eq('id_envio', existente.id_envio);
    if (error) throw error;
  } else {
    const { error } = await supabase.from('envio').insert(payload);
    if (error) throw error;
  }

  const estadoPedido = estado === 'en_preparacion' ? 'en_preparacion' : estado === 'enviado' ? 'enviado' : 'entregado';
  const { error: errPed } = await supabase.from('pedido').update({ estado: estadoPedido }).eq('id_pedido', id_pedido);
  if (errPed) throw errPed;
}

export async function confirmarRecepcionPedido(idPedido) {
  const supabase = getSupabaseClient();
  const { error } = await supabase.rpc('fn_confirmar_recepcion_pedido', { p_id_pedido: idPedido });
  if (error) throw error;
}

export async function registrarIncidenciaDevolucion(ctx, { id_pedido, id_empresa_proveedora, tipo_incidencia, motivo }) {
  const supabase = getSupabaseClient();
  const { error } = await supabase.from('incidencia_devolucion').insert({
    id_pedido,
    id_empresa_compradora: ctx.empresa.id_empresa,
    id_empresa_proveedora,
    id_usuario_reporta: ctx.perfil.id_usuario,
    tipo_incidencia,
    motivo: motivo.trim(),
    estado: 'abierta'
  });
  if (error) throw error;

  await supabase.from('pedido').update({ estado: 'en_devolucion' }).eq('id_pedido', id_pedido);
}

// --- M9: IMPUESTOS Y FACTURACIÓN (IVA 16% México + Preparación CFDI 4.0 / Complemento 2.0) ---
export async function obtenerDatosFiscales(idEmpresa) {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase
    .from('datos_fiscales')
    .select('*')
    .eq('id_empresa', idEmpresa)
    .maybeSingle();
  if (error) throw error;
  return data;
}

export async function guardarDatosFiscales(idEmpresa, datos) {
  const supabase = getSupabaseClient();
  const { error } = await supabase
    .from('datos_fiscales')
    .upsert(
      {
        id_empresa: idEmpresa,
        rfc: datos.rfc.trim().toUpperCase(),
        razon_social: datos.razon_social.trim(),
        regimen_fiscal: datos.regimen_fiscal.trim(),
        codigo_postal: datos.codigo_postal.trim(),
        uso_cfdi: datos.uso_cfdi.trim(),
        correo_facturacion: datos.correo_facturacion?.trim() || null
      },
      { onConflict: 'id_empresa' }
    );
  if (error) throw error;
}

export async function listarComprobantesCfdi() {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase
    .from('comprobante_fiscal_cfdi')
    .select('*, pedido:id_pedido(folio, total)')
    .order('created_at', { ascending: false });
  if (error) throw error;
  return data || [];
}

export async function prepararComprobanteCfdi(payload) {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase.functions.invoke('cfdi-prepare', { body: payload });
  if (error) throw new Error(error.message || 'No se pudo preparar el comprobante fiscal.');
  if (data?.error) throw new Error(data.error);
  return data;
}

export async function subirFacturaPedido(ctx, idPedido, archivoPdf, archivoXml) {
  const supabase = getSupabaseClient();
  const archivos = [
    { file: archivoPdf, tipo: 'factura_pdf', mime: 'application/pdf' },
    { file: archivoXml, tipo: 'factura_xml', mime: 'application/xml' }
  ];

  for (const item of archivos) {
    if (!item.file) continue;
    const ruta = `${idPedido}/${Date.now()}_${item.file.name.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
    const { error: upErr } = await supabase.storage
      .from('facturas-fiscales')
      .upload(ruta, item.file, { upsert: false });
    if (upErr) throw upErr;

    const { error: insErr } = await supabase.from('documento_comercial').insert({
      id_empresa: ctx.empresa.id_empresa,
      id_usuario_subio: ctx.perfil.id_usuario,
      id_pedido: idPedido,
      tipo_documento: item.tipo,
      bucket_storage: 'facturas-fiscales',
      ruta_storage: ruta,
      nombre_archivo: item.file.name,
      mime_type: item.file.type || item.mime,
      tamano_bytes: item.file.size,
      estado_revision: 'aprobado'
    });
    if (insErr) throw insErr;
  }
}
