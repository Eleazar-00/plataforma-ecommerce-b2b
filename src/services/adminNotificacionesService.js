import { getSupabaseClient } from '../lib/supabaseClient.js';

/**
 * M10 (Administración y Auditoría) y M11 (Notificaciones y Mensajería B2B)
 */

// --- M10: ADMINISTRACIÓN ---
export async function registrarBitacoraAdmin(idAdmin, accion, entidad, idRegistro, motivo, detalles = null) {
  const motivoLimpio = String(motivo ?? '').trim();
  if (motivoLimpio.length < 5) {
    throw new Error('El motivo para la bitácora administrativa es obligatorio (mínimo 5 caracteres).');
  }
  const supabase = getSupabaseClient();
  const { error } = await supabase.from('bitacora_admin').insert({
    id_usuario_admin: idAdmin,
    accion,
    entidad_afectada: entidad,
    id_registro_afectado: String(idRegistro),
    motivo: motivoLimpio,
    detalles
  });
  if (error) throw error;
}

export async function obtenerEstadisticasPlataforma() {
  const supabase = getSupabaseClient();
  const [empresas, pendientes, productos, solicitudes, pedidos] = await Promise.all([
    supabase.from('empresa').select('id_empresa', { count: 'exact', head: true }),
    supabase.from('empresa').select('id_empresa', { count: 'exact', head: true }).eq('estado_verificacion', 'pendiente'),
    supabase.from('producto').select('id_producto', { count: 'exact', head: true }).eq('estado_publicacion', 'activo'),
    supabase.from('solicitud_cotizacion').select('id_solicitud', { count: 'exact', head: true }),
    supabase.from('pedido').select('id_pedido, total, estado')
  ]);

  const listaPedidos = pedidos.data || [];
  const volumenTotal = listaPedidos.reduce((acc, p) => acc + Number(p.total || 0), 0);

  return {
    totalEmpresas: empresas.count || 0,
    proveedoresPendientes: pendientes.count || 0,
    productosActivos: productos.count || 0,
    totalSolicitudes: solicitudes.count || 0,
    totalPedidos: listaPedidos.length,
    volumenTotal
  };
}

export async function listarUsuariosYEmpresas() {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase
    .from('usuario')
    .select('id_usuario, nombre, correo, estado, empresa:id_empresa(razon_social, nombre_comercial, rfc, estado_verificacion), usuario_rol(rol:id_rol(nombre_rol))')
    .order('fecha_registro', { ascending: false });
  if (error) throw error;
  return data || [];
}

export async function suspenderUsuarioAdmin(ctx, idUsuario, motivo) {
  const supabase = getSupabaseClient();
  const { error } = await supabase.from('usuario').update({ estado: 'suspendido' }).eq('id_usuario', idUsuario);
  if (error) throw error;
  await registrarBitacoraAdmin(ctx.perfil.id_usuario, 'suspender_usuario', 'usuario', idUsuario, motivo);
}

/**
 * Lista todos los proveedores (o filtrados por estado) junto con sus documentos
 * de verificación y representante, evitando fallos de relación o desapariciones.
 */
export async function listarProveedoresVerificacion(estadoFiltro = 'todos') {
  const supabase = getSupabaseClient();
  let consulta = supabase
    .from('empresa')
    .select('*')
    .or('es_proveedor.eq.true,estado_verificacion.in.(pendiente,verificado,rechazado)')
    .order('created_at', { ascending: false });

  if (estadoFiltro && estadoFiltro !== 'todos') {
    consulta = consulta.eq('estado_verificacion', estadoFiltro);
  }

  const { data: empresas, error } = await consulta;
  if (error) throw error;
  if (!empresas?.length) return [];

  const ids = empresas.map((e) => e.id_empresa);
  const [{ data: docs }, { data: usuarios }] = await Promise.all([
    supabase
      .from('documento_comercial')
      .select('id_documento, id_empresa, nombre_archivo, bucket_storage, ruta_storage, estado_revision, tipo_documento')
      .in('id_empresa', ids)
      .eq('tipo_documento', 'verificacion_proveedor'),
    supabase
      .from('usuario')
      .select('id_empresa, nombre, correo')
      .in('id_empresa', ids)
  ]);

  return empresas.map((emp) => ({
    ...emp,
    documentos: (docs || []).filter((d) => d.id_empresa === emp.id_empresa),
    representante: (usuarios || []).find((u) => u.id_empresa === emp.id_empresa) || null
  }));
}

export async function listarProveedoresPendientes() {
  return listarProveedoresVerificacion('pendiente');
}

/**
 * Resuelve la verificación de un proveedor de forma atómica usando la RPC
 * `fn_admin_resolver_verificacion_proveedor` (actualiza empresa, documentos,
 * bitácora y notificación) y verifica que el cambio realmente se persistió.
 */
export async function resolverVerificacionProveedor(ctx, idEmpresa, nuevoEstado, motivo) {
  const supabase = getSupabaseClient();
  const motivoLimpio = (motivo || '').trim() || 'Verificación administrativa completada.';

  const { data: rpcData, error: rpcErr } = await supabase.rpc('fn_admin_resolver_verificacion_proveedor', {
    p_id_empresa: idEmpresa,
    p_nuevo_estado: nuevoEstado,
    p_motivo: motivoLimpio
  });

  if (!rpcErr && rpcData?.ok) {
    return rpcData;
  }

  // Fallback seguro si la migración 010 aún no fue aplicada en la instancia remota
  if (rpcErr && !String(rpcErr.message || '').includes('fn_admin_resolver_verificacion_proveedor')) {
    throw rpcErr;
  }

  const { data: actualizada, error } = await supabase
    .from('empresa')
    .update({
      estado_verificacion: nuevoEstado,
      motivo_rechazo: nuevoEstado === 'rechazado' ? motivoLimpio : null,
      verificada_en: nuevoEstado === 'verificado' ? new Date().toISOString() : null,
      es_proveedor: true
    })
    .eq('id_empresa', idEmpresa)
    .select('id_empresa, nombre_comercial, estado_verificacion')
    .maybeSingle();

  if (error) throw error;
  if (!actualizada) {
    throw new Error('No se pudo persistir el cambio de verificación. Verifica que tu sesión tenga rol de administrador activo.');
  }

  await registrarBitacoraAdmin(
    ctx.perfil.id_usuario,
    nuevoEstado === 'verificado' ? 'aprobar_proveedor' : 'rechazar_proveedor',
    'empresa',
    idEmpresa,
    motivoLimpio
  );

  return { ok: true, ...actualizada };
}

export async function listarCategoriasAdmin() {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase.from('categoria').select('*').order('nombre');
  if (error) throw error;
  return data || [];
}

export async function guardarCategoriaAdmin(ctx, datos) {
  const nombre = String(datos.nombre ?? '').trim();
  if (nombre.length < 2) {
    throw new Error('El nombre de la categoría es obligatorio (mínimo 2 caracteres).');
  }
  const supabase = getSupabaseClient();
  const slug = nombre
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  const { data, error } = await supabase
    .from('categoria')
    .insert({
      nombre,
      slug,
      id_categoria_padre: datos.id_categoria_padre || null,
      descripcion: datos.descripcion ? String(datos.descripcion).trim() : null,
      estado: 'activa'
    })
    .select()
    .single();
  if (error) throw error;
  await registrarBitacoraAdmin(ctx.perfil.id_usuario, 'crear_categoria', 'categoria', data.id_categoria, 'Alta de categoría en catálogo');
  return data;
}

export async function listarProductosModeracion() {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase
    .from('producto')
    .select('id_producto, nombre, estado_publicacion, empresa:id_empresa(nombre_comercial), categoria:id_categoria(nombre)')
    .order('created_at', { ascending: false });
  if (error) throw error;
  return data || [];
}

export async function moderarProductoAdmin(ctx, idProducto, nuevoEstado, motivo) {
  const supabase = getSupabaseClient();
  const { error } = await supabase
    .from('producto')
    .update({ estado_publicacion: nuevoEstado, motivo_moderacion: motivo })
    .eq('id_producto', idProducto);
  if (error) throw error;
  await registrarBitacoraAdmin(ctx.perfil.id_usuario, `moderar_producto_${nuevoEstado}`, 'producto', idProducto, motivo);
}

export async function listarBitacoraAdmin() {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase
    .from('bitacora_admin')
    .select('*, admin:id_usuario_admin(nombre, correo)')
    .order('fecha_hora', { ascending: false })
    .limit(100);
  if (error) throw error;
  return data || [];
}

// --- M11: NOTIFICACIONES Y MENSAJERÍA B2B ---
export async function listarNotificaciones(idUsuario) {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase
    .from('notificacion')
    .select('*')
    .eq('id_usuario', idUsuario)
    .order('fecha', { ascending: false });
  if (error) throw error;
  return data || [];
}

export async function marcarTodasNotificacionesLeidas(idUsuario) {
  const supabase = getSupabaseClient();
  const { error } = await supabase
    .from('notificacion')
    .update({ estado_lectura: true })
    .eq('id_usuario', idUsuario)
    .eq('estado_lectura', false);
  if (error) throw error;
}

export async function listarMensajesUsuario(idUsuario) {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase
    .from('mensaje')
    .select('*, remitente:id_usuario_remitente(nombre), destinatario:id_usuario_destinatario(nombre)')
    .or(`id_usuario_remitente.eq.${idUsuario},id_usuario_destinatario.eq.${idUsuario}`)
    .order('fecha', { ascending: true });
  if (error) throw error;
  return data || [];
}

export async function enviarMensajeB2B(ctx, { id_usuario_destinatario, id_pedido = null, id_solicitud = null, id_producto = null, contenido }) {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase
    .from('mensaje')
    .insert({
      id_usuario_remitente: ctx.perfil.id_usuario,
      id_usuario_destinatario,
      id_pedido,
      id_solicitud,
      id_producto,
      contenido: contenido.trim()
    })
    .select()
    .single();
  if (error) throw error;
  return data;
}
