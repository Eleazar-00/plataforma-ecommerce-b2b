import { getSupabaseClient } from '../lib/supabaseClient.js';

/**
 * M6 y Sección 9 — Cotizaciones, Pedidos, Transiciones y Firma Criptográfica ECDSA P-256
 */
export async function crearSolicitudCotizacion(ctx, datos) {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase
    .from('solicitud_cotizacion')
    .insert({
      id_empresa_compradora: ctx.empresa.id_empresa,
      id_usuario_solicitante: ctx.perfil.id_usuario,
      id_categoria: datos.id_categoria || null,
      id_producto_referencia: datos.id_producto_referencia || null,
      producto_solicitado: datos.producto_solicitado.trim(),
      cantidad: Number(datos.cantidad),
      especificaciones: datos.especificaciones.trim(),
      destino: datos.destino.trim(),
      fecha_deseada: datos.fecha_deseada,
      estado: 'publicada'
    })
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function listarMisSolicitudes(idEmpresa) {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase
    .from('solicitud_cotizacion')
    .select('*, cotizaciones:cotizacion(id_cotizacion, estado)')
    .eq('id_empresa_compradora', idEmpresa)
    .order('created_at', { ascending: false });
  if (error) throw error;
  return data || [];
}

export async function listarSolicitudesAbiertasProveedor() {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase
    .from('solicitud_cotizacion')
    .select('*, compradora:id_empresa_compradora(nombre_comercial, ciudad, estado)')
    .in('estado', ['publicada', 'con_propuestas'])
    .order('created_at', { ascending: false });
  if (error) throw error;
  return data || [];
}

export async function enviarPropuestaCotizacion(ctx, datos) {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase
    .from('cotizacion')
    .insert({
      id_solicitud: datos.id_solicitud,
      id_empresa_proveedora: ctx.empresa.id_empresa,
      id_usuario_responde: ctx.perfil.id_usuario,
      id_producto: datos.id_producto || null,
      precio_ofertado: Number(datos.precio_ofertado),
      costo_envio: Number(datos.costo_envio || 0),
      plazo_entrega: datos.plazo_entrega.trim(),
      fecha_vigencia: datos.fecha_vigencia,
      condiciones_comerciales: datos.condiciones_comerciales || null,
      estado: 'enviada'
    })
    .select()
    .single();
  if (error) throw error;

  await supabase
    .from('solicitud_cotizacion')
    .update({ estado: 'con_propuestas' })
    .eq('id_solicitud', datos.id_solicitud)
    .eq('estado', 'publicada');

  return data;
}

export async function listarCotizacionesParaComparar(idEmpresaCompradora) {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase
    .from('cotizacion')
    .select(`
      *,
      proveedora:id_empresa_proveedora ( nombre_comercial, ciudad, estado, estado_verificacion ),
      solicitud:id_solicitud ( id_solicitud, producto_solicitado, cantidad, destino, id_empresa_compradora )
    `)
    .order('created_at', { ascending: false });
  if (error) throw error;
  return (data || []).filter((c) => c.solicitud?.id_empresa_compradora === idEmpresaCompradora);
}

export async function aceptarCotizacionYFirmar(idCotizacion, idDireccionEntrega) {
  const supabase = getSupabaseClient();
  const { data: idPedido, error } = await supabase.rpc('fn_aceptar_cotizacion', {
    p_id_cotizacion: idCotizacion,
    p_id_direccion_entrega: idDireccionEntrega
  });
  if (error) throw error;

  const { data: firmaRes, error: firmaErr } = await supabase.functions.invoke('sign-transaction', {
    body: { id_pedido: idPedido, tipo_operacion: 'aceptacion_cotizacion' }
  });

  return {
    id_pedido: idPedido,
    firma: firmaErr ? null : firmaRes?.firma,
    avisoFirma: firmaErr ? `Pedido generado desde cotización; firma pendiente de secretos de servidor (${firmaErr.message}).` : null
  };
}

export async function rechazarCotizacion(idCotizacion) {
  const supabase = getSupabaseClient();
  const { error } = await supabase
    .from('cotizacion')
    .update({ estado: 'rechazada' })
    .eq('id_cotizacion', idCotizacion);
  if (error) throw error;
}

export async function listarPedidos(idEmpresa, rol = 'comprador', estadoFiltro = '') {
  const supabase = getSupabaseClient();
  const columna = rol === 'proveedor' ? 'id_empresa_proveedora' : 'id_empresa_compradora';
  let q = supabase
    .from('pedido')
    .select(`
      id_pedido, folio, fecha_pedido, subtotal, descuento, envio, iva, total, estado, origen_pedido,
      id_empresa_compradora, id_empresa_proveedora,
      id_usuario_comprador, datos_fiscales_snapshot, direccion_entrega_snapshot, confirmado_recepcion_en,
      compradora:id_empresa_compradora ( nombre_comercial, razon_social, rfc, telefono, direccion, ciudad, estado ),
      comprador_usuario:id_usuario_comprador ( nombre, correo, telefono ),
      proveedora:id_empresa_proveedora ( nombre_comercial, razon_social, rfc, direccion, ciudad, estado ),
      detalles:detalle_pedido ( id_producto, nombre_producto_snapshot, variante, cantidad, precio_unitario, subtotal ),
      envios:envio ( id_envio, transportista, numero_guia, costo_envio, fecha_estimada, estado, fecha_envio, fecha_entrega, direccion_entrega, updated_at )
    `)
    .eq(columna, idEmpresa)
    .order('fecha_pedido', { ascending: false });

  if (estadoFiltro) q = q.eq('estado', estadoFiltro);
  const { data, error } = await q;
  if (error) throw error;
  return data || [];
}

export async function obtenerDetallePedido(idOFolio) {
  const supabase = getSupabaseClient();
  const esUuid = /^[0-9a-f-]{36}$/i.test(idOFolio);
  const { data, error } = await supabase
    .from('pedido')
    .select(`
      *,
      compradora:id_empresa_compradora ( nombre_comercial, razon_social, rfc ),
      proveedora:id_empresa_proveedora ( nombre_comercial, razon_social, rfc ),
      detalles:detalle_pedido ( * ),
      pagos:pago ( * ),
      envios:envio ( * ),
      historial:historial_estado_pedido ( * ),
      firmas:firma_transaccion ( * )
    `)
    .eq(esUuid ? 'id_pedido' : 'folio', idOFolio)
    .single();
  if (error) throw error;
  return data;
}

export async function cancelarPedido(idPedido, motivo) {
  const supabase = getSupabaseClient();
  const { error } = await supabase.rpc('fn_cancelar_pedido', {
    p_id_pedido: idPedido,
    p_motivo: motivo
  });
  if (error) throw error;
}

export async function verificarFirmaTransaccion(idFirma) {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase.functions.invoke('verify-transaction', {
    body: { id_firma: idFirma }
  });
  if (error) throw error;
  return data;
}
