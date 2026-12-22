/* ══════════════════════════════════════════════════════════════
   CATALOGO.JS — Lógica del catálogo y tarjetas de producto
   ══════════════════════════════════════════════════════════════
   Responsabilidades:
   - Cargar productos desde datos/productos.json
   - Renderizar tarjetas de producto dinámicamente
   - Filtros rápidos (Todos, Más Vendidos, Nuevos, En Oferta)
   - Cargar categorías desde datos/categorias.json
   
   Módulos: M2 (Catálogo), M3 (Búsqueda y filtros)
   ══════════════════════════════════════════════════════════════ */

'use strict';

document.addEventListener('DOMContentLoaded', () => {
  cargarProductosDestacados();
  cargarCategoriasNavegacion();
  inicializarFiltrosRapidos();
});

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

/* ── Cargar productos desde JSON ────────────────────────────── */
async function cargarProductosDestacados() {
  try {
    const respuesta = await fetch('datos/productos.json');
    if (!respuesta.ok) {
      console.info('datos/productos.json no encontrado. Se usan los productos estáticos del HTML.');
      return;
    }
    const productos = await respuesta.json();
    const filtrados = (Array.isArray(productos) ? productos : []).filter((p) => {
      if (!p) return false;
      if (PRODUCTOS_OCULTOS_CATALOGO_IDS.has(p.id || p.id_producto)) return false;
      const nombreNorm = String(p.nombre || '').trim().toLowerCase();
      return !PRODUCTOS_OCULTOS_CATALOGO_NOMBRES.has(nombreNorm);
    });
    renderizarProductos(filtrados);
  } catch (error) {
    console.info('Usando productos estáticos del HTML:', error.message);
  }
}

/* ── Renderizar tarjetas de producto ────────────────────────── */
function renderizarProductos(productos) {
  const grid = document.getElementById('grid-productos');
  if (!grid || grid.dataset.origen === 'supabase') return;

  grid.dataset.origen = 'json';
  grid.innerHTML = '';

  if (!productos.length) {
    grid.innerHTML = '<p class="campo__ayuda">Explora los productos disponibles en el catálogo completo.</p>';
    return;
  }

  productos.forEach(producto => {
    const tarjeta = crearTarjetaProducto(producto);
    grid.appendChild(tarjeta);
  });
}

/**
 * Crea el HTML de una tarjeta de producto.
 * 
 * Estructura esperada del objeto producto:
 * {
 *   id: "PROD-001",
 *   nombre: "Laptop Empresarial 15.6\"",
 *   imagen: "imagenes/productos/laptop.jpg",
 *   precioMinimo: 12500,
 *   precioMaximo: 14200,
 *   unidad: "unidad",
 *   cantidadMinima: 10,
 *   proveedor: {
 *     nombre: "TechDistribuidora SA de CV",
 *     verificado: true,
 *     ubicacion: "Monterrey, Nuevo León"
 *   },
 *   etiqueta: "oferta" | "nuevo" | null,
 *   descuento: "-15%",
 *   categoria: "electronica"
 * }
 */
function crearTarjetaProducto(producto) {
  const articulo = document.createElement('article');
  articulo.classList.add('producto-tarjeta');
  articulo.dataset.productoId = producto.id;

  // Etiqueta (oferta, nuevo)
  let etiquetaHTML = '';
  if (producto.etiqueta === 'oferta') {
    etiquetaHTML = `<span class="producto-tarjeta__etiqueta producto-tarjeta__etiqueta--oferta">${producto.descuento || 'Oferta'}</span>`;
  } else if (producto.etiqueta === 'nuevo') {
    etiquetaHTML = `<span class="producto-tarjeta__etiqueta producto-tarjeta__etiqueta--nuevo">Nuevo</span>`;
  }

  // Verificado
  const verificadoHTML = producto.proveedor.verificado
    ? '<span class="proveedor-verificado" title="Proveedor verificado">✅</span>'
    : '';

  // Formatear precios
  const precioMin = MayoreoMX.formatearMoneda(producto.precioMinimo);
  const precioMax = MayoreoMX.formatearMoneda(producto.precioMaximo);

  articulo.innerHTML = `
    <a href="paginas/catalogo/producto.html?id=${producto.id}" class="producto-tarjeta__enlace">
      <div class="producto-tarjeta__imagen-contenedor">
        <img src="${producto.imagen}" alt="${producto.nombre}" class="producto-tarjeta__imagen" loading="lazy">
        ${etiquetaHTML}
      </div>
      <div class="producto-tarjeta__info">
        <h3 class="producto-tarjeta__nombre">${producto.nombre}</h3>
        <div class="producto-tarjeta__precios">
          <span class="producto-tarjeta__precio-rango">${precioMin} – ${precioMax} / ${producto.unidad}</span>
          <span class="producto-tarjeta__precio-nota">Precio varía según volumen</span>
        </div>
        <div class="producto-tarjeta__minimo">
          📦 Pedido mínimo: <strong>${producto.cantidadMinima} ${producto.unidad}${producto.cantidadMinima > 1 ? 's' : ''}</strong>
        </div>
        <div class="producto-tarjeta__proveedor">
          <span class="proveedor-nombre">${producto.proveedor.nombre}</span>
          ${verificadoHTML}
        </div>
        <div class="producto-tarjeta__ubicacion">
          📍 ${producto.proveedor.ubicacion}
        </div>
      </div>
    </a>
    <div class="producto-tarjeta__acciones">
      <button class="boton boton--primario boton--pequeno" onclick="solicitarCotizacion('${producto.id}')">
        Solicitar Cotización
      </button>
      <button class="boton boton--icono" title="Agregar al carrito" onclick="agregarAlCarrito('${producto.id}')">🛒</button>
    </div>
  `;

  return articulo;
}

/* ── Cargar categorías en la navegación ─────────────────────── */
async function cargarCategoriasNavegacion() {
  try {
    const respuesta = await fetch('datos/categorias.json');
    if (!respuesta.ok) return;
    const categorias = await respuesta.json();

    // Actualizar barra de navegación
    const listaCategorias = document.getElementById('lista-categorias');
    if (listaCategorias && categorias.length) {
      listaCategorias.innerHTML = categorias.map(cat => `
        <li>
          <a href="paginas/busqueda/resultados-busqueda.html?categoria=${cat.slug}" 
             class="navegacion-categorias__enlace">
            ${cat.nombre}
          </a>
        </li>
      `).join('');

      // Agregar enlace de ofertas al final
      listaCategorias.innerHTML += `
        <li>
          <a href="paginas/promociones/promociones.html" 
             class="navegacion-categorias__enlace navegacion-categorias__enlace--promo">
            🔥 Ofertas
          </a>
        </li>
      `;
    }

    // Actualizar select de búsqueda
    const selectCategoria = document.getElementById('busqueda-categoria');
    if (selectCategoria) {
      categorias.forEach(cat => {
        const opcion = document.createElement('option');
        opcion.value = cat.slug;
        opcion.textContent = cat.nombre;
        selectCategoria.appendChild(opcion);
      });
    }

  } catch (error) {
    console.info('Categorías estáticas en uso:', error.message);
  }
}

/* ── Filtros rápidos ────────────────────────────────────────── */
function inicializarFiltrosRapidos() {
  const chips = document.querySelectorAll('.filtro-chip');

  chips.forEach(chip => {
    chip.addEventListener('click', () => {
      // Actualizar chip activo
      chips.forEach(c => c.classList.remove('filtro-chip--activo'));
      chip.classList.add('filtro-chip--activo');

      const filtro = chip.dataset.filtro;
      // TODO: Filtrar productos según el chip seleccionado
      console.log('Filtro seleccionado:', filtro);
    });
  });
}

/* ── Acciones de producto ───────────────────────────────────── */

function solicitarCotizacion(productoId) {
  window.location.href = `paginas/cotizaciones-pedidos/solicitar-cotizacion.html?producto=${productoId}`;
}

function agregarAlCarrito(productoId) {
  window.location.href = `paginas/catalogo/producto.html?id=${productoId}`;
}
