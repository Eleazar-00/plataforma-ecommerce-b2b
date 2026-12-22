/* ============================================================================
   COMPONENTES.JS — Componentes reutilizables y navegación unificada Trimexi.com
   ============================================================================ */

'use strict';

(function () {
  function calcularBase() {
    return window.location.pathname.includes('/paginas/') ? '../../' : '';
  }

  function renderEncabezado(base) {
    const destino = document.getElementById('trimexi-header');
    if (!destino) return;

    const temaActual = document.documentElement.getAttribute('data-tema') || 'claro';
    const textoTema = temaActual === 'oscuro' ? '☀️ Claro' : '🌙 Oscuro';

    destino.innerHTML = `
      <header class="encabezado" id="encabezado-principal">
        <div class="barra-superior">
          <div class="contenedor">
            <a href="${base}index.html" class="logo" title="Ir al inicio de Trimexi.com">
              <img alt="Logo Trimexi.com" class="logo__imagen" data-logo-base="${base}imagenes/logos/" style="display:none;">
              <span class="logo__texto">Trimexi.com</span>
            </a>

            <form class="busqueda" id="form-busqueda-global" action="${base}paginas/busqueda/resultados-busqueda.html" method="GET">
              <div class="busqueda__grupo">
                <select class="busqueda__categoria" name="categoria" aria-label="Categoría">
                  <option value="">Todas las categorías</option>
                  <option value="electronica">Electrónica</option>
                  <option value="ropa-textiles">Ropa y Textiles</option>
                  <option value="papeleria-oficina">Papelería y Oficina</option>
                  <option value="salud-belleza">Salud y Belleza</option>
                </select>
                <input type="search" class="busqueda__input" name="q" maxlength="120" placeholder="Buscar productos al mayoreo, RFC o proveedores…" aria-label="Buscar en Trimexi.com">
                <button type="submit" class="busqueda__boton" aria-label="Buscar" data-accion="buscar-catalogo">Buscar</button>
              </div>
            </form>

            <div class="acciones-usuario">
              <button type="button" class="boton-tema" id="boton-tema" aria-pressed="${temaActual === 'oscuro'}" title="Alternar modo oscuro">${textoTema}</button>

              <div class="acciones-usuario__visitante" id="acciones-visitante" style="display:flex;align-items:center;gap:0.5rem;">
                <a href="${base}paginas/carrito/carrito.html" class="icono-accion" title="Carrito mayorista (M5)" aria-label="Carrito">
                  🛒 <span class="insignia" id="contador-carrito-visitante">0</span>
                </a>
                <a href="${base}paginas/autenticacion/iniciar-sesion.html" class="boton boton--secundario boton--pequeno">Acceder</a>
                <a href="${base}paginas/autenticacion/registro.html" class="boton boton--primario boton--pequeno">Registrarse</a>
              </div>

              <div class="acciones-usuario__autenticado" id="acciones-autenticado" style="display:none;align-items:center;gap:0.65rem;">
                <a href="${base}paginas/notificaciones/notificaciones.html" class="icono-accion" title="Notificaciones (M11)" aria-label="Notificaciones">
                  🔔 <span class="insignia" id="contador-notificaciones">0</span>
                </a>
                <a href="${base}paginas/notificaciones/mensajes.html" class="icono-accion" title="Mensajes B2B (M11)" aria-label="Mensajes">
                  ✉️ <span class="insignia" id="contador-mensajes">0</span>
                </a>
                <a href="${base}paginas/carrito/carrito.html" class="icono-accion" title="Carrito mayorista (M5)" aria-label="Carrito">
                  🛒 <span class="insignia" id="contador-carrito">0</span>
                </a>
                <a href="${base}paginas/autenticacion/perfil-empresa.html" class="boton boton--borde boton--pequeno" id="nombre-usuario">Mi Cuenta</a>
                <button type="button" class="boton boton--secundario boton--pequeno" id="boton-cerrar-sesion">Salir</button>
              </div>
            </div>
          </div>
        </div>

        <nav class="navegacion-categorias" aria-label="Navegación principal">
          <div class="contenedor">
            <ul class="navegacion-categorias__lista">
              <li><a href="${base}index.html" class="navegacion-categorias__enlace">Inicio</a></li>
              <li><a href="${base}paginas/busqueda/resultados-busqueda.html" class="navegacion-categorias__enlace">Catálogo B2B</a></li>
              <li><a href="${base}paginas/promociones/promociones.html" class="navegacion-categorias__enlace navegacion-categorias__enlace--promo">Promociones</a></li>
              <li data-nav-rol="comprador"><a href="${base}paginas/comprador/panel-comprador.html" class="navegacion-categorias__enlace">Panel Comprador</a></li>
              <li data-nav-rol="proveedor"><a href="${base}paginas/proveedor/panel-proveedor.html" class="navegacion-categorias__enlace">Panel Proveedor</a></li>
              <li data-nav-rol="admin"><a href="${base}paginas/administracion/panel-admin.html" class="navegacion-categorias__enlace">Administración</a></li>
              <li><a href="${base}paginas/autenticacion/perfil-empresa.html" class="navegacion-categorias__enlace">Mi Cuenta</a></li>
              <li><a href="${base}paginas/legal/preguntas-frecuentes.html" class="navegacion-categorias__enlace">Ayuda / FAQ</a></li>
            </ul>
          </div>
        </nav>
      </header>
    `;

    const btnTema = document.getElementById('boton-tema');
    if (btnTema && window.Trimexi?.alternarTema && !btnTema.dataset.temaBound) {
      btnTema.dataset.temaBound = '1';
      btnTema.addEventListener('click', () => window.Trimexi.alternarTema());
    }
  }

  function renderSidebar(base) {
    const destino = document.getElementById('trimexi-sidebar');
    if (!destino) return;

    const rol = destino.dataset.rol || 'comprador';
    const activo = destino.dataset.activo || '';

    const menus = {
      comprador: {
        etiqueta: 'Empresa Compradora',
        empresa: 'Panel de Compras B2B',
        claseRol: 'panel-sidebar__rol--comprador',
        items: [
          { id: 'panel-comprador', texto: 'Panel principal', ruta: 'paginas/comprador/panel-comprador.html' },
          { id: 'catalogo', texto: 'Explorar catálogo', ruta: 'paginas/busqueda/resultados-busqueda.html' },
          { id: 'carrito', texto: 'Carrito mayorista', ruta: 'paginas/carrito/carrito.html' },
          { id: 'solicitar-cotizacion', texto: 'Solicitar cotización', ruta: 'paginas/cotizaciones-pedidos/solicitar-cotizacion.html' },
          { id: 'comparar-cotizaciones', texto: 'Comparar cotizaciones', ruta: 'paginas/cotizaciones-pedidos/comparar-cotizaciones.html' },
          { id: 'mis-solicitudes', texto: 'Mis solicitudes', ruta: 'paginas/cotizaciones-pedidos/mis-solicitudes.html' },
          { id: 'mis-pedidos', texto: 'Historial de pedidos', ruta: 'paginas/cotizaciones-pedidos/mis-pedidos.html' },
          { id: 'pagos', texto: 'Pagos y pasarela', ruta: 'paginas/pagos/registrar-pago.html' },
          { id: 'historial-pagos', texto: 'Historial de pagos', ruta: 'paginas/pagos/historial-pagos.html' },
          { id: 'seguimiento', texto: 'Seguimiento de envíos', ruta: 'paginas/logistica/seguimiento-pedido.html' },
          { id: 'contrato-firma', texto: 'Contratos y firma demo', ruta: 'paginas/legal/contrato-firma.html' },
          { id: 'terminos', texto: 'Términos y condiciones', ruta: 'paginas/legal/terminos-condiciones.html' },
          { id: 'soporte', texto: 'Área de Soporte / FAQ', ruta: 'paginas/legal/preguntas-frecuentes.html#contacto-soporte' },
          { id: 'perfil-fiscal', texto: 'Datos fiscales y CFDI', ruta: 'paginas/impuestos/perfil-fiscal.html' },
          { id: 'notificaciones', texto: 'Notificaciones', ruta: 'paginas/notificaciones/notificaciones.html' },
          { id: 'mensajes', texto: 'Mensajes B2B', ruta: 'paginas/notificaciones/mensajes.html' },
          { id: 'perfil-empresa', texto: 'Perfil y cuenta', ruta: 'paginas/autenticacion/perfil-empresa.html' }
        ]
      },
      proveedor: {
        etiqueta: 'Empresa Proveedora',
        empresa: 'Panel Comercial Mayorista',
        claseRol: 'panel-sidebar__rol--proveedor',
        items: [
          { id: 'panel-proveedor', texto: 'Panel principal', ruta: 'paginas/proveedor/panel-proveedor.html' },
          { id: 'mi-catalogo', texto: 'Administración de productos', ruta: 'paginas/catalogo/mi-catalogo.html' },
          { id: 'publicar-producto', texto: 'Publicar / editar producto', ruta: 'paginas/catalogo/publicar-producto.html' },
          { id: 'gestionar-promociones', texto: 'Promociones y cupones', ruta: 'paginas/promociones/gestionar-promociones.html' },
          { id: 'cotizaciones-recibidas', texto: 'Solicitudes y cotizaciones', ruta: 'paginas/cotizaciones-pedidos/cotizaciones-recibidas.html' },
          { id: 'pedidos-recibidos', texto: 'Pedidos y ventas', ruta: 'paginas/cotizaciones-pedidos/pedidos-recibidos.html' },
          { id: 'conciliacion-pagos', texto: 'Conciliación de pagos', ruta: 'paginas/pagos/conciliacion-pagos.html' },
          { id: 'gestionar-envio', texto: 'Registro de envíos', ruta: 'paginas/logistica/gestionar-envio.html' },
          { id: 'contrato-firma', texto: 'Contratos y firma demo', ruta: 'paginas/legal/contrato-firma.html' },
          { id: 'perfil-proveedor-panel', texto: 'Perfil empresarial proveedor', ruta: 'paginas/proveedor/perfil-proveedor-panel.html' },
          { id: 'notificaciones', texto: 'Notificaciones', ruta: 'paginas/notificaciones/notificaciones.html' },
          { id: 'mensajes', texto: 'Mensajes con compradores', ruta: 'paginas/notificaciones/mensajes.html' },
          { id: 'terminos', texto: 'Términos y condiciones', ruta: 'paginas/legal/terminos-condiciones.html' },
          { id: 'soporte', texto: 'Área de Soporte / FAQ', ruta: 'paginas/legal/preguntas-frecuentes.html#contacto-soporte' }
        ]
      },
      admin: {
        etiqueta: 'Administrador',
        empresa: 'Control y Auditoría M10',
        claseRol: 'panel-sidebar__rol--admin',
        items: [
          { id: 'panel-admin', texto: 'Panel principal', ruta: 'paginas/administracion/panel-admin.html' },
          { id: 'gestion-usuarios', texto: 'Usuarios y empresas', ruta: 'paginas/administracion/gestion-usuarios.html' },
          { id: 'verificar-proveedores', texto: 'Verificación de proveedores', ruta: 'paginas/administracion/verificar-proveedores.html' },
          { id: 'gestionar-categorias', texto: 'Categorías del catálogo', ruta: 'paginas/administracion/gestionar-categorias.html' },
          { id: 'moderar-publicaciones', texto: 'Moderación de productos', ruta: 'paginas/administracion/moderar-publicaciones.html' },
          { id: 'supervision-operaciones', texto: 'Operaciones y pagos', ruta: 'paginas/administracion/supervision-operaciones.html' },
          { id: 'gestionar-terminos', texto: 'Términos y contratos', ruta: 'paginas/administracion/gestionar-terminos.html' },
          { id: 'estadisticas', texto: 'Estadísticas y reportes', ruta: 'paginas/administracion/estadisticas.html' },
          { id: 'bitacora-auditoria', texto: 'Bitácora de auditoría', ruta: 'paginas/administracion/bitacora-auditoria.html' },
          { id: 'terminos', texto: 'Términos y condiciones (vista pública)', ruta: 'paginas/legal/terminos-condiciones.html' },
          { id: 'soporte', texto: 'Área de Soporte / FAQ', ruta: 'paginas/legal/preguntas-frecuentes.html#contacto-soporte' }
        ]
      }
    };

    const config = menus[rol] || menus.comprador;

    destino.innerHTML = `
      <aside class="panel-sidebar" aria-label="Menú de ${config.etiqueta}">
        <div class="panel-sidebar__perfil">
          <span class="panel-sidebar__rol ${config.claseRol}">${config.etiqueta}</span>
          <div class="panel-sidebar__empresa">${config.empresa}</div>
        </div>
        <nav class="panel-sidebar__menu">
          ${config.items
            .map(
              (item) => `
            <a href="${base}${item.ruta}" class="panel-sidebar__enlace ${item.id === activo ? 'panel-sidebar__enlace--activo' : ''}">
              <span>${item.texto}</span>
            </a>`
            )
            .join('')}
        </nav>
      </aside>
    `;
  }

  function renderFooter(base) {
    const destino = document.getElementById('trimexi-footer');
    if (!destino) return;

    destino.innerHTML = `
      <footer class="pie-pagina" id="pie-pagina">
        <div class="contenedor">
          <div class="pie-pagina__grid">
            <div class="pie-pagina__columna">
              <h4 class="pie-pagina__titulo">Trimexi.com</h4>
              <p class="pie-pagina__descripcion">Plataforma web de comercio electrónico B2B al mayoreo en México. Conecta empresas compradoras con proveedores verificados.</p>
            </div>
            <div class="pie-pagina__columna">
              <h4 class="pie-pagina__titulo">Compradores</h4>
              <ul class="pie-pagina__enlaces">
                <li><a href="${base}paginas/busqueda/resultados-busqueda.html">Catálogo B2B</a></li>
                <li><a href="${base}paginas/cotizaciones-pedidos/solicitar-cotizacion.html">Solicitar cotización</a></li>
                <li><a href="${base}paginas/carrito/carrito.html">Carrito mayorista</a></li>
                <li><a href="${base}paginas/comprador/panel-comprador.html">Panel del comprador</a></li>
              </ul>
            </div>
            <div class="pie-pagina__columna">
              <h4 class="pie-pagina__titulo">Proveedores y Cuenta</h4>
              <ul class="pie-pagina__enlaces">
                <li><a href="${base}paginas/proveedor/panel-proveedor.html">Panel del proveedor</a></li>
                <li><a href="${base}paginas/pagos/conciliacion-pagos.html">Conciliación de pagos</a></li>
                <li><a href="${base}paginas/impuestos/perfil-fiscal.html">Información fiscal (IVA 16% / CFDI)</a></li>
                <li><a href="${base}paginas/administracion/panel-admin.html">Panel administrativo</a></li>
              </ul>
            </div>
            <div class="pie-pagina__columna">
              <h4 class="pie-pagina__titulo">Legal y Área de Soporte</h4>
              <ul class="pie-pagina__enlaces">
                <li><a href="${base}paginas/legal/terminos-condiciones.html">Términos y condiciones</a></li>
                <li><a href="${base}paginas/legal/politica-devoluciones.html">Políticas de devolución y reembolso</a></li>
                <li><a href="${base}paginas/legal/politica-envios.html">Políticas de envío y entrega</a></li>
                <li><a href="${base}paginas/legal/aviso-privacidad.html">Aviso de privacidad</a></li>
                <li><a href="${base}paginas/legal/preguntas-frecuentes.html">Centro de Ayuda (FAQ)</a></li>
                <li><a href="${base}paginas/legal/preguntas-frecuentes.html#contacto-soporte">Área de Soporte y Contacto</a></li>
              </ul>
            </div>
          </div>
          <div class="pie-pagina__barra-inferior">
            <p>&copy; 2026 Trimexi.com — Todos los derechos reservados. Plataforma B2B de comercio al mayoreo en México.</p>
          </div>
        </div>
      </footer>
    `;
  }

  function inicializarModales() {
    document.querySelectorAll('[data-abrir-modal]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-abrir-modal');
        const modal = document.getElementById(id);
        if (modal) modal.classList.add('modal-fondo--abierto');
      });
    });

    document.querySelectorAll('[data-cerrar-modal]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const modal = btn.closest('.modal-fondo');
        if (modal) modal.classList.remove('modal-fondo--abierto');
      });
    });

    document.querySelectorAll('.modal-fondo').forEach((fondo) => {
      fondo.addEventListener('click', (e) => {
        if (e.target === fondo) fondo.classList.remove('modal-fondo--abierto');
      });
    });
  }

  function inicializarInteraccionesBasicas() {
    const radiosRol = document.querySelectorAll('input[name="tipo_cuenta"]');
    const seccionDocs = document.getElementById('seccion-documentacion-proveedor');
    if (radiosRol.length && seccionDocs) {
      const actualizarDocs = () => {
        const seleccionado = document.querySelector('input[name="tipo_cuenta"]:checked')?.value;
        seccionDocs.style.display = seleccionado === 'proveedor' || seleccionado === 'ambos' ? 'block' : 'none';
      };
      radiosRol.forEach((r) => r.addEventListener('change', actualizarDocs));
      actualizarDocs();
    }

    const btnAgregarTramo = document.getElementById('btn-agregar-tramo');
    const tbodyTramos = document.getElementById('tbody-tramos-volumen');
    if (btnAgregarTramo && tbodyTramos) {
      btnAgregarTramo.addEventListener('click', () => {
        const fila = document.createElement('tr');
        fila.innerHTML = `
          <td><input type="number" class="campo__input" min="1" max="2147483647" step="1" placeholder="Ej. 50" required></td>
          <td><input type="number" class="campo__input" min="1" max="2147483647" step="1" placeholder="Vacío = sin límite"></td>
          <td><input type="number" class="campo__input" step="0.01" min="0.01" max="9999999999.99" placeholder="0.00" required></td>
          <td><input type="text" class="campo__input" maxlength="180" placeholder="Observación comercial"></td>
          <td><button type="button" class="boton boton--peligro boton--pequeno" onclick="this.closest('tr').remove()">Quitar</button></td>
        `;
        tbodyTramos.appendChild(fila);
      });
    }
  }

  document.addEventListener('DOMContentLoaded', () => {
    const base = calcularBase();
    renderEncabezado(base);
    renderSidebar(base);
    renderFooter(base);
    inicializarModales();
    inicializarInteraccionesBasicas();
    if (window.Trimexi && typeof window.Trimexi.inicializarLogosMarca === 'function') {
      window.Trimexi.inicializarLogosMarca();
    }
  });

  window.TrimexiUI = {
    abrirModal(id) {
      const modal = document.getElementById(id);
      if (modal) modal.classList.add('modal-fondo--abierto');
    },
    cerrarModal(id) {
      const modal = document.getElementById(id);
      if (modal) modal.classList.remove('modal-fondo--abierto');
    }
  };
})();
