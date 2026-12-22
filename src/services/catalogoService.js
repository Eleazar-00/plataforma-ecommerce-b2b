import { getSupabaseClient } from '../lib/supabaseClient.js';

/**
 * M2 y M3 — Servicio de catálogo, búsqueda multicriterio, inventario y precios escalonados
 */
const PRODUCTOS_OCULTOS_CATALOGO_IDS = new Set([
  '60000000-0000-0000-0000-000000000001',
  '60000000-0000-0000-0000-000000000002',
  '60000000-0000-0000-0000-000000000003'
]);

const PRODUCTOS_OCULTOS_CATALOGO_NOMBRES = new Set([
  'laptop empresarial probook 15.6" core i5 16gb ram',
  'camiseta empresarial 100% algodón peinado 200g',
  'monitor corporativo ips 24" full hd con base ajustable',
  'monitor corporativo ips 24" full hd'
]);

const PRODUCTOS_OCULTOS_POR_NOMBRE_Y_DESCRIPCION = [
  {
    nombre: 'pepe',
    descripcion: 'esta bien we con esa descripcion ya que cuato con otro pepe'
  }
];

function normalizarTextoCatalogo(texto) {
  return String(texto || '').trim().replace(/\s+/g, ' ').toLowerCase();
}

export function esProductoOcultoEnCatalogo(producto) {
  if (!producto) return false;
  if (PRODUCTOS_OCULTOS_CATALOGO_IDS.has(producto.id_producto || producto.id)) return true;
  const nombreNorm = normalizarTextoCatalogo(producto.nombre);
  if (PRODUCTOS_OCULTOS_CATALOGO_NOMBRES.has(nombreNorm)) return true;
  const descNorm = normalizarTextoCatalogo(producto.descripcion);
  return PRODUCTOS_OCULTOS_POR_NOMBRE_Y_DESCRIPCION.some(
    (item) => nombreNorm === item.nombre && descNorm === item.descripcion
  );
}

export async function listarCategoriasActivas() {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase
    .from('categoria')
    .select('id_categoria, nombre, slug, id_categoria_padre')
    .eq('estado', 'activa')
    .order('nombre');
  if (error) throw error;
  return data || [];
}

export async function buscarCatalogo({
  q = '',
  categoria = '',
  precioMin = null,
  precioMax = null,
  moqMax = null,
  estado = '',
  proveedor = '',
  soloDisponibles = true,
  orden = 'relevancia',
  pagina = 1,
  porPagina = 12
} = {}) {
  const supabase = getSupabaseClient();

  let query = supabase
    .from('producto')
    .select(`
      id_producto, nombre, descripcion, imagenes, variantes, cantidad_minima,
      estado_publicacion, sku, palabras_clave, unidad_medida, popularidad,
      empresa:id_empresa ( id_empresa, nombre_comercial, ciudad, estado, estado_verificacion ),
      categoria:id_categoria ( id_categoria, nombre, slug ),
      inventario ( existencias_disponibles, unidades_reservadas ),
      precio_volumen ( id_precio, cantidad_minima, cantidad_maxima, precio_unitario, observacion )
    `)
    .eq('estado_publicacion', 'activo');

  if (q && q.trim()) {
    const termino = q.trim();
    query = query.or(`nombre.ilike.%${termino}%,descripcion.ilike.%${termino}%`);
  }
  if (moqMax && Number(moqMax) > 0) {
    query = query.lte('cantidad_minima', Number(moqMax));
  }

  const { data, error } = await query;
  if (error) throw error;

  let resultados = (data || []).filter((p) => {
    if (esProductoOcultoEnCatalogo(p)) return false;
    if (p.empresa?.estado_verificacion !== 'verificado') return false;
    if (categoria && p.categoria?.slug !== categoria) return false;
    if (estado && p.empresa?.estado?.toLowerCase() !== estado.toLowerCase()) return false;
    if (proveedor && !p.empresa?.nombre_comercial?.toLowerCase().includes(proveedor.toLowerCase())) return false;

    const inv = Array.isArray(p.inventario) ? p.inventario[0] : p.inventario;
    const stock = inv?.existencias_disponibles ?? 0;
    if (soloDisponibles && stock <= 0) return false;

    const precios = (p.precio_volumen || []).map((pv) => Number(pv.precio_unitario));
    const minP = precios.length ? Math.min(...precios) : 0;
    if (precioMin !== null && precioMin !== '' && minP < Number(precioMin)) return false;
    if (precioMax !== null && precioMax !== '' && minP > Number(precioMax)) return false;

    return true;
  }).map((p) => {
    const inv = Array.isArray(p.inventario) ? p.inventario[0] : p.inventario;
    const tramos = (p.precio_volumen || []).sort((a, b) => a.cantidad_minima - b.cantidad_minima);
    const precios = tramos.map((t) => Number(t.precio_unitario));
    return {
      ...p,
      stock_disponible: inv?.existencias_disponibles ?? 0,
      precio_minimo: precios.length ? Math.min(...precios) : 0,
      precio_maximo: precios.length ? Math.max(...precios) : 0,
      tramos
    };
  });

  if (orden === 'menor_precio') resultados.sort((a, b) => a.precio_minimo - b.precio_minimo);
  else if (orden === 'mayor_precio') resultados.sort((a, b) => b.precio_minimo - a.precio_minimo);
  else if (orden === 'popularidad') resultados.sort((a, b) => (b.popularidad || 0) - (a.popularidad || 0));

  const total = resultados.length;
  const inicio = (pagina - 1) * porPagina;
  return {
    items: resultados.slice(inicio, inicio + porPagina),
    total,
    pagina,
    totalPaginas: Math.max(1, Math.ceil(total / porPagina))
  };
}

export async function obtenerDetalleProducto(idProducto) {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase
    .from('producto')
    .select(`
      *,
      empresa:id_empresa ( id_empresa, razon_social, nombre_comercial, ciudad, estado, telefono, estado_verificacion ),
      categoria:id_categoria ( id_categoria, nombre, slug ),
      inventario ( existencias_disponibles, unidades_reservadas ),
      precio_volumen ( id_precio, cantidad_minima, cantidad_maxima, precio_unitario, observacion )
    `)
    .eq('id_producto', idProducto)
    .single();
  if (error) throw error;
  return data;
}

export async function obtenerPerfilProveedor(idEmpresa) {
  const supabase = getSupabaseClient();
  const { data: empresa, error } = await supabase
    .from('empresa')
    .select('*')
    .eq('id_empresa', idEmpresa)
    .single();
  if (error) throw error;

  const { data: productos } = await supabase
    .from('producto')
    .select('id_producto, nombre, descripcion, cantidad_minima, unidad_medida, inventario(existencias_disponibles), precio_volumen(precio_unitario)')
    .eq('id_empresa', idEmpresa)
    .eq('estado_publicacion', 'activo');

  const { data: promociones } = await supabase
    .from('promocion')
    .select('*')
    .eq('id_empresa', idEmpresa)
    .eq('estado', 'activa');

  return {
    empresa,
    productos: (productos || []).filter((p) => !esProductoOcultoEnCatalogo(p)),
    promociones: promociones || []
  };
}

export async function listarMisProductos(idEmpresa) {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase
    .from('producto')
    .select(`
      id_producto, nombre, sku, cantidad_minima, estado_publicacion,
      categoria:id_categoria ( nombre ),
      inventario ( existencias_disponibles, unidades_reservadas ),
      precio_volumen ( cantidad_minima, precio_unitario )
    `)
    .eq('id_empresa', idEmpresa)
    .order('created_at', { ascending: false });
  if (error) throw error;
  return data || [];
}

export function normalizarVariantes(raw) {
  if (Array.isArray(raw)) return raw;
  if (!raw || !String(raw).trim()) return [];
  return String(raw)
    .split(/[,;|\n]+/)
    .map((item, i) => {
      const limpio = item.trim();
      if (!limpio) return null;
      const idxDosPuntos = limpio.indexOf(':');
      if (idxDosPuntos > 0 && idxDosPuntos < limpio.length - 1) {
        const nombre = limpio.slice(0, idxDosPuntos).trim();
        const sku = limpio.slice(idxDosPuntos + 1).trim();
        return { sku: sku || `VAR-${i + 1}`, nombre };
      }
      return { sku: `VAR-${i + 1}`, nombre: limpio };
    })
    .filter(Boolean);
}

function normalizarPalabrasClave(raw) {
  if (Array.isArray(raw)) return raw;
  if (!raw || !String(raw).trim()) return [];
  return String(raw)
    .split(',')
    .map((k) => k.trim().toLowerCase())
    .filter(Boolean);
}

export async function guardarProductoConTramos(ctx, datos, tramos, archivosImagen = []) {
  const supabase = getSupabaseClient();
  if (!ctx?.proveedorVerificado && !ctx?.esAdmin) {
    throw new Error('Solo los proveedores con verificación aprobada pueden publicar productos.');
  }

  const urlsImagenes = [];
  for (const archivo of archivosImagen) {
    const ruta = `${ctx.empresa.id_empresa}/${Date.now()}_${archivo.name.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
    const { error: upErr } = await supabase.storage
      .from('productos-imagenes')
      .upload(ruta, archivo, { upsert: false });
    if (upErr) throw upErr;
    const { data: pub } = supabase.storage.from('productos-imagenes').getPublicUrl(ruta);
    if (pub?.publicUrl) urlsImagenes.push(pub.publicUrl);
  }

  const { data: prod, error: errProd } = await supabase
    .from('producto')
    .insert({
      id_empresa: ctx.empresa.id_empresa,
      id_categoria: datos.id_categoria,
      nombre: datos.nombre.trim(),
      descripcion: datos.descripcion.trim(),
      imagenes: urlsImagenes,
      variantes: normalizarVariantes(datos.variantes),
      cantidad_minima: Number(datos.cantidad_minima),
      sku: datos.sku || null,
      palabras_clave: normalizarPalabrasClave(datos.palabras_clave),
      estado_publicacion: 'pendiente_aprobacion'
    })
    .select()
    .single();
  if (errProd) throw errProd;

  const { error: errInv } = await supabase.from('inventario').insert({
    id_producto: prod.id_producto,
    existencias_disponibles: Number(datos.existencias_disponibles),
    unidades_reservadas: 0
  });
  if (errInv) throw errInv;

  const filasTramos = tramos.map((t) => ({
    id_producto: prod.id_producto,
    cantidad_minima: Number(t.cantidad_minima),
    cantidad_maxima: t.cantidad_maxima ? Number(t.cantidad_maxima) : null,
    precio_unitario: Number(t.precio_unitario),
    observacion: t.observacion || null
  }));
  const { error: errTramos } = await supabase.from('precio_volumen').insert(filasTramos);
  if (errTramos) throw errTramos;

  return prod;
}

export async function actualizarStockProducto(idProducto, nuevasExistencias) {
  const stock = Number(nuevasExistencias);
  if (!Number.isInteger(stock) || stock < 0) {
    throw new Error('Las existencias disponibles deben ser un número entero mayor o igual a 0.');
  }
  const supabase = getSupabaseClient();
  const { error } = await supabase
    .from('inventario')
    .update({ existencias_disponibles: stock, fecha_actualizacion: new Date().toISOString() })
    .eq('id_producto', idProducto);
  if (error) throw error;
}

export async function desactivarProductoLogico(idProducto) {
  const supabase = getSupabaseClient();
  const { error } = await supabase
    .from('producto')
    .update({ estado_publicacion: 'inactivo' })
    .eq('id_producto', idProducto);
  if (error) throw error;
}
