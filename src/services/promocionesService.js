import { getSupabaseClient } from '../lib/supabaseClient.js';

/**
 * M4 — Servicio de promociones, descuentos temporales y cupones
 */
export async function listarPromocionesPublicas() {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase
    .from('promocion')
    .select('*, empresa:id_empresa ( id_empresa, nombre_comercial )')
    .eq('estado', 'activa')
    .order('fecha_fin', { ascending: true });
  if (error) throw error;
  return data || [];
}

export async function listarMisPromociones(idEmpresa) {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase
    .from('promocion')
    .select('*')
    .eq('id_empresa', idEmpresa)
    .order('created_at', { ascending: false });
  if (error) throw error;
  return data || [];
}

export async function crearPromocion(idEmpresa, datos, idsProductos = []) {
  const nombre = String(datos.nombre ?? '').trim();
  if (nombre.length < 3) throw new Error('El nombre de la promoción debe tener al menos 3 caracteres.');
  if (!datos.fecha_inicio || !datos.fecha_fin || new Date(datos.fecha_fin) <= new Date(datos.fecha_inicio)) {
    throw new Error('La fecha de fin debe ser posterior a la fecha de inicio.');
  }
  const supabase = getSupabaseClient();
  const { data: promo, error } = await supabase
    .from('promocion')
    .insert({
      id_empresa: idEmpresa,
      nombre: datos.nombre.trim(),
      tipo_descuento: datos.tipo_descuento,
      valor_descuento: Number(datos.valor_descuento),
      codigo_cupon: datos.codigo_cupon ? datos.codigo_cupon.trim().toUpperCase() : null,
      fecha_inicio: datos.fecha_inicio,
      fecha_fin: datos.fecha_fin,
      limite_usos: datos.limite_usos ? Number(datos.limite_usos) : null,
      monto_minimo: datos.monto_minimo ? Number(datos.monto_minimo) : 0,
      aplica_todo_catalogo: idsProductos.length === 0,
      estado: 'activa'
    })
    .select()
    .single();
  if (error) throw error;

  if (idsProductos.length > 0) {
    const relaciones = idsProductos.map((id_producto) => ({
      id_promocion: promo.id_promocion,
      id_producto
    }));
    const { error: errRel } = await supabase.from('promocion_producto').insert(relaciones);
    if (errRel) throw errRel;
  }
  return promo;
}

export async function cambiarEstadoPromocion(idPromocion, nuevoEstado) {
  const supabase = getSupabaseClient();
  const { error } = await supabase
    .from('promocion')
    .update({ estado: nuevoEstado })
    .eq('id_promocion', idPromocion);
  if (error) throw error;
}

export async function validarCuponProveedor(idEmpresaProveedora, codigoCupon, subtotal) {
  const supabase = getSupabaseClient();
  const codigo = codigoCupon.trim().toUpperCase();
  const { data: promo, error } = await supabase
    .from('promocion')
    .select('*')
    .eq('id_empresa', idEmpresaProveedora)
    .eq('codigo_cupon', codigo)
    .maybeSingle();
  if (error) throw error;
  if (!promo) throw new Error('Cupón no encontrado para este proveedor.');

  const ahora = new Date();
  if (promo.estado !== 'activa' || ahora < new Date(promo.fecha_inicio) || ahora > new Date(promo.fecha_fin)) {
    throw new Error('El cupón se encuentra vencido o inactivo.');
  }
  if (promo.limite_usos && promo.usos_actuales >= promo.limite_usos) {
    throw new Error('El cupón agotó su límite máximo de usos.');
  }
  if (subtotal < Number(promo.monto_minimo || 0)) {
    throw new Error(`El subtotal debe ser al menos $${Number(promo.monto_minimo).toFixed(2)} MXN para aplicar este cupón.`);
  }

  const descuento =
    promo.tipo_descuento === 'porcentaje'
      ? Math.round(subtotal * (Number(promo.valor_descuento) / 100) * 100) / 100
      : Number(promo.valor_descuento);

  if (subtotal - descuento <= 0) {
    throw new Error('El descuento no puede dejar un importe neto menor o igual a cero.');
  }

  return { promocion: promo, descuento };
}
