import { getSupabaseClient } from '../lib/supabaseClient.js';

/**
 * M5 — Carrito mayorista persistente en Supabase (agrupado por proveedor, sin localStorage)
 */
export async function obtenerOCrearCarritoActivo(ctx) {
  const supabase = getSupabaseClient();
  const { data: existente, error } = await supabase
    .from('carrito')
    .select('id_carrito')
    .eq('id_empresa_compradora', ctx.empresa.id_empresa)
    .eq('estado', 'activo')
    .order('updated_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  if (existente) return existente.id_carrito;

  const { data: nuevo, error: errIns } = await supabase
    .from('carrito')
    .insert({
      id_empresa_compradora: ctx.empresa.id_empresa,
      id_usuario: ctx.perfil.id_usuario,
      estado: 'activo'
    })
    .select('id_carrito')
    .single();
  if (errIns) throw errIns;
  return nuevo.id_carrito;
}

export async function agregarAlCarrito(ctx, idProducto, variante = '', cantidad = 1) {
  const supabase = getSupabaseClient();
  const { data: prod, error: errP } = await supabase
    .from('producto')
    .select('id_producto, nombre, cantidad_minima, estado_publicacion, inventario(existencias_disponibles)')
    .eq('id_producto', idProducto)
    .single();
  if (errP || !prod) throw new Error('Producto no encontrado.');
  if (prod.estado_publicacion !== 'activo') throw new Error('El producto no está activo.');

  const inv = Array.isArray(prod.inventario) ? prod.inventario[0] : prod.inventario;
  const stock = inv?.existencias_disponibles ?? 0;

  if (Number(cantidad) < prod.cantidad_minima) {
    throw new Error(`La cantidad mínima de compra para "${prod.nombre}" es ${prod.cantidad_minima} unidades.`);
  }
  if (Number(cantidad) > stock) {
    throw new Error(`Inventario insuficiente para "${prod.nombre}". Disponible: ${stock} unidades.`);
  }

  const idCarrito = await obtenerOCrearCarritoActivo(ctx);
  const { error: errUpsert } = await supabase
    .from('carrito_item')
    .upsert(
      {
        id_carrito: idCarrito,
        id_producto: idProducto,
        variante: variante || '',
        cantidad: Number(cantidad),
        actualizado_en: new Date().toISOString()
      },
      { onConflict: 'id_carrito,id_producto,variante' }
    );
  if (errUpsert) throw errUpsert;
}

export async function actualizarCantidadItem(idCarritoItem, nuevaCantidad) {
  const supabase = getSupabaseClient();
  const { error } = await supabase
    .from('carrito_item')
    .update({ cantidad: Number(nuevaCantidad), actualizado_en: new Date().toISOString() })
    .eq('id_carrito_item', idCarritoItem);
  if (error) throw error;
}

export async function eliminarItemCarrito(idCarritoItem) {
  const supabase = getSupabaseClient();
  const { error } = await supabase
    .from('carrito_item')
    .delete()
    .eq('id_carrito_item', idCarritoItem);
  if (error) throw error;
}

function resolverPrecioVolumenLocal(tramos, cantidad) {
  const ordenados = [...(tramos || [])].sort((a, b) => b.cantidad_minima - a.cantidad_minima);
  const match = ordenados.find(
    (t) => cantidad >= t.cantidad_minima && (t.cantidad_maxima === null || cantidad <= t.cantidad_maxima)
  );
  return match ? Number(match.precio_unitario) : 0;
}

export async function obtenerCarritoAgrupadoPorProveedor(ctx) {
  const supabase = getSupabaseClient();
  const { data: carrito } = await supabase
    .from('carrito')
    .select('id_carrito')
    .eq('id_empresa_compradora', ctx.empresa.id_empresa)
    .eq('estado', 'activo')
    .limit(1)
    .maybeSingle();

  if (!carrito) return [];

  const { data: items, error } = await supabase
    .from('carrito_item')
    .select(`
      id_carrito_item, variante, cantidad,
      producto:id_producto (
        id_producto, nombre, imagenes, cantidad_minima, unidad_medida, tasa_iva,
        empresa:id_empresa ( id_empresa, nombre_comercial, ciudad, estado, estado_verificacion ),
        inventario ( existencias_disponibles ),
        precio_volumen ( cantidad_minima, cantidad_maxima, precio_unitario )
      )
    `)
    .eq('id_carrito', carrito.id_carrito);
  if (error) throw error;

  const grupos = new Map();
  for (const item of items || []) {
    const prod = item.producto;
    if (!prod || !prod.empresa) continue;
    const empId = prod.empresa.id_empresa;
    if (!grupos.has(empId)) {
      grupos.set(empId, { proveedor: prod.empresa, items: [], subtotal: 0, iva: 0, total: 0 });
    }
    const precioUnit = resolverPrecioVolumenLocal(prod.precio_volumen, item.cantidad);
    const lineaSubtotal = Math.round(precioUnit * item.cantidad * 100) / 100;
    const inv = Array.isArray(prod.inventario) ? prod.inventario[0] : prod.inventario;

    const grupo = grupos.get(empId);
    grupo.items.push({
      id_carrito_item: item.id_carrito_item,
      id_producto: prod.id_producto,
      nombre: prod.nombre,
      imagenes: prod.imagenes || [],
      variante: item.variante,
      cantidad: item.cantidad,
      cantidad_minima: prod.cantidad_minima,
      unidad_medida: prod.unidad_medida || 'unidad',
      stock_disponible: inv?.existencias_disponibles ?? 0,
      precio_unitario: precioUnit,
      subtotal: lineaSubtotal
    });
    grupo.subtotal = Math.round((grupo.subtotal + lineaSubtotal) * 100) / 100;
  }

  return Array.from(grupos.values()).map((g) => {
    const iva = Math.round(g.subtotal * 0.16 * 100) / 100;
    return { ...g, iva, total: Math.round((g.subtotal + iva) * 100) / 100 };
  });
}

/**
 * Confirma el bloque de un proveedor vía RPC transaccional en PostgreSQL y firma la operación.
 * Si se pasa `idsItemsSeleccionados`, solo confirma esos artículos y conserva los no seleccionados en el carrito.
 */
export async function confirmarBloqueProveedor(
  idEmpresaProveedora,
  idDireccionEntrega,
  codigoCupon = null,
  costoEnvio = 0,
  idsItemsSeleccionados = null,
  ctxComprador = null
) {
  const supabase = getSupabaseClient();
  let itemsRespaldados = [];

  if (Array.isArray(idsItemsSeleccionados) && idsItemsSeleccionados.length > 0 && ctxComprador?.empresa?.id_empresa) {
    const { data: carrito } = await supabase
      .from('carrito')
      .select('id_carrito')
      .eq('id_empresa_compradora', ctxComprador.empresa.id_empresa)
      .eq('estado', 'activo')
      .order('updated_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (carrito?.id_carrito) {
      const { data: todosItems } = await supabase
        .from('carrito_item')
        .select('id_carrito_item, id_carrito, id_producto, variante, cantidad, producto:id_producto(id_empresa)')
        .eq('id_carrito', carrito.id_carrito);

      const itemsProveedor = (todosItems || []).filter((it) => it.producto?.id_empresa === idEmpresaProveedora);
      const setSel = new Set(idsItemsSeleccionados);
      const seleccionados = itemsProveedor.filter((it) => setSel.has(it.id_carrito_item));
      if (seleccionados.length === 0) {
        throw new Error('Selecciona al menos un producto para confirmar el pedido.');
      }

      itemsRespaldados = itemsProveedor.filter((it) => !setSel.has(it.id_carrito_item));
      if (itemsRespaldados.length > 0) {
        const idsQuitar = itemsRespaldados.map((it) => it.id_carrito_item);
        const { error: delErr } = await supabase.from('carrito_item').delete().in('id_carrito_item', idsQuitar);
        if (delErr) throw delErr;
      }
    }
  }

  let idPedido;
  try {
    const { data, error } = await supabase.rpc('fn_confirmar_carrito_directo', {
      p_id_empresa_proveedora: idEmpresaProveedora,
      p_id_direccion_entrega: idDireccionEntrega,
      p_codigo_cupon: codigoCupon || null,
      p_costo_envio: Number(costoEnvio || 0)
    });
    if (error) throw error;
    idPedido = data;
  } finally {
    if (itemsRespaldados.length > 0) {
      await supabase.from('carrito_item').insert(
        itemsRespaldados.map((it) => ({
          id_carrito: it.id_carrito,
          id_producto: it.id_producto,
          variante: it.variante || '',
          cantidad: it.cantidad
        }))
      );
    }
  }

  // Enriquecer snapshot de entrega con nombre y correo del comprador para visibilidad del proveedor
  if (idPedido && ctxComprador?.perfil) {
    try {
      const { data: pedActual } = await supabase
        .from('pedido')
        .select('direccion_entrega_snapshot')
        .eq('id_pedido', idPedido)
        .maybeSingle();
      const snap = pedActual?.direccion_entrega_snapshot || {};
      await supabase
        .from('pedido')
        .update({
          direccion_entrega_snapshot: {
            ...snap,
            comprador_nombre: ctxComprador.perfil.nombre || snap.destinatario || '',
            comprador_correo: ctxComprador.perfil.correo || '',
            comprador_telefono: ctxComprador.perfil.telefono || snap.telefono_contacto || '',
            comprador_empresa: ctxComprador.empresa?.nombre_comercial || ''
          }
        })
        .eq('id_pedido', idPedido);
    } catch {}
  }

  // Generar evidencia criptográfica en Edge Function (SHA-256 + ECDSA P-256)
  const { data: firmaRes, error: firmaErr } = await supabase.functions.invoke('sign-transaction', {
    body: { id_pedido: idPedido, tipo_operacion: 'confirmacion_pedido_directo' }
  });

  return {
    id_pedido: idPedido,
    firma: firmaErr ? null : firmaRes?.firma,
    avisoFirma: firmaErr ? `Pedido creado; firma pendiente de configurar secretos en servidor (${firmaErr.message}).` : null
  };
}
