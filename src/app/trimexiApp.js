/**
 * TRIMEXIAPP.JS — Controlador integral conectado a Supabase (M1 a M11 + Firma ECDSA)
 * Incluye:
 *   - Menú superior y paneles estrictamente filtrados por rol (Comprador / Proveedor / Admin).
 *   - Carga en vivo de pedidos, pagos, conciliación, verificación de proveedores,
 *     promociones, categorías, mensajería y seguimiento (con data-id-pedido real).
 */
import { isSupabaseConfigured } from '../lib/supabaseClient.js';
import { validarYTokenizarTarjeta } from '../lib/seguridadPagos.js';
import {
  validarRFC,
  validarCodigoPostal,
  validarImagenesProducto,
  validarDocumentoPrivado,
  validarFacturaFiscal
} from '../lib/validacionArchivos.js';
import {
  normalizarTelefono10,
  validarTextoObligatorio,
  validarTextoOpcional,
  validarCorreo,
  validarPassword,
  validarEntero,
  validarUUID,
  validarRegistroEmpresaCampos,
  validarPerfilCuentaCampos,
  validarDatosFiscalesCampos,
  validarProductoCampos,
  validarPromocionCampos,
  validarSolicitudCotizacionCampos,
  validarPropuestaCotizacionCampos,
  validarPagoManualCampos,
  validarEnvioCampos,
  validarFormularioDOM,
  vincularValidacionEnVivo
} from '../lib/validacionCampos.js';
import * as authSvc from '../services/authService.js';
import * as catSvc from '../services/catalogoService.js';
import * as promoSvc from '../services/promocionesService.js';
import * as cartSvc from '../services/carritoService.js';
import * as cotPedSvc from '../services/cotizacionesPedidosService.js';
import * as opsSvc from '../services/pagosLogisticaFiscalService.js';
import * as adminNotifSvc from '../services/adminNotificacionesService.js';
import * as terminosSvc from '../services/terminosCondicionesService.js';
import * as contratosSvc from '../services/contratosFirmaService.js';
import {
  generarPdfTerminosBytes,
  generarPdfContratoCompraventaBytes,
  base64ToBytes
} from '../lib/pdfContratos.js';
import {
  ETIQUETAS_ESTADO_CONTRATO,
  generarIdentidadDemo,
  validarArchivoDemo
} from '../lib/firmaDemostrativa.js';
import {
  construirHashOperacionPedido,
  TEXTO_DECLARACION_REGISTRO,
  TEXTO_DECLARACION_COMERCIAL
} from '../lib/terminosContenido.js';

const PLACEHOLDER_PRODUCTO = '../../imagenes/productos/placeholder-producto.svg';

function resolverUrlImagenProducto(url) {
  const raw = String(url || '').trim();
  if (!raw) return PLACEHOLDER_PRODUCTO;
  if (/^https?:\/\//i.test(raw) || raw.startsWith('data:')) return raw;
  if (raw.startsWith('/')) return raw;
  return `../../${raw.replace(/^\.?\//, '')}`;
}

function obtenerImagenesProducto(imagenes) {
  let lista = imagenes;
  if (typeof lista === 'string') {
    try {
      lista = JSON.parse(lista);
    } catch {
      lista = lista ? [lista] : [];
    }
  }
  if (!Array.isArray(lista) || lista.length === 0) return [PLACEHOLDER_PRODUCTO];
  const urls = lista
    .map((item) => (typeof item === 'string' ? item : item?.url || item?.src || ''))
    .filter(Boolean)
    .map(resolverUrlImagenProducto);
  return urls.length ? urls : [PLACEHOLDER_PRODUCTO];
}

function mxn(valor) {
  return new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' }).format(Number(valor || 0));
}

function escaparHtml(texto) {
  return String(texto ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function mostrarAviso(mensaje, tipo = 'info') {
  let banner = document.getElementById('trimexi-toast');
  if (!banner) {
    banner = document.createElement('div');
    banner.id = 'trimexi-toast';
    banner.style.cssText =
      'position:fixed;bottom:1.25rem;right:1.25rem;z-index:2000;max-width:460px;padding:0.95rem 1.2rem;border-radius:8px;box-shadow:0 8px 24px rgba(0,0,0,0.2);font-size:0.92rem;font-weight:500;';
    document.body.appendChild(banner);
  }
  const colores = {
    exito: 'background:#E8F5E9;color:#1B5E20;border-left:4px solid #2E7D32;',
    error: 'background:#FFEBEE;color:#B71C1C;border-left:4px solid #C62828;',
    advertencia: 'background:#FFF3E0;color:#8D2B00;border-left:4px solid #E65100;',
    info: 'background:#E3F2FD;color:#0D47A1;border-left:4px solid #1565C0;'
  };
  banner.style.cssText += colores[tipo] || colores.info;
  banner.textContent = mensaje;
  banner.style.display = 'block';
  clearTimeout(banner._timer);
  banner._timer = setTimeout(() => {
    banner.style.display = 'none';
  }, 6500);
}

function verificarGuardiaRuta(ctx) {
  const ruta = window.location.pathname;
  const base = ruta.includes('/paginas/') ? '../' : 'paginas/';
  const esAdminRuta = ruta.includes('/paginas/administracion/');
  const esProveedorRuta =
    ruta.includes('/paginas/proveedor/') ||
    ruta.includes('/mi-catalogo.html') ||
    ruta.includes('/publicar-producto.html') ||
    ruta.includes('/gestionar-promociones.html') ||
    ruta.includes('/cotizaciones-recibidas.html') ||
    ruta.includes('/pedidos-recibidos.html') ||
    ruta.includes('/conciliacion-pagos.html') ||
    ruta.includes('/gestionar-envio.html');
  const esCompradorPrivado =
    ruta.includes('/paginas/comprador/') ||
    ruta.includes('/confirmacion-pedido.html') ||
    ruta.includes('/solicitar-cotizacion.html') ||
    ruta.includes('/comparar-cotizaciones.html') ||
    ruta.includes('/mis-pedidos.html') ||
    ruta.includes('/registrar-pago.html') ||
    ruta.includes('/historial-pagos.html') ||
    ruta.includes('/perfil-fiscal.html') ||
    ruta.includes('/contrato-firma.html');

  if (esAdminRuta) {
    if (!ctx?.perfil) {
      window.location.href = `${base}autenticacion/iniciar-sesion.html`;
      return false;
    }
    if (!ctx.esAdmin) {
      window.location.href = `${base}errores/403.html`;
      return false;
    }
  }

  if (esProveedorRuta) {
    if (!ctx?.perfil) {
      window.location.href = `${base}autenticacion/iniciar-sesion.html?motivo=requiere_proveedor`;
      return false;
    }
    if (!ctx.esProveedor && !ctx.esAdmin) {
      window.location.href = `${base}errores/403.html`;
      return false;
    }
  }

  if (esCompradorPrivado && !ctx?.perfil) {
    window.location.href = `${base}autenticacion/iniciar-sesion.html`;
    return false;
  }

  return true;
}

async function actualizarContadoresHeader(ctx) {
  if (!ctx?.perfil) return;
  try {
    const [notifs, gruposCart, pedidosComp] = await Promise.all([
      adminNotifSvc.listarNotificaciones(ctx.perfil.id_usuario),
      ctx.empresa ? cartSvc.obtenerCarritoAgrupadoPorProveedor(ctx) : Promise.resolve([]),
      ctx.empresa && ctx.esComprador ? cotPedSvc.listarPedidos(ctx.empresa.id_empresa, 'comprador') : Promise.resolve([])
    ]);
    const idsNotifEnvio = new Set(
      (notifs || []).filter((n) => n.tipo_evento === 'envio_actualizado' && n.referencia_id).map((n) => n.referencia_id)
    );
    const enviosSinNotifDb = (pedidosComp || []).filter((p) => {
      const env = Array.isArray(p.envios) ? p.envios[0] : p.envios;
      return (env || ['en_preparacion', 'enviado', 'entregado'].includes(p.estado)) && !idsNotifEnvio.has(p.id_pedido);
    }).length;
    const noLeidas = notifs.filter((n) => !n.estado_lectura).length + enviosSinNotifDb;
    const totalItems = gruposCart.reduce((acc, g) => acc + g.items.reduce((s, i) => s + i.cantidad, 0), 0);

    const cNotif = document.getElementById('contador-notificaciones');
    const cCart = document.getElementById('contador-carrito');
    if (cNotif) cNotif.textContent = String(noLeidas);
    if (cCart) {
      cCart.textContent = String(totalItems);
      cCart.style.display = totalItems > 0 ? 'inline-flex' : 'none';
    }
  } catch (err) {
    console.warn('[Trimexi] Contadores:', err.message);
  }
}

async function inicializarEncabezadoAutenticado(ctx) {
  const accionesVisitante = document.getElementById('acciones-visitante');
  const accionesAuth = document.getElementById('acciones-autenticado');
  const nombreEl = document.getElementById('nombre-usuario');

  // Filtrar barra de navegación superior estrictamente por rol del usuario
  document.querySelectorAll('[data-nav-rol]').forEach((li) => {
    const rolReq = li.getAttribute('data-nav-rol');
    const visible = Boolean(ctx?.perfil && ctx.roles.includes(rolReq));
    li.style.display = visible ? '' : 'none';
  });

  if (ctx?.perfil) {
    if (accionesVisitante) accionesVisitante.style.display = 'none';
    if (accionesAuth) accionesAuth.style.display = 'flex';
    if (nombreEl) nombreEl.textContent = ctx.perfil.nombre;

    document.querySelectorAll('[data-rol]').forEach((el) => {
      if (el.id === 'trimexi-sidebar') return;
      const rolReq = el.getAttribute('data-rol');
      el.style.display = ctx.roles.includes(rolReq) ? '' : 'none';
    });

    await actualizarContadoresHeader(ctx);
  } else {
    if (accionesVisitante) accionesVisitante.style.display = 'flex';
    if (accionesAuth) accionesAuth.style.display = 'none';
  }

  document.getElementById('boton-cerrar-sesion')?.addEventListener('click', async (e) => {
    e.preventDefault();
    try {
      await authSvc.cerrarSesion();
      const base = window.location.pathname.includes('/paginas/') ? '../../' : '';
      window.location.href = `${base}index.html`;
    } catch (err) {
      mostrarAviso(err.message, 'error');
    }
  });
}

// --- M1 ---
function vincularModuloM1(ctx) {
  const formLogin = document.getElementById('form-login');
  if (formLogin) {
    if (new URLSearchParams(window.location.search).get('motivo') === 'requiere_proveedor') {
      mostrarAviso('Inicia sesión con una cuenta de Proveedor verificado para publicar productos.', 'advertencia');
    }
    formLogin.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!validarFormularioDOM(formLogin)) return;
      if (!isSupabaseConfigured) {
        mostrarAviso('Falta configurar .env.local (VITE_SUPABASE_URL y VITE_SUPABASE_PUBLISHABLE_KEY).', 'error');
        return;
      }
      const fd = new FormData(formLogin);
      try {
        const correo = validarCorreo(fd.get('correo'), 'Correo electrónico corporativo', { max: 50 });
        const password = validarPassword(fd.get('password'), { min: 6, max: 72 });
        const nuevoCtx = await authSvc.iniciarSesion(correo, password);
        if (!nuevoCtx?.perfil) {
          mostrarAviso('Sesión iniciada, pero falta completar tu perfil empresarial.', 'advertencia');
          return;
        }
        mostrarAviso(`Bienvenido, ${nuevoCtx.perfil.nombre}.`, 'exito');
        setTimeout(() => {
          if (nuevoCtx.esAdmin) window.location.href = '../administracion/panel-admin.html';
          else if (nuevoCtx.esProveedor && !nuevoCtx.esComprador) window.location.href = '../proveedor/panel-proveedor.html';
          else window.location.href = '../comprador/panel-comprador.html';
        }, 400);
      } catch (err) {
        mostrarAviso(`Error al iniciar sesión: ${err.message}`, 'error');
      }
    });
  }

  let terminoVigenteRegistro = null;
  const lblTermReg = document.getElementById('reg-terminos-version');
  if (lblTermReg) {
    terminosSvc
      .obtenerTerminoVigente('terminos_generales')
      .then((t) => {
        terminoVigenteRegistro = t;
        if (t?.version) lblTermReg.textContent = t.version;
      })
      .catch(() => {});
  }

  document.getElementById('form-registro-empresa')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const chkTerminos = document.getElementById('reg-acepta-terminos');
    const chkPrivacidad = document.getElementById('reg-conoce-privacidad');
    if (chkTerminos && !chkTerminos.checked) {
      mostrarAviso('Debes marcar la casilla obligatoria aceptando los Términos y Condiciones vigentes.', 'advertencia');
      chkTerminos.focus();
      return;
    }
    if (chkPrivacidad && !chkPrivacidad.checked) {
      mostrarAviso('Debes confirmar el conocimiento del Aviso de Privacidad independiente.', 'advertencia');
      chkPrivacidad.focus();
      return;
    }
    if (!validarFormularioDOM(e.target)) return;
    const fd = new FormData(e.target);
    const archivos = Array.from(document.getElementById('reg-documentos')?.files || []);
    try {
      const datosValidados = validarRegistroEmpresaCampos(Object.fromEntries(fd.entries()));
      archivos.forEach(validarDocumentoPrivado);
      const res = await authSvc.registrarEmpresaYUsuario(
        {
          ...datosValidados,
          acepta_terminos: true,
          termino_vigente: terminoVigenteRegistro
        },
        archivos
      );
      mostrarAviso(
        res.estado_verificacion === 'pendiente'
          ? 'Empresa registrada. Tu perfil de proveedor quedó Pendiente de verificación.'
          : 'Cuenta empresarial creada y activa.',
        'exito'
      );
      setTimeout(() => {
        window.location.href = '../comprador/panel-comprador.html';
      }, 1200);
    } catch (err) {
      mostrarAviso(`No se pudo completar el registro: ${err.message}`, 'error');
    }
  });

  document.getElementById('form-recuperar')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!validarFormularioDOM(e.target)) return;
    try {
      const correo = validarCorreo(new FormData(e.target).get('correo'), 'Correo electrónico registrado');
      await authSvc.solicitarRecuperacionPassword(correo);
      mostrarAviso('Enlace de recuperación solicitado a Supabase Auth.', 'exito');
    } catch (err) {
      mostrarAviso(err.message, 'error');
    }
  });

  const formPerfilCuenta = document.getElementById('form-perfil-cuenta');
  if (formPerfilCuenta) {
    if (ctx?.perfil) {
      const setVal = (name, val) => {
        const el = formPerfilCuenta.querySelector(`[name="${name}"]`);
        if (el && val !== undefined && val !== null) el.value = String(val);
      };
      setVal('nombre', ctx.perfil.nombre);
      setVal('correo', ctx.perfil.correo);
      setVal('telefono', normalizarTelefono10(ctx.perfil.telefono || ctx.empresa?.telefono || ''));
      const chkPromo = formPerfilCuenta.querySelector('[name="acepta_promociones"]');
      if (chkPromo) chkPromo.checked = Boolean(ctx.perfil.acepta_promociones);
      if (ctx.empresa) {
        setVal('razon_social', ctx.empresa.razon_social);
        setVal('nombre_comercial', ctx.empresa.nombre_comercial);
        setVal('rfc', ctx.empresa.rfc);
        setVal('empresa_telefono', normalizarTelefono10(ctx.empresa.telefono));
        setVal('ciudad', ctx.empresa.ciudad);
        setVal('estado', ctx.empresa.estado);
        setVal('direccion', ctx.empresa.direccion);
      }
    }
    formPerfilCuenta.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!validarFormularioDOM(formPerfilCuenta)) return;
      if (!ctx?.perfil) return;
      const fd = new FormData(formPerfilCuenta);
      try {
        const validado = validarPerfilCuentaCampos(
          {
            nombre: fd.get('nombre'),
            telefono: fd.get('telefono'),
            acepta_promociones: fd.get('acepta_promociones') === 'on'
          },
          ctx.empresa
            ? {
                razon_social: fd.get('razon_social'),
                nombre_comercial: fd.get('nombre_comercial'),
                telefono: fd.get('empresa_telefono') || fd.get('telefono'),
                direccion: fd.get('direccion'),
                ciudad: fd.get('ciudad'),
                estado: fd.get('estado')
              }
            : null
        );
        await authSvc.actualizarPerfilCuenta(ctx, validado.usuario, validado.empresa);
        mostrarAviso('Perfil actualizado en Supabase.', 'exito');
      } catch (err) {
        mostrarAviso(err.message, 'error');
      }
    });
  }

  const formPerfilProv = document.getElementById('form-perfil-proveedor');
  if (formPerfilProv) {
    if (ctx?.empresa) {
      const setVal = (name, val) => {
        const el = formPerfilProv.querySelector(`[name="${name}"]`);
        if (el && val !== undefined && val !== null) el.value = String(val);
      };
      setVal('razon_social', ctx.empresa.razon_social);
      setVal('nombre_comercial', ctx.empresa.nombre_comercial);
      setVal('rfc', ctx.empresa.rfc);
      setVal('telefono', normalizarTelefono10(ctx.empresa.telefono));
      setVal('ciudad', ctx.empresa.ciudad);
      setVal('estado', ctx.empresa.estado);
      setVal('direccion', ctx.empresa.direccion);
      setVal('descripcion', ctx.empresa.descripcion || '');
    }
    formPerfilProv.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!validarFormularioDOM(formPerfilProv)) return;
      if (!ctx?.empresa) return;
      const fd = new FormData(formPerfilProv);
      try {
        const validado = validarPerfilCuentaCampos(
          {
            nombre: ctx.perfil?.nombre || fd.get('nombre_comercial'),
            telefono: fd.get('telefono'),
            acepta_promociones: ctx.perfil?.acepta_promociones ?? true
          },
          {
            razon_social: fd.get('razon_social'),
            nombre_comercial: fd.get('nombre_comercial'),
            telefono: fd.get('telefono'),
            direccion: fd.get('direccion'),
            ciudad: fd.get('ciudad'),
            estado: fd.get('estado'),
            descripcion: fd.get('descripcion')
          }
        );
        await authSvc.actualizarPerfilCuenta(ctx, null, validado.empresa);
        mostrarAviso('Perfil comercial del proveedor actualizado en Supabase.', 'exito');
      } catch (err) {
        mostrarAviso(err.message, 'error');
      }
    });
  }
}

// --- M2 y M3 ---
async function vincularModulosM2yM3(ctx) {
  const formFiltros = document.getElementById('form-filtros-b2b');
  const gridResultados = document.getElementById('grid-resultados-catalogo');

  async function cargarResultados(pagina = 1) {
    if (!gridResultados || !isSupabaseConfigured) return;
    const params = new URLSearchParams(window.location.search);
    const fd = formFiltros ? new FormData(formFiltros) : new FormData();
    const orden = document.getElementById('orden-catalogo')?.value || 'relevancia';
    try {
      const res = await catSvc.buscarCatalogo({
        q: params.get('q') || '',
        categoria: fd.get('categoria') || params.get('categoria') || '',
        precioMin: fd.get('precio_min'),
        precioMax: fd.get('precio_max'),
        moqMax: fd.get('moq_max'),
        estado: fd.get('estado') || '',
        proveedor: fd.get('proveedor') || '',
        soloDisponibles: fd.get('solo_disponibles') !== null,
        orden,
        pagina
      });

      if (!res.items.length) {
        gridResultados.innerHTML =
          '<div class="alerta alerta--advertencia">No hay productos activos que coincidan con tus filtros.</div>';
        return;
      }

      gridResultados.innerHTML = res.items
        .map((p) => {
          const imgs = obtenerImagenesProducto(p.imagenes);
          const urlDetalle = `../catalogo/producto.html?id=${encodeURIComponent(p.id_producto)}`;
          return `
        <article class="producto-tarjeta" data-href="${urlDetalle}">
          <a href="${urlDetalle}" class="producto-tarjeta__enlace">
            <div class="producto-tarjeta__imagen-contenedor">
              <img src="${escaparHtml(imgs[0])}" alt="${escaparHtml(p.nombre)}" class="producto-tarjeta__imagen" loading="lazy" onerror="this.onerror=null;this.src='${PLACEHOLDER_PRODUCTO}';">
            </div>
            <div class="producto-tarjeta__info">
              <span class="estado-pill estado-pill--exito">Proveedor verificado</span>
              <h3 class="producto-tarjeta__nombre">${escaparHtml(p.nombre)}</h3>
              <p class="producto-tarjeta__precio-rango">${mxn(p.precio_minimo)} – ${mxn(p.precio_maximo)} / ${escaparHtml(p.unidad_medida)}</p>
              <p class="producto-tarjeta__minimo">MOQ: <strong>${p.cantidad_minima}</strong> · Stock: <strong>${p.stock_disponible}</strong></p>
              <p class="producto-tarjeta__proveedor">${escaparHtml(p.empresa.nombre_comercial)} · ${escaparHtml(p.empresa.ciudad)}, ${escaparHtml(p.empresa.estado)}</p>
            </div>
          </a>
          <div class="producto-tarjeta__acciones">
            <a href="${urlDetalle}" class="boton boton--primario boton--pequeno">Ver ficha y volumen</a>
            <a href="../cotizaciones-pedidos/solicitar-cotizacion.html?producto=${encodeURIComponent(p.id_producto)}" class="boton boton--borde boton--pequeno">Cotizar</a>
          </div>
        </article>`;
        })
        .join('');

      gridResultados.querySelectorAll('.producto-tarjeta[data-href]').forEach((card) => {
        card.addEventListener('click', (e) => {
          if (e.target.closest('a, button')) return;
          window.location.href = card.dataset.href;
        });
      });
    } catch (err) {
      mostrarAviso(`Error consultando catálogo: ${err.message}`, 'error');
    }
  }

  if (formFiltros) {
    formFiltros.addEventListener('submit', (e) => {
      e.preventDefault();
      cargarResultados(1);
    });
    document.getElementById('orden-catalogo')?.addEventListener('change', () => cargarResultados(1));
    await cargarResultados(1);
  }

  // Catálogo destacado en inicio (index.html)
  const gridInicio = document.getElementById('grid-productos');
  if (gridInicio && isSupabaseConfigured) {
    gridInicio.dataset.origen = 'supabase';
    try {
      const resInicio = await catSvc.buscarCatalogo({ porPagina: 8 });
      if (!resInicio.items.length) {
        gridInicio.innerHTML =
          '<div class="alerta alerta--info">No hay otros productos activos disponibles en el catálogo por el momento.</div>';
      } else {
        gridInicio.innerHTML = resInicio.items
          .map((p) => {
            const imgs = obtenerImagenesProducto(p.imagenes).map((u) =>
              u.startsWith('../../') ? u.slice(6) : u
            );
            const placeholderInicio = 'imagenes/productos/placeholder-producto.svg';
            const urlDetalle = `paginas/catalogo/producto.html?id=${encodeURIComponent(p.id_producto)}`;
            return `
          <article class="producto-tarjeta" data-producto-id="${escaparHtml(p.id_producto)}">
            <a href="${urlDetalle}" class="producto-tarjeta__enlace">
              <div class="producto-tarjeta__imagen-contenedor">
                <img src="${escaparHtml(imgs[0])}" alt="${escaparHtml(p.nombre)}" class="producto-tarjeta__imagen" loading="lazy" onerror="this.onerror=null;this.src='${placeholderInicio}';">
              </div>
              <div class="producto-tarjeta__info">
                <h3 class="producto-tarjeta__nombre">${escaparHtml(p.nombre)}</h3>
                <div class="producto-tarjeta__precios">
                  <span class="producto-tarjeta__precio-rango">${mxn(p.precio_minimo)} – ${mxn(p.precio_maximo)} / ${escaparHtml(p.unidad_medida)}</span>
                  <span class="producto-tarjeta__precio-nota">Precio varía según volumen</span>
                </div>
                <div class="producto-tarjeta__minimo">📦 Pedido mínimo: <strong>${p.cantidad_minima} ${escaparHtml(p.unidad_medida)}</strong></div>
                <div class="producto-tarjeta__proveedor">
                  <span class="proveedor-nombre">${escaparHtml(p.empresa?.nombre_comercial || 'Proveedor verificado')}</span>
                  <span class="proveedor-verificado" title="Proveedor verificado">✅</span>
                </div>
                <div class="producto-tarjeta__ubicacion">📍 ${escaparHtml(p.empresa?.ciudad || '')}${p.empresa?.estado ? `, ${escaparHtml(p.empresa.estado)}` : ''}</div>
              </div>
            </a>
            <div class="producto-tarjeta__acciones">
              <a href="paginas/cotizaciones-pedidos/solicitar-cotizacion.html?producto=${encodeURIComponent(p.id_producto)}" class="boton boton--primario boton--pequeno">Solicitar Cotización</a>
              <a href="${urlDetalle}" class="boton boton--icono" title="Ver producto" aria-label="Ver producto">🛒</a>
            </div>
          </article>`;
          })
          .join('');
      }
    } catch (err) {
      console.warn('[Trimexi] Catálogo inicio:', err.message);
    }
  }

  // Detalle producto
  const formCompraProd = document.getElementById('form-compra-producto');
  if (formCompraProd) {
    const idProd = new URLSearchParams(window.location.search).get('id') || '60000000-0000-0000-0000-000000000001';
    if (isSupabaseConfigured) {
      try {
        const prod = await catSvc.obtenerDetalleProducto(idProd);
        const inv = Array.isArray(prod.inventario) ? prod.inventario[0] : prod.inventario;
        const stock = inv?.existencias_disponibles ?? 0;
        const unidad = prod.unidad_medida || 'unidad';

        const nombreEl = document.getElementById('detalle-producto-nombre');
        const descEl = document.getElementById('detalle-producto-descripcion');
        const stockEl = document.getElementById('detalle-producto-stock');
        const provInfoEl = document.getElementById('detalle-proveedor-info');
        const imgPrincipalEl = document.getElementById('galeria-producto-principal');
        const miniaturasEl = document.getElementById('galeria-producto-miniaturas');
        const selectVarEl = document.getElementById('select-variante');
        const labelCantEl = document.getElementById('label-cantidad');
        const cantInput = document.getElementById('input-cantidad');
        const tbodyVol = document.getElementById('tabla-precios-volumen');
        const btnCotizarEl = document.getElementById('btn-solicitar-cotizacion-prod');

        if (nombreEl) nombreEl.textContent = prod.nombre;
        document.title = `${prod.nombre} — Trimexi.com`;
        if (descEl) descEl.textContent = prod.descripcion || 'Sin descripción registrada.';

        if (stockEl) {
          const activo = prod.estado_publicacion === 'activo';
          stockEl.className = `estado-pill ${activo && stock > 0 ? 'estado-pill--exito' : 'estado-pill--advertencia'}`;
          stockEl.textContent = `${activo ? 'Activo' : prod.estado_publicacion} · Stock disponible: ${stock} ${unidad}s`;
        }

        if (provInfoEl && prod.empresa) {
          provInfoEl.innerHTML = `<a href="perfil-proveedor.html?id=${encodeURIComponent(prod.empresa.id_empresa)}">${escaparHtml(prod.empresa.nombre_comercial)}</a> (${escaparHtml(prod.empresa.ciudad)}, ${escaparHtml(prod.empresa.estado)}). <a href="../notificaciones/mensajes.html?producto=${encodeURIComponent(prod.id_producto)}" style="margin-left:0.5rem;">Enviar consulta comercial</a>`;
        }

        const imgs = obtenerImagenesProducto(prod.imagenes);
        if (imgPrincipalEl) {
          imgPrincipalEl.src = imgs[0];
          imgPrincipalEl.alt = prod.nombre;
          imgPrincipalEl.onerror = () => {
            imgPrincipalEl.onerror = null;
            imgPrincipalEl.src = PLACEHOLDER_PRODUCTO;
          };
        }
        if (miniaturasEl) {
          miniaturasEl.innerHTML =
            imgs.length > 1
              ? imgs
                  .map(
                    (url, idx) =>
                      `<button type="button" class="galeria-miniatura ${idx === 0 ? 'galeria-miniatura--activa' : ''}" data-img-url="${escaparHtml(url)}" aria-label="Ver imagen ${idx + 1}"><img src="${escaparHtml(url)}" alt="${escaparHtml(prod.nombre)} ${idx + 1}" onerror="this.onerror=null;this.src='${PLACEHOLDER_PRODUCTO}';"></button>`
                  )
                  .join('')
              : '';
          miniaturasEl.querySelectorAll('.galeria-miniatura').forEach((btn) => {
            btn.addEventListener('click', () => {
              if (imgPrincipalEl) imgPrincipalEl.src = btn.dataset.imgUrl;
              miniaturasEl.querySelectorAll('.galeria-miniatura').forEach((b) => b.classList.remove('galeria-miniatura--activa'));
              btn.classList.add('galeria-miniatura--activa');
            });
          });
        }

        if (selectVarEl) {
          let vars = prod.variantes;
          if (typeof vars === 'string') {
            try {
              vars = JSON.parse(vars);
            } catch {
              vars = [];
            }
          }
          if (Array.isArray(vars) && vars.length > 0) {
            selectVarEl.innerHTML = vars
              .map((v, i) => {
                const nombre = typeof v === 'string' ? v : v?.nombre || v?.sku || `Opción ${i + 1}`;
                const sku = typeof v === 'object' && v?.sku ? v.sku : nombre;
                const etiqueta =
                  typeof v === 'object' && v?.sku && v?.nombre && v.sku !== v.nombre
                    ? `${v.nombre} (${v.sku})`
                    : nombre;
                return `<option value="${escaparHtml(sku)}">${escaparHtml(etiqueta)}</option>`;
              })
              .join('');
          } else {
            selectVarEl.innerHTML = '<option value="">Estándar / Única presentación</option>';
          }
        }

        if (labelCantEl) {
          labelCantEl.textContent = `Cantidad (mín. ${prod.cantidad_minima} ${unidad}s)`;
        }
        if (cantInput) {
          cantInput.min = String(prod.cantidad_minima);
          cantInput.max = String(stock);
          cantInput.value = String(prod.cantidad_minima);
        }
        if (btnCotizarEl) {
          btnCotizarEl.href = `../cotizaciones-pedidos/solicitar-cotizacion.html?producto=${encodeURIComponent(prod.id_producto)}`;
        }

        if (tbodyVol) {
          if (prod.precio_volumen?.length) {
            const tramos = [...prod.precio_volumen].sort((a, b) => a.cantidad_minima - b.cantidad_minima);
            tbodyVol.innerHTML = tramos
              .map(
                (t) =>
                  `<tr><td>${t.cantidad_minima} ${t.cantidad_maxima ? `a ${t.cantidad_maxima}` : 'o más'} ${escaparHtml(unidad)}s</td><td class="texto-derecha"><strong>${mxn(t.precio_unitario)}</strong></td><td>${escaparHtml(t.observacion || 'Precio por volumen')}</td></tr>`
              )
              .join('');
          } else {
            tbodyVol.innerHTML = '<tr><td colspan="3">Sin tramos de precio configurados.</td></tr>';
          }
        }
      } catch (err) {
        console.warn('[Trimexi] Detalle:', err.message);
        mostrarAviso(`No se pudo cargar la ficha del producto: ${err.message}`, 'error');
      }
    }

    formCompraProd.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!validarFormularioDOM(formCompraProd)) return;
      if (!ctx?.perfil) {
        mostrarAviso('Debes iniciar sesión como empresa compradora para agregar productos al carrito.', 'advertencia');
        setTimeout(() => {
          window.location.href = '../autenticacion/iniciar-sesion.html';
        }, 1200);
        return;
      }
      if (!ctx.esComprador) {
        mostrarAviso('Tu cuenta no tiene rol de Comprador.', 'advertencia');
        return;
      }
      const fd = new FormData(formCompraProd);
      try {
        const cantInput = document.getElementById('input-cantidad');
        const minCant = Number(cantInput?.min || 1);
        const maxCant = cantInput?.max ? Number(cantInput.max) : 2147483647;
        const cantidadValidada = validarEntero(fd.get('cantidad'), 'Cantidad', { min: minCant, max: maxCant });
        await cartSvc.agregarAlCarrito(ctx, idProd, fd.get('variante'), cantidadValidada);
        await actualizarContadoresHeader(ctx);
        mostrarAviso('Producto agregado al carrito mayorista.', 'exito');
      } catch (err) {
        mostrarAviso(err.message, 'error');
      }
    });
  }

  // Publicar producto
  const formPublicar = document.getElementById('form-producto-mayorista');
  if (formPublicar) {
    if (ctx && !ctx.proveedorVerificado && !ctx.esAdmin) {
      formPublicar.innerHTML = `<div class="alerta alerta--error"><strong>Publicación bloqueada:</strong> Tu empresa está en estado <code>${escaparHtml(ctx.empresa?.estado_verificacion || 'pendiente')}</code>.</div>`;
    } else if (isSupabaseConfigured) {
      try {
        const cats = await catSvc.listarCategoriasActivas();
        const selectCat = formPublicar.querySelector('select[name="id_categoria"]');
        if (selectCat && cats.length) {
          selectCat.innerHTML = cats.map((c) => `<option value="${c.id_categoria}">${escaparHtml(c.nombre)}</option>`).join('');
        }
      } catch {}

      formPublicar.querySelector('input[name="variantes"]')?.addEventListener('input', (e) => {
        const preview = document.getElementById('preview-variantes-select');
        if (!preview) return;
        const lista = catSvc.normalizarVariantes(e.target.value);
        preview.innerHTML = lista.length
          ? lista
              .map((v) => {
                const label = v.sku && v.sku !== v.nombre ? `${v.nombre} (${v.sku})` : v.nombre;
                return `<option value="${escaparHtml(v.sku)}">${escaparHtml(label)}</option>`;
              })
              .join('')
          : '<option value="">Estándar / Única presentación</option>';
      });

      formPublicar.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (!validarFormularioDOM(formPublicar)) return;
        const fd = new FormData(formPublicar);
        const tramos = Array.from(document.querySelectorAll('#tbody-tramos-volumen tr')).map((tr) => {
          const inputs = tr.querySelectorAll('input');
          return {
            cantidad_minima: inputs[0]?.value,
            cantidad_maxima: inputs[1]?.value || null,
            precio_unitario: inputs[2]?.value,
            observacion: inputs[3]?.value || ''
          };
        });
        const archivos = Array.from(formPublicar.querySelector('input[type="file"]')?.files || []);
        try {
          const datosProd = validarProductoCampos(Object.fromEntries(fd.entries()), tramos);
          validarImagenesProducto(archivos);
          await catSvc.guardarProductoConTramos(ctx, datosProd, datosProd.tramos, archivos);
          mostrarAviso('Producto publicado en estado Pendiente de aprobación.', 'exito');
          formPublicar.reset();
          const previewVar = document.getElementById('preview-variantes-select');
          if (previewVar) previewVar.innerHTML = '<option value="">Estándar / Única presentación</option>';
        } catch (err) {
          mostrarAviso(`Error al publicar: ${err.message}`, 'error');
        }
      });
    }
  }
}

function obtenerContactoCompradorPedido(p) {
  const dir = p?.direccion_entrega_snapshot || {};
  const fisc = p?.datos_fiscales_snapshot || {};
  const nombre = p?.comprador_usuario?.nombre || dir.comprador_nombre || dir.destinatario || 'Comprador';
  const correo = p?.comprador_usuario?.correo || dir.comprador_correo || fisc.correo_facturacion || 'Sin correo registrado';
  const empresa = p?.compradora?.nombre_comercial || dir.comprador_empresa || fisc.razon_social || 'Empresa compradora';
  return { nombre, correo, empresa };
}

function formatearFechaSoloLocal(valor) {
  if (!valor) return '—';
  const str = String(valor).trim();
  const soloFecha = /^(\d{4})-(\d{2})-(\d{2})$/.exec(str);
  if (soloFecha) {
    return `${soloFecha[3]}/${soloFecha[2]}/${soloFecha[1]}`;
  }
  const d = new Date(str);
  if (Number.isNaN(d.getTime())) return str.slice(0, 10);
  return d.toLocaleDateString('es-MX', { year: 'numeric', month: '2-digit', day: '2-digit' });
}

function formatearFechaHoraLocal(valor) {
  if (!valor) return '—';
  const str = String(valor).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) return formatearFechaSoloLocal(str);
  const d = new Date(str);
  if (Number.isNaN(d.getTime())) return str;
  return d.toLocaleString('es-MX', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit'
  });
}

function obtenerResumenProductosPedido(p) {
  const detalles = Array.isArray(p?.detalles) ? p.detalles : [];
  if (!detalles.length) return 'Producto de tu pedido';
  const nombres = [...new Set(detalles.map((d) => String(d.nombre_producto_snapshot || '').trim()).filter(Boolean))];
  if (!nombres.length) return 'Producto de tu pedido';
  if (nombres.length <= 2) return nombres.join(', ');
  return `${nombres.slice(0, 2).join(', ')} (+${nombres.length - 2} más)`;
}

function obtenerDetalleProductosTexto(p) {
  const detalles = Array.isArray(p?.detalles) ? p.detalles : [];
  if (!detalles.length) return 'Productos confirmados en el pedido';
  return detalles
    .map((d) => {
      const varTxt = d.variante ? ` · ${d.variante}` : '';
      return `${d.nombre_producto_snapshot || 'Producto'} (${d.cantidad || 1} pzs${varTxt})`;
    })
    .join(', ');
}

function formatearTextoNotificacionSinFolio(texto, pedido) {
  const raw = String(texto || '').trim();
  if (!pedido) return raw;
  const prod = obtenerResumenProductosPedido(pedido);
  const folio = String(pedido.folio || '').trim();
  let res = raw;
  if (folio) {
    res = res.split(folio).join(prod);
  }
  res = res.replace(/\b(?:PED|TMX)-\d{4}-\d+\b/gi, prod);
  return res;
}

// --- M4 a M11: Carga en vivo de TODAS las tablas y botones ---
async function vincularVistasOperativasEnVivo(ctx) {
  const ruta = window.location.pathname;
  if (!ctx?.perfil) return;

  // M5: Carrito agrupado con checkboxes por producto, edición de cantidad y cupón
  const contCarrito = document.getElementById('contenedor-bloques-carrito');
  if (contCarrito && ctx.empresa) {
    const renderizarCarrito = async () => {
      try {
        const grupos = await cartSvc.obtenerCarritoAgrupadoPorProveedor(ctx);
        if (!grupos.length) {
          contCarrito.innerHTML =
            '<div class="alerta">Tu carrito está vacío. <a href="../busqueda/resultados-busqueda.html">Explorar catálogo B2B</a>.</div>';
          return;
        }

        contCarrito.innerHTML = grupos
          .map(
            (g, idx) => `
          <article class="bloque-proveedor" data-proveedor-id="${g.proveedor.id_empresa}">
            <div class="bloque-proveedor__cabecera">
              <div><strong>Proveedor: ${escaparHtml(g.proveedor.nombre_comercial)}</strong> <span class="estado-pill estado-pill--exito">Verificado</span></div>
              <span class="campo__ayuda">Pedido independiente #${idx + 1}</span>
            </div>
            <div class="bloque-proveedor__cuerpo">
              <div>
                ${g.items
                  .map((it) => {
                    const imgs = obtenerImagenesProducto(it.imagenes);
                    return `
                  <div class="carrito-item" data-item-id="${it.id_carrito_item}" data-subtotal="${it.subtotal}">
                    <input type="checkbox" class="carrito-item__check" data-item-id="${it.id_carrito_item}" checked aria-label="Seleccionar ${escaparHtml(it.nombre)}">
                    <div class="carrito-item__miniatura">
                      <img src="${escaparHtml(imgs[0])}" alt="${escaparHtml(it.nombre)}" style="width:100%;height:100%;object-fit:contain;" onerror="this.onerror=null;this.src='${PLACEHOLDER_PRODUCTO}';">
                    </div>
                    <div>
                      <strong>${escaparHtml(it.nombre)}</strong>
                      ${it.variante ? `<p class="campo__ayuda">Variante: ${escaparHtml(it.variante)}</p>` : ''}
                      <p class="campo__ayuda">MOQ: ${it.cantidad_minima} · Stock: ${it.stock_disponible} · Unitario: ${mxn(it.precio_unitario)}</p>
                      <div class="carrito-item__controles">
                        <label class="campo__etiqueta">Cantidad:</label>
                        <input type="number" class="carrito-item__cantidad" value="${it.cantidad}" min="${it.cantidad_minima}" max="${Math.max(it.stock_disponible, it.cantidad_minima)}" step="1" data-item-id="${it.id_carrito_item}">
                        <button type="button" class="boton boton--borde boton--pequeno" data-accion="eliminar-item-carrito" data-item-id="${it.id_carrito_item}">Eliminar</button>
                      </div>
                    </div>
                    <div class="texto-derecha"><strong>${mxn(it.subtotal)}</strong></div>
                  </div>`;
                  })
                  .join('')}
              </div>
              <div class="resumen-financiero" data-descuento="0" data-cupon="">
                <h3>Resumen del proveedor</h3>
                <div class="cupon-grupo">
                  <input type="text" class="campo__input" maxlength="60" placeholder="Código de cupón" name="codigo_cupon">
                  <button type="button" class="boton boton--borde boton--pequeno" data-accion="validar-cupon-carrito">Aplicar</button>
                </div>
                <div class="resumen-financiero__fila"><span>Subtotal seleccionados (<span data-resumen-conteo>${g.items.length}</span>)</span><span data-resumen-subtotal>${mxn(g.subtotal)}</span></div>
                <div class="resumen-financiero__fila"><span>Descuento promoción</span><span data-resumen-descuento>-$0.00</span></div>
                <div class="resumen-financiero__fila"><span>IVA (16%)</span><span data-resumen-iva>${mxn(g.iva)}</span></div>
                <div class="resumen-financiero__fila resumen-financiero__total"><span>Total estimado</span><span data-resumen-total>${mxn(g.total)}</span></div>
                <a href="confirmacion-pedido.html?proveedor=${encodeURIComponent(g.proveedor.id_empresa)}&items=${encodeURIComponent(g.items.map((i) => i.id_carrito_item).join(','))}" class="boton boton--primario" data-btn-confirmar-bloque style="width:100%;margin-top:0.5rem;">Continuar a confirmación</a>
              </div>
            </div>
          </article>`
          )
          .join('');

        const actualizarResumenBloque = (bloque) => {
          const provId = bloque.dataset.proveedorId;
          const resumen = bloque.querySelector('.resumen-financiero');
          const checks = Array.from(bloque.querySelectorAll('.carrito-item__check:checked'));
          const ids = checks.map((c) => c.dataset.itemId);
          let subtotal = 0;
          checks.forEach((c) => {
            const fila = c.closest('.carrito-item');
            subtotal += Number(fila?.dataset?.subtotal || 0);
          });
          subtotal = Math.round(subtotal * 100) / 100;
          const descuento = Math.min(Number(resumen?.dataset?.descuento || 0), Math.max(0, subtotal - 0.01));
          const baseIva = Math.max(0, subtotal - descuento);
          const iva = Math.round(baseIva * 0.16 * 100) / 100;
          const total = Math.round((baseIva + iva) * 100) / 100;

          const elCnt = resumen.querySelector('[data-resumen-conteo]');
          const elSub = resumen.querySelector('[data-resumen-subtotal]');
          const elDesc = resumen.querySelector('[data-resumen-descuento]');
          const elIva = resumen.querySelector('[data-resumen-iva]');
          const elTot = resumen.querySelector('[data-resumen-total]');
          const btnConf = resumen.querySelector('[data-btn-confirmar-bloque]');

          if (elCnt) elCnt.textContent = String(ids.length);
          if (elSub) elSub.textContent = mxn(subtotal);
          if (elDesc) elDesc.textContent = `-${mxn(descuento)}`;
          if (elIva) elIva.textContent = mxn(iva);
          if (elTot) elTot.textContent = mxn(total);

          if (btnConf) {
            if (ids.length === 0) {
              btnConf.setAttribute('aria-disabled', 'true');
              btnConf.style.opacity = '0.5';
              btnConf.style.pointerEvents = 'none';
              btnConf.href = '#';
            } else {
              btnConf.removeAttribute('aria-disabled');
              btnConf.style.opacity = '';
              btnConf.style.pointerEvents = '';
              const cupon = resumen.dataset.cupon || '';
              const qs = new URLSearchParams({ proveedor: provId, items: ids.join(',') });
              if (cupon) qs.set('cupon', cupon);
              btnConf.href = `confirmacion-pedido.html?${qs.toString()}`;
            }
          }
        };

        contCarrito.querySelectorAll('.carrito-item__check').forEach((chk) => {
          chk.addEventListener('change', () => {
            const bloque = chk.closest('.bloque-proveedor');
            if (bloque) actualizarResumenBloque(bloque);
          });
        });

        contCarrito.querySelectorAll('.carrito-item__cantidad').forEach((inp) => {
          inp.addEventListener('change', async () => {
            const min = Number(inp.min || 1);
            const max = Number(inp.max || 2147483647);
            const val = Number(inp.value);
            if (!Number.isInteger(val) || val < min || val > max) {
              mostrarAviso(`La cantidad debe ser un entero entre ${min} y ${max}.`, 'advertencia');
              inp.value = String(Math.min(Math.max(min, Math.round(val || min)), max));
            }
            try {
              await cartSvc.actualizarCantidadItem(inp.dataset.itemId, Number(inp.value));
              await actualizarContadoresHeader(ctx);
              await renderizarCarrito();
            } catch (err) {
              mostrarAviso(err.message, 'error');
            }
          });
        });

        contCarrito.querySelectorAll('[data-accion="validar-cupon-carrito"]').forEach((btn) => {
          btn.addEventListener('click', async () => {
            const bloque = btn.closest('.bloque-proveedor');
            const resumen = bloque?.querySelector('.resumen-financiero');
            const inputCupon = resumen?.querySelector('input[name="codigo_cupon"]');
            const codigo = inputCupon?.value?.trim() || '';
            if (!codigo) {
              mostrarAviso('Ingresa un código de cupón antes de aplicar.', 'advertencia');
              return;
            }
            const checks = Array.from(bloque.querySelectorAll('.carrito-item__check:checked'));
            const subSel = checks.reduce((s, c) => s + Number(c.closest('.carrito-item')?.dataset?.subtotal || 0), 0);
            try {
              const res = await promoSvc.validarCuponProveedor(bloque.dataset.proveedorId, codigo, subSel);
              resumen.dataset.descuento = String(res.descuento);
              resumen.dataset.cupon = codigo.toUpperCase();
              actualizarResumenBloque(bloque);
              mostrarAviso(`Cupón ${codigo.toUpperCase()} aplicado (-${mxn(res.descuento)}).`, 'exito');
            } catch (err) {
              resumen.dataset.descuento = '0';
              resumen.dataset.cupon = '';
              actualizarResumenBloque(bloque);
              mostrarAviso(err.message, 'error');
            }
          });
        });
      } catch (err) {
        mostrarAviso(err.message, 'error');
      }
    };

    await renderizarCarrito();
  }

  // M6: Mis pedidos (Comprador) — tabla real con botón directo "Pagar ahora"
  if (ruta.includes('/mis-pedidos.html') && ctx.empresa) {
    const tbody = document.querySelector('.tabla-comercial tbody');
    if (tbody) {
      try {
        const pedidos = await cotPedSvc.listarPedidos(ctx.empresa.id_empresa, 'comprador');
        tbody.innerHTML = pedidos.length
          ? pedidos
              .map(
                (p) => `
              <tr>
                <td class="texto-mono">${escaparHtml(p.folio)}</td>
                <td>${String(p.fecha_pedido).slice(0, 10)}</td>
                <td>${escaparHtml(p.proveedora?.nombre_comercial || '—')}</td>
                <td class="texto-derecha">${mxn(p.total)}</td>
                <td><span class="estado-pill ${p.estado === 'pendiente_pago' ? 'estado-pill--advertencia' : 'estado-pill--info'}">${escaparHtml(p.estado)}</span></td>
                <td class="tabla-comercial__acciones">
                  <a href="detalle-pedido.html?folio=${encodeURIComponent(p.folio)}" class="boton boton--borde boton--pequeno">Ver detalle</a>
                  <a href="../legal/contrato-firma.html?pedido=${encodeURIComponent(p.id_pedido)}" class="boton boton--borde boton--pequeno">Contrato / Firma</a>
                  ${p.estado === 'pendiente_pago' ? `<a href="../pagos/registrar-pago.html?pedido=${p.id_pedido}" class="boton boton--primario boton--pequeno">Pagar pedido</a>` : ''}
                  ${['enviado', 'entregado'].includes(p.estado) ? `<a href="../logistica/seguimiento-pedido.html?pedido=${p.id_pedido}" class="boton boton--secundario boton--pequeno">Seguimiento</a>` : ''}
                </td>
              </tr>`
              )
              .join('')
          : '<tr><td colspan="6">Aún no tienes pedidos registrados.</td></tr>';
      } catch (err) {
        mostrarAviso(err.message, 'error');
      }
    }
  }

  // M6: Pedidos recibidos (Proveedor) — identifica claramente empresa, persona y correo del comprador
  if (ruta.includes('/pedidos-recibidos.html') && ctx.empresa) {
    const tbody = document.getElementById('tbody-pedidos-recibidos') || document.querySelector('.tabla-comercial tbody');
    if (tbody) {
      try {
        const pedidos = await cotPedSvc.listarPedidos(ctx.empresa.id_empresa, 'proveedor');
        tbody.innerHTML = pedidos.length
          ? pedidos
              .map((p) => {
                const c = obtenerContactoCompradorPedido(p);
                return `
              <tr>
                <td class="texto-mono">${escaparHtml(p.folio)}</td>
                <td>
                  <strong>${escaparHtml(c.nombre)}</strong><br>
                  <span class="campo__ayuda texto-mono">${escaparHtml(c.correo)}</span><br>
                  <span class="campo__ayuda">${escaparHtml(c.empresa)}</span>
                </td>
                <td>${String(p.fecha_pedido).slice(0, 10)}</td>
                <td class="texto-derecha">${mxn(p.total)}</td>
                <td><span class="estado-pill ${p.estado === 'pendiente_pago' ? 'estado-pill--advertencia' : p.estado === 'pagado' || p.estado === 'en_preparacion' ? 'estado-pill--exito' : 'estado-pill--info'}">${escaparHtml(p.estado)}</span></td>
                <td class="tabla-comercial__acciones">
                  <a href="detalle-pedido.html?folio=${encodeURIComponent(p.folio)}" class="boton boton--borde boton--pequeno">Ver detalle</a>
                  <a href="../legal/contrato-firma.html?pedido=${encodeURIComponent(p.id_pedido)}" class="boton boton--borde boton--pequeno">Contrato / Firma</a>
                  ${p.estado === 'pendiente_pago' ? `<a href="../pagos/conciliacion-pagos.html?pedido=${encodeURIComponent(p.id_pedido)}" class="boton boton--primario boton--pequeno">Conciliar pago</a>` : ''}
                  ${['pagado', 'en_preparacion', 'enviado'].includes(p.estado) ? `<a href="../logistica/gestionar-envio.html?pedido=${encodeURIComponent(p.id_pedido)}" class="boton boton--secundario boton--pequeno">Preparar / Envío</a>` : ''}
                </td>
              </tr>`;
              })
              .join('')
          : '<tr><td colspan="6">Aún no has recibido pedidos.</td></tr>';
      } catch (err) {
        mostrarAviso(err.message, 'error');
      }
    }
  }

  // M7: Registrar pago — checkboxes excluyentes, tarjeta tokenizada, OTP comercial, 3DS2 y simulación SAT
  if (ruta.includes('/registrar-pago.html') && ctx.empresa) {
    const sel = document.getElementById('pago-pedido');
    const montoInput = document.getElementById('pago-monto');
    const metodoHidden = document.getElementById('pago-metodo');
    const checksMetodo = Array.from(document.querySelectorAll('.pago-metodo-check'));
    const secMp = document.getElementById('seccion-pasarela-mp');
    const secManual = document.getElementById('seccion-pago-manual');
    const inputRef = document.getElementById('pago-ref');
    const inputArch = document.getElementById('pago-archivo');
    const paramsUrl = new URLSearchParams(window.location.search);

    let pedidosPendientes = [];
    let tokenTarjeta = null;
    let otpAutorizado = null;
    let cooldownTimer = null;
    let estadoGatePago = {
      habilitado_para_pago: false,
      requiere_contrato: false,
      aceptacion_comercial_vigente: false
    };

    const evaluarYMostrarGateContrato = async (pedidoObj) => {
      const resumenEl = document.getElementById('pago-resumen-comercial');
      const gateEl = document.getElementById('caja-gate-contrato-firma');
      const badgeGate = document.getElementById('badge-gate-contrato');
      const chkCom = document.getElementById('pago-acepta-comercial');
      const btnAcep = document.getElementById('btn-registrar-aceptacion-comercial');
      const btnIrFirma = document.getElementById('btn-ir-firmar-contrato');
      const linkVerCtr = document.getElementById('link-pago-ver-contrato');
      const btnSubmitManual = secManual?.querySelector('button[type="submit"]');

      if (!pedidoObj) {
        estadoGatePago = { habilitado_para_pago: false };
        if (resumenEl) resumenEl.textContent = 'Sin pedidos pendientes de pago.';
        if (gateEl) gateEl.textContent = 'No hay pedido seleccionado.';
        return;
      }

      if (linkVerCtr) linkVerCtr.href = `../legal/contrato-firma.html?pedido=${encodeURIComponent(pedidoObj.id_pedido)}`;
      if (btnIrFirma) btnIrFirma.href = `../legal/contrato-firma.html?pedido=${encodeURIComponent(pedidoObj.id_pedido)}`;

      const prodLista = (pedidoObj.detalles || [])
        .map((d) => `${d.nombre_producto_snapshot || 'Producto'} (${d.cantidad || 1}${d.variante ? ` · ${d.variante}` : ''})`)
        .join(', ');
      const dir = pedidoObj.direccion_entrega_snapshot || {};
      const dirTxt = dir.calle_numero ? `${dir.calle_numero}, ${dir.ciudad || ''}, CP ${dir.codigo_postal || ''}` : 'Dirección registrada en pedido';

      if (resumenEl) {
        resumenEl.innerHTML = `
          <strong>Folio:</strong> <span class="texto-mono">${escaparHtml(pedidoObj.folio)}</span> ·
          <strong>Comprador:</strong> ${escaparHtml(ctx.empresa?.razon_social || ctx.empresa?.nombre_comercial || '')} ·
          <strong>Vendedor:</strong> ${escaparHtml(pedidoObj.proveedora?.razon_social || pedidoObj.proveedora?.nombre_comercial || '')}<br>
          <strong>Productos:</strong> ${escaparHtml(prodLista || 'Confirmados en pedido')}<br>
          <strong>Subtotal:</strong> ${mxn(pedidoObj.subtotal)} · <strong>Desc.:</strong> -${mxn(pedidoObj.descuento)} · <strong>Envío:</strong> ${mxn(pedidoObj.envio)} · <strong>IVA:</strong> ${mxn(pedidoObj.iva)} · <strong>Total: ${mxn(pedidoObj.total)} MXN</strong><br>
          <strong>Entrega:</strong> ${escaparHtml(dirTxt)}`;
      }

      try {
        estadoGatePago = await contratosSvc.evaluarRequisitoContratoPedido(ctx, pedidoObj);
      } catch {
        estadoGatePago = { habilitado_para_pago: false, requiere_contrato: false, aceptacion_comercial_vigente: false };
      }

      if (chkCom) {
        chkCom.checked = Boolean(estadoGatePago.aceptacion_comercial_vigente);
        chkCom.disabled = Boolean(estadoGatePago.aceptacion_comercial_vigente);
      }
      if (btnAcep) btnAcep.disabled = Boolean(estadoGatePago.aceptacion_comercial_vigente);

      if (gateEl && badgeGate) {
        if (estadoGatePago.habilitado_para_pago) {
          badgeGate.className = 'estado-pill estado-pill--exito';
          badgeGate.textContent = 'Listo para pagar';
          gateEl.className = 'alerta alerta--exito';
          gateEl.innerHTML = estadoGatePago.requiere_contrato
            ? `<strong>Aceptación comercial y firmas demostrativas completadas.</strong> Contrato (${escaparHtml(estadoGatePago.contrato?.folio_contrato || '')}) validado en modo demostrativo. El pago y el contrato conservan estados independientes.`
            : `<strong>Aceptación comercial registrada.</strong> Por política comercial (importe menor a ${mxn(estadoGatePago.monto_minimo_contrato)}), este pedido no requiere contrato con firma demostrativa y continúa por el flujo normal.`;
          if (btnIrFirma) btnIrFirma.style.display = 'none';
        } else if (!estadoGatePago.aceptacion_comercial_vigente) {
          badgeGate.className = 'estado-pill estado-pill--advertencia';
          badgeGate.textContent = 'Falta aceptación comercial';
          gateEl.className = 'alerta alerta--advertencia';
          gateEl.innerHTML = estadoGatePago.aceptacion_invalidada_por_cambio
            ? '<strong>Aceptación previa invalidada:</strong> El pedido o su importe cambió. Revisa los importes y registra una nueva aceptación comercial antes de pagar.'
            : `Revisa las condiciones de este pedido, marca la casilla de aceptación comercial y pulsa <strong>Registrar aceptación comercial</strong>.${estadoGatePago.requiere_contrato ? ` Además, como el total es igual o mayor a ${mxn(estadoGatePago.monto_minimo_contrato)}, requerirá contrato PDF y firma demostrativa.` : ''}`;
          if (btnIrFirma) btnIrFirma.style.display = estadoGatePago.requiere_contrato ? 'inline-flex' : 'none';
        } else {
          const faltaSoloVendedor =
            estadoGatePago.firmado_comprador &&
            estadoGatePago.requiere_doble_firma &&
            !estadoGatePago.firmado_vendedor;
          badgeGate.className = 'estado-pill estado-pill--advertencia';
          badgeGate.textContent = faltaSoloVendedor ? 'Falta firma del vendedor' : 'Pendiente de firma';
          gateEl.className = 'alerta alerta--advertencia';
          gateEl.innerHTML = faltaSoloVendedor
            ? `<strong>Tu firma como Comprador ya está validada (✓), pero la política comercial exige doble firma:</strong> falta que la empresa vendedora (<strong>${escaparHtml(pedidoObj.proveedora?.nombre_comercial || 'Proveedor')}</strong>) firme este contrato desde <em>Pedidos Recibidos → Contrato / Firma</em>. (Si el Administrador cambia la política a <em>Solo Comprador</em> en <em>Gestión de Términos</em>, podrás pagar de inmediato.)`
            : `<strong>Contrato y firma demostrativa requeridos (política comercial ≥ ${mxn(estadoGatePago.monto_minimo_contrato)}):</strong> Comprador ${estadoGatePago.firmado_comprador ? '✓ firmó' : '✗ pendiente'}${estadoGatePago.requiere_doble_firma ? ` · Vendedor ${estadoGatePago.firmado_vendedor ? '✓ firmó' : '✗ pendiente'}` : ''}. No puedes continuar al pago hasta completar las firmas obligatorias.`;
          if (btnIrFirma) btnIrFirma.style.display = 'inline-flex';
        }
      }

      if (btnSubmitManual) btnSubmitManual.disabled = !estadoGatePago.habilitado_para_pago;
    };

    document.getElementById('btn-registrar-aceptacion-comercial')?.addEventListener('click', async () => {
      const idPedido = sel?.value;
      const pedidoObj = pedidosPendientes.find((p) => p.id_pedido === idPedido);
      const chkCom = document.getElementById('pago-acepta-comercial');
      if (!pedidoObj) return;
      if (!chkCom?.checked) {
        mostrarAviso('Marca primero la casilla confirmando los productos, importes y condiciones comerciales del pedido.', 'advertencia');
        return;
      }
      try {
        const hashOp = await construirHashOperacionPedido(pedidoObj);
        await terminosSvc.registrarAceptacionTerminos(ctx, {
          tipo_aceptacion: 'comercial_pedido',
          id_pedido: pedidoObj.id_pedido,
          hash_operacion_pedido: hashOp,
          texto_declaracion: TEXTO_DECLARACION_COMERCIAL
        });
        await evaluarYMostrarGateContrato(pedidoObj);
        mostrarAviso('Aceptación comercial vinculada al pedido y su importe exacto.', 'exito');
      } catch (err) {
        mostrarAviso(err.message, 'error');
      }
    });

    window._trimexiVerificarGatePagoActual = () => {
      if (!estadoGatePago.habilitado_para_pago) {
        const msg = !estadoGatePago.aceptacion_comercial_vigente
          ? 'Debes revisar y registrar primero la aceptación comercial de este pedido antes de pagar.'
          : estadoGatePago.firmado_comprador && estadoGatePago.requiere_doble_firma && !estadoGatePago.firmado_vendedor
            ? 'Tu firma de Comprador ya está validada, pero la política actual exige doble firma: falta la firma de la Empresa Vendedora (o configurar "Solo Comprador" en Gestión de Términos).'
            : 'Este pedido requiere completar las firmas obligatorias del contrato demostrativo antes de continuar al pago.';
        throw new Error(msg);
      }
    };

    const alternarSeccionesPago = () => {
      const metodoActual = metodoHidden?.value || 'pasarela_externa';
      const esPasarela = metodoActual === 'pasarela_externa';
      if (secMp) secMp.style.display = esPasarela ? 'block' : 'none';
      if (secManual) secManual.style.display = esPasarela ? 'none' : 'block';
      if (inputRef) inputRef.required = !esPasarela;
      if (inputArch) inputArch.required = !esPasarela;
    };

    checksMetodo.forEach((chk) => {
      chk.addEventListener('change', () => {
        if (!chk.checked) {
          // Mantener siempre una opción seleccionada
          const otroMarcado = checksMetodo.some((c) => c !== chk && c.checked);
          if (!otroMarcado) chk.checked = true;
        } else {
          checksMetodo.forEach((c) => {
            if (c !== chk) c.checked = false;
          });
        }
        const activo = checksMetodo.find((c) => c.checked);
        if (metodoHidden && activo) metodoHidden.value = activo.value;
        alternarSeccionesPago();
      });
    });
    alternarSeccionesPago();

    const resetearFlujoPasarela = () => {
      tokenTarjeta = null;
      otpAutorizado = null;
      const bTar = document.getElementById('badge-tarjeta-estado');
      const bOtp = document.getElementById('badge-otp-estado');
      const b3ds = document.getElementById('badge-3ds-estado');
      const boxOtp = document.getElementById('bloque-autorizacion-otp');
      const box3ds = document.getElementById('bloque-confirmacion-3ds');
      const btnPagar = document.getElementById('btn-pagar-pasarela');
      const avisoOtp = document.getElementById('otp-aviso-envio');
      if (bTar) {
        bTar.className = 'estado-pill estado-pill--info';
        bTar.textContent = 'Pendiente';
      }
      if (bOtp) {
        bOtp.className = 'estado-pill estado-pill--advertencia';
        bOtp.textContent = 'Bloqueado';
      }
      if (b3ds) {
        b3ds.className = 'estado-pill estado-pill--neutro';
        b3ds.textContent = 'En espera de autorización';
      }
      boxOtp?.classList.add('paso-pago-caja--bloqueado');
      box3ds?.classList.add('paso-pago-caja--bloqueado');
      if (btnPagar) btnPagar.disabled = true;
      if (avisoOtp) avisoOtp.style.display = 'none';
      const inpCod = document.getElementById('pago-otp-codigo');
      if (inpCod) {
        inpCod.value = '';
        inpCod.disabled = false;
      }
      const btnVerif = document.getElementById('btn-verificar-otp');
      if (btnVerif) btnVerif.disabled = false;
    };

    // Si regresa desde la pasarela, consultar SIEMPRE el estado real en el backend (nunca confiar en la URL)
    if (paramsUrl.get('retorno_pasarela') === '1' && paramsUrl.get('pedido')) {
      const bannerRetorno = document.getElementById('banner-retorno-pasarela');
      if (bannerRetorno) {
        bannerRetorno.style.display = 'block';
        bannerRetorno.className = 'alerta';
        bannerRetorno.textContent = 'Verificando estado real de la transacción en el servidor…';
        try {
          const estadoReal = await opsSvc.consultarEstadoPagoServidor(paramsUrl.get('pedido'));
          const estPago = estadoReal?.ultimo_pago?.estado || 'pendiente';
          const estPed = estadoReal?.pedido?.estado || 'pendiente_pago';
          bannerRetorno.className = estPago === 'confirmado' ? 'alerta alerta--exito' : estPago === 'rechazado' ? 'alerta alerta--error' : 'alerta alerta--advertencia';
          bannerRetorno.innerHTML = `<strong>Estado real verificado en servidor (Pedido ${escaparHtml(estadoReal?.pedido?.folio || '')}):</strong> Pago <strong>${escaparHtml(estPago)}</strong> · Pedido <strong>${escaparHtml(estPed)}</strong>. <span class="campo__ayuda">Los parámetros de la URL de retorno nunca aprueban un pago; la confirmación depende del Webhook HMAC-SHA256 y la API oficial.</span>`;
        } catch (err) {
          bannerRetorno.className = 'alerta alerta--advertencia';
          bannerRetorno.textContent = `No se pudo verificar automáticamente el estado del pago: ${err.message}`;
        }
      }
    }

    if (sel) {
      try {
        pedidosPendientes = await cotPedSvc.listarPedidos(ctx.empresa.id_empresa, 'comprador', 'pendiente_pago');
        if (pedidosPendientes.length) {
          const pedidoUrl = paramsUrl.get('pedido');
          sel.innerHTML = pedidosPendientes
            .map(
              (p) =>
                `<option value="${p.id_pedido}" data-monto="${p.total}" ${p.id_pedido === pedidoUrl ? 'selected' : ''}>${escaparHtml(p.folio)} — ${escaparHtml(p.proveedora?.nombre_comercial || '')} (${mxn(p.total)})</option>`
            )
            .join('');
          const actualizarMonto = async () => {
            const opt = sel.options[sel.selectedIndex];
            if (montoInput && opt?.dataset?.monto) montoInput.value = Number(opt.dataset.monto).toFixed(2);
            const textoOpt = opt?.textContent || '';
            const folio = textoOpt.split('—')[0]?.trim();
            const benef = textoOpt.split('—')[1]?.split('(')[0]?.trim();
            const elBenef = document.getElementById('banco-beneficiario');
            const elConc = document.getElementById('banco-concepto');
            if (elBenef && benef) elBenef.textContent = benef;
            if (elConc && folio) elConc.textContent = `Pago pedido ${folio}`;
            resetearFlujoPasarela();
            const pedObj = pedidosPendientes.find((p) => p.id_pedido === sel.value) || null;
            await evaluarYMostrarGateContrato(pedObj);
          };
          sel.addEventListener('change', actualizarMonto);
          await actualizarMonto();
        } else {
          sel.innerHTML = '<option value="">No tienes pedidos pendientes de pago</option>';
          if (montoInput) montoInput.value = '';
        }
      } catch (err) {
        mostrarAviso(err.message, 'error');
      }
    }

    // Formateo en vivo de campos de tarjeta (sin guardar en BD)
    const inpCardNum = document.getElementById('tarjeta-numero');
    const inpCardExp = document.getElementById('tarjeta-exp');
    const inpCardCvv = document.getElementById('tarjeta-cvv');
    const lblMarca = document.getElementById('tarjeta-marca-ayuda');
    inpCardNum?.addEventListener('input', () => {
      const dig = inpCardNum.value.replace(/\D/g, '').slice(0, 19);
      inpCardNum.value = dig.replace(/(\d{4})(?=\d)/g, '$1 ');
      if (lblMarca) {
        const m = /^4/.test(dig) ? 'Visa' : /^(5[1-5]|2[2-7])/.test(dig) ? 'Mastercard' : /^3[47]/.test(dig) ? 'Amex' : 'Tarjeta';
        lblMarca.textContent = dig.length >= 4 ? `Red detectada: ${m} · Solo se guardarán marca y últimos 4 dígitos.` : 'Solo se conservan marca y últimos 4 dígitos. Tarjetas sandbox válidas: 4111 1111 1111 1111, 4242 4242 4242 4242 o 5500 0000 0000 0004.';
      }
    });
    document.getElementById('btn-rellenar-tarjeta-demo')?.addEventListener('click', () => {
      const inpTit = document.getElementById('tarjeta-titular');
      if (inpTit && !inpTit.value.trim()) inpTit.value = ctx?.perfil?.nombre || 'Comprador Demo';
      if (inpCardNum) {
        inpCardNum.value = '4111 1111 1111 1111';
        inpCardNum.dispatchEvent(new Event('input'));
      }
      if (inpCardExp) inpCardExp.value = '12/29';
      if (inpCardCvv) inpCardCvv.value = '123';
      mostrarAviso('Datos de tarjeta sandbox Visa (Luhn válida) cargados para prueba académica.', 'info');
    });
    inpCardExp?.addEventListener('input', () => {
      let dig = inpCardExp.value.replace(/\D/g, '').slice(0, 4);
      if (dig.length >= 3) dig = `${dig.slice(0, 2)}/${dig.slice(2)}`;
      inpCardExp.value = dig;
    });
    inpCardCvv?.addEventListener('input', () => {
      inpCardCvv.value = inpCardCvv.value.replace(/\D/g, '').slice(0, 4);
    });

    // Paso 1: Validar y tokenizar tarjeta en memoria
    document.getElementById('btn-tokenizar-tarjeta')?.addEventListener('click', () => {
      if (!sel?.value) {
        mostrarAviso('Selecciona un pedido pendiente de pago antes de capturar la tarjeta.', 'advertencia');
        return;
      }
      try {
        window._trimexiVerificarGatePagoActual?.();
        tokenTarjeta = validarYTokenizarTarjeta({
          tipo: document.getElementById('tarjeta-tipo')?.value || 'credito',
          titular: document.getElementById('tarjeta-titular')?.value,
          numero: inpCardNum?.value,
          expiracion: inpCardExp?.value,
          cvv: inpCardCvv?.value
        });
        const bTar = document.getElementById('badge-tarjeta-estado');
        if (bTar) {
          bTar.className = 'estado-pill estado-pill--exito';
          bTar.textContent = `Tokenizada (${tokenTarjeta.marca_tarjeta} •••• ${tokenTarjeta.ultimos_cuatro})`;
        }
        const boxOtp = document.getElementById('bloque-autorizacion-otp');
        const bOtp = document.getElementById('badge-otp-estado');
        boxOtp?.classList.remove('paso-pago-caja--bloqueado');
        if (bOtp) {
          bOtp.className = 'estado-pill estado-pill--info';
          bOtp.textContent = 'Pendiente de código';
        }
        const inpFirma = document.getElementById('pago-firma-comercial');
        if (inpFirma && !inpFirma.value.trim()) inpFirma.value = ctx.perfil.nombre || '';
        mostrarAviso(`Tarjeta ${tokenTarjeta.marca_tarjeta} •••• ${tokenTarjeta.ultimos_cuatro} tokenizada de forma segura. Solicita el código de autorización comercial.`, 'exito');
      } catch (err) {
        mostrarAviso(err.message, 'error');
      }
    });

    // Paso 2a: Solicitar código OTP de 6 dígitos (cooldown 60s, vigencia 10 min)
    document.getElementById('btn-solicitar-otp')?.addEventListener('click', async () => {
      const idPedido = sel?.value;
      const monto = Number(montoInput?.value || 0);
      if (!idPedido || !tokenTarjeta) {
        mostrarAviso('Primero selecciona un pedido y valida los datos de tu tarjeta.', 'advertencia');
        return;
      }
      const btnSol = document.getElementById('btn-solicitar-otp');
      const coolTxt = document.getElementById('otp-cooldown-txt');
      const canal = document.getElementById('otp-canal')?.value || 'correo';
      try {
        const res = await opsSvc.solicitarCodigoAutorizacionCompra(ctx, { id_pedido: idPedido, monto, canal });
        const avisoOtp = document.getElementById('otp-aviso-envio');
        if (avisoOtp) {
          avisoOtp.style.display = 'block';
          const expStr = new Date(res.expira_en).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' });
          avisoOtp.innerHTML = `<strong>Código enviado a ${escaparHtml(res.destino_enmascarado)}</strong> · Válido por 10 min (hasta ${escaparHtml(expStr)}) · Máx. 5 intentos · 1 solo uso.${res.codigo_sandbox ? `<br><span>[Entorno académico sandbox] Código de autorización generado: <strong class="texto-mono">${escaparHtml(res.codigo_sandbox)}</strong></span>` : ''}`;
        }
        let seg = Number(res.cooldown_segundos || 60);
        if (btnSol) btnSol.disabled = true;
        clearInterval(cooldownTimer);
        const tick = () => {
          if (coolTxt) coolTxt.textContent = seg > 0 ? `Reenvío disponible en ${seg}s` : 'Puedes reenviar el código si lo necesitas.';
          if (seg <= 0) {
            clearInterval(cooldownTimer);
            if (btnSol) btnSol.disabled = false;
          }
          seg -= 1;
        };
        tick();
        cooldownTimer = setInterval(tick, 1000);
        mostrarAviso('Código de autorización comercial generado (vigencia 10 minutos).', 'exito');
      } catch (err) {
        mostrarAviso(err.message, 'error');
      }
    });

    // Paso 2b: Verificar código OTP + firma comercial interna
    document.getElementById('btn-verificar-otp')?.addEventListener('click', async () => {
      const idPedido = sel?.value;
      const monto = Number(montoInput?.value || 0);
      const codigo = document.getElementById('pago-otp-codigo')?.value?.trim() || '';
      const firmante = document.getElementById('pago-firma-comercial')?.value?.trim() || '';
      const aceptaFirma = document.getElementById('pago-acepta-firma')?.checked;

      if (!idPedido || !tokenTarjeta) {
        mostrarAviso('Completa primero el Paso 1 (datos de tarjeta).', 'advertencia');
        return;
      }
      if (!/^\d{6}$/.test(codigo)) {
        mostrarAviso('Ingresa el código de autorización de 6 dígitos.', 'error');
        return;
      }
      if (firmante.length < 3) {
        mostrarAviso('Ingresa tu nombre completo en la firma electrónica comercial interna.', 'error');
        return;
      }
      if (!aceptaFirma) {
        mostrarAviso('Debes marcar la casilla de autorización comercial del pedido.', 'advertencia');
        return;
      }

      try {
        otpAutorizado = await opsSvc.verificarCodigoAutorizacionCompra({ id_pedido: idPedido, monto, codigo });
        const bOtp = document.getElementById('badge-otp-estado');
        if (bOtp) {
          bOtp.className = 'estado-pill estado-pill--exito';
          bOtp.textContent = 'Autorizado (1 uso)';
        }
        document.getElementById('pago-otp-codigo').disabled = true;
        document.getElementById('btn-verificar-otp').disabled = true;

        const box3ds = document.getElementById('bloque-confirmacion-3ds');
        const b3ds = document.getElementById('badge-3ds-estado');
        const btnPagar = document.getElementById('btn-pagar-pasarela');
        box3ds?.classList.remove('paso-pago-caja--bloqueado');
        if (b3ds) {
          b3ds.className = 'estado-pill estado-pill--info';
          b3ds.textContent = 'Listo para 3D Secure 2';
        }
        if (btnPagar) btnPagar.disabled = false;
        mostrarAviso('Compra autorizada comercialmente. Continúa con la autenticación bancaria 3D Secure 2.', 'exito');
      } catch (err) {
        mostrarAviso(err.message, 'error');
      }
    });

    // Paso 3: Iniciar pasarela (real Checkout Pro si MP_ACCESS_TOKEN existe, o reto 3D Secure 2 + simulación SAT)
    const modal3ds = document.getElementById('modal-3ds-challenge');
    const abrirModal3ds = (pedidoObj) => {
      const txt3ds = document.getElementById('texto-3ds-detalle');
      if (txt3ds) {
        txt3ds.innerHTML = `Banco emisor de <strong>${escaparHtml(tokenTarjeta.marca_tarjeta)} •••• ${escaparHtml(tokenTarjeta.ultimos_cuatro)}</strong> solicita confirmar el cargo de <strong>${mxn(pedidoObj.total)} MXN</strong> para el pedido <span class="texto-mono">${escaparHtml(pedidoObj.folio)}</span>.`;
      }
      modal3ds?.classList.add('modal-fondo--abierto');
    };

    document.getElementById('btn-cancelar-3ds')?.addEventListener('click', () => modal3ds?.classList.remove('modal-fondo--abierto'));
    document.getElementById('btn-rechazar-3ds')?.addEventListener('click', () => {
      modal3ds?.classList.remove('modal-fondo--abierto');
      const b3ds = document.getElementById('badge-3ds-estado');
      if (b3ds) {
        b3ds.className = 'estado-pill estado-pill--error';
        b3ds.textContent = '3DS Rechazado';
      }
      mostrarAviso('Autenticación bancaria 3D Secure 2 rechazada por el banco emisor. El pedido sigue pendiente de pago.', 'error');
    });

    document.getElementById('btn-aprobar-3ds')?.addEventListener('click', async () => {
      const clave3ds = document.getElementById('input-3ds-clave')?.value?.trim() || '';
      if (!/^\d{6}$/.test(clave3ds)) {
        mostrarAviso('Ingresa el código bancario de 6 dígitos (demo: 123456).', 'error');
        return;
      }
      const idPedido = sel?.value;
      const pedidoObj = pedidosPendientes.find((p) => p.id_pedido === idPedido);
      if (!pedidoObj || !tokenTarjeta || !otpAutorizado) return;

      const metodoPagoSat = document.getElementById('pago-metodo-sat')?.value || 'PUE';
      try {
        const { pago, cfdiSimulado } = await opsSvc.registrarPagoPasarelaSimulado(ctx, {
          pedido: pedidoObj,
          tokenTarjeta,
          metodo_pago_sat: metodoPagoSat,
          id_autorizacion: otpAutorizado.id_autorizacion
        });
        modal3ds?.classList.remove('modal-fondo--abierto');
        // Limpiar PAN y CVV de los inputs inmediatamente tras procesar
        if (inpCardNum) inpCardNum.value = '';
        if (inpCardCvv) inpCardCvv.value = '';

        const b3ds = document.getElementById('badge-3ds-estado');
        if (b3ds) {
          b3ds.className = 'estado-pill estado-pill--exito';
          b3ds.textContent = 'Pagado · 3DS Autenticado';
        }
        const btnPagar = document.getElementById('btn-pagar-pasarela');
        if (btnPagar) btnPagar.disabled = true;

        const panelSat = document.getElementById('panel-resultado-cfdi-sat');
        if (panelSat) {
          panelSat.style.display = 'block';
          panelSat.innerHTML = `
            <div class="bloque-panel__cabecera" style="margin-bottom:0.75rem;">
              <h3 class="bloque-panel__titulo">Pago Confirmado + Simulación Distribuida SAT (CFDI 4.0)</h3>
              <span class="estado-pill estado-pill--exito">SIMULACIÓN ACADÉMICA</span>
            </div>
            <div class="alerta alerta--exito" style="margin-bottom:0.85rem;">
              <strong>Pago registrado (${escaparHtml(pago.marca_tarjeta)} •••• ${escaparHtml(pago.ultimos_cuatro)}):</strong> Pedido <span class="texto-mono">${escaparHtml(pedidoObj.folio)}</span> actualizado a <strong>pagado</strong>.
            </div>
            <div class="formulario-grid">
              <div><p class="campo__ayuda">Nodo PAC Distribuido (Simulado)</p><strong>${escaparHtml(cfdiSimulado.pac_nodo_simulado)}</strong></div>
              <div><p class="campo__ayuda">UUID Fiscal Simulado</p><strong class="texto-mono">${escaparHtml(cfdiSimulado.uuid_fiscal_simulado)}</strong></div>
              <div><p class="campo__ayuda">Método / Forma de Pago SAT</p><strong>${escaparHtml(cfdiSimulado.metodo_pago_sat)} · Forma ${escaparHtml(cfdiSimulado.forma_pago_sat)}</strong></div>
              <div><p class="campo__ayuda">Fecha de Timbrado Simulado</p><strong>${escaparHtml(cfdiSimulado.fecha_timbrado_simulado)}</strong></div>
              ${cfdiSimulado.fecha_limite_complemento ? `<div><p class="campo__ayuda">Límite Complemento 2.0 (Regla 2.7.1.32 RMF)</p><strong>${escaparHtml(cfdiSimulado.fecha_limite_complemento)}</strong></div>` : ''}
            </div>
            <pre class="xml-preview-sat">${escaparHtml(cfdiSimulado.xml_simulado)}</pre>
            <div class="formulario-acciones" style="margin-top:0.85rem;">
              <a href="historial-pagos.html" class="boton boton--primario">Ver en historial de pagos</a>
            </div>
          `;
        }
        mostrarAviso('Pago confirmado con 3D Secure 2 y CFDI 4.0 simulado ante el nodo SAT.', 'exito');
      } catch (err) {
        mostrarAviso(err.message, 'error');
      }
    });

    document.getElementById('btn-pagar-pasarela')?.addEventListener('click', async () => {
      const idPedido = sel?.value;
      const metodoPagoSat = document.getElementById('pago-metodo-sat')?.value || 'PUE';
      if (!idPedido) {
        mostrarAviso('Selecciona un pedido pendiente de pago antes de continuar.', 'advertencia');
        return;
      }
      if (!tokenTarjeta || !otpAutorizado) {
        mostrarAviso('Completa el Paso 1 (tarjeta) y el Paso 2 (código OTP y firma comercial) antes de pagar.', 'advertencia');
        return;
      }
      try {
        window._trimexiVerificarGatePagoActual?.();
      } catch (errGate) {
        mostrarAviso(errGate.message, 'advertencia');
        return;
      }
      const pedidoObj = pedidosPendientes.find((p) => p.id_pedido === idPedido);
      try {
        mostrarAviso('Conectando con pasarela segura…', 'info');
        const res = await opsSvc.iniciarPagoPasarela({ id_pedido: idPedido, metodo_pago_sat: metodoPagoSat });
        if (res?.checkout_url && String(res.checkout_url).startsWith('https://')) {
          window.location.href = res.checkout_url;
          return;
        }
        if (pedidoObj) abrirModal3ds(pedidoObj);
      } catch {
        // En entorno académico sin MP_ACCESS_TOKEN configurado, ejecutar reto 3D Secure 2 + simulación SAT
        if (pedidoObj) abrirModal3ds(pedidoObj);
      }
    });
  }

  // M7: Historial de pagos (Comprador) — tabla real desde Supabase con estados de pasarela y 3DS 2
  if (ruta.includes('/historial-pagos.html')) {
    const tbody = document.querySelector('.tabla-comercial tbody');
    if (tbody) {
      try {
        const pagos = await opsSvc.listarPagosVisibles();
        const clasePill = (est) => {
          if (est === 'confirmado') return 'estado-pill--exito';
          if (['rechazado', 'cancelado', 'en_disputa'].includes(est)) return 'estado-pill--error';
          if (['reembolsado', 'reembolsado_parcial'].includes(est)) return 'estado-pill--info';
          return 'estado-pill--advertencia';
        };
        tbody.innerHTML = pagos.length
          ? pagos
              .map((pg) => {
                const detalleTarjeta = pg.ultimos_cuatro
                  ? `<div class="campo__ayuda">${escaparHtml((pg.marca_tarjeta || 'Tarjeta').toUpperCase())} •••• ${escaparHtml(pg.ultimos_cuatro)}${pg.requiere_3ds ? ` · 3DS: ${escaparHtml(pg.estado_3ds)}` : ''}</div>`
                  : '';
                const etiquetaApi = pg.verificado_en_api
                  ? '<span class="estado-pill estado-pill--exito" style="font-size:0.75rem;">API Verificada</span>'
                  : '';
                const accionVerif = pg.comprobante
                  ? `<button type="button" class="boton boton--borde boton--pequeno" data-accion="ver-archivo-privado" data-bucket="comprobantes-pago" data-ruta="${escaparHtml(pg.comprobante)}">Ver comprobante</button>`
                  : `<button type="button" class="boton boton--borde boton--pequeno" data-accion="consultar-estado-pago-servidor" data-id-pedido="${escaparHtml(pg.id_pedido)}">Verificar en servidor</button>`;
                return `
              <tr>
                <td class="texto-mono">${escaparHtml(pg.pedido?.folio || pg.id_pedido)}</td>
                <td>${escaparHtml(pg.proveedor_pasarela || 'manual')} · ${escaparHtml(pg.metodo_pago)}${detalleTarjeta}</td>
                <td class="texto-mono">${escaparHtml(pg.id_transaccion_externa || pg.referencia)}</td>
                <td class="texto-derecha">${mxn(pg.monto)} <span class="campo__ayuda">${escaparHtml(pg.moneda || 'MXN')}</span></td>
                <td>${String(pg.fecha_pago).slice(0, 10)}</td>
                <td><span class="estado-pill ${clasePill(pg.estado)}">${escaparHtml(pg.estado)}</span> ${etiquetaApi}</td>
                <td>${accionVerif}</td>
              </tr>`;
              })
              .join('')
          : '<tr><td colspan="7">No hay pagos registrados todavía.</td></tr>';
      } catch (err) {
        mostrarAviso(err.message, 'error');
      }
    }
  }

  // M7: Conciliación de pagos (Proveedor) — pagos recibidos + pedidos pendientes por conciliar
  if (ruta.includes('/conciliacion-pagos.html')) {
    const tbody = document.getElementById('tbody-conciliacion-pagos') || document.querySelector('.tabla-comercial tbody');
    if (tbody) {
      try {
        const pedidoFoco = new URLSearchParams(window.location.search).get('pedido') || '';
        const [todosPagos, pedidosProv] = await Promise.all([
          opsSvc.listarPagosVisibles(),
          ctx.empresa?.id_empresa ? cotPedSvc.listarPedidos(ctx.empresa.id_empresa, 'proveedor') : Promise.resolve([])
        ]);

        const pagosProv = ctx.empresa?.id_empresa && ctx.esProveedor
          ? todosPagos.filter((pg) => pg.pedido?.id_empresa_proveedora === ctx.empresa.id_empresa)
          : todosPagos;

        const mapPedidos = new Map((pedidosProv || []).map((p) => [p.id_pedido, p]));
        const idsPedidosConPago = new Set(pagosProv.map((pg) => pg.id_pedido));

        const filasPagos = pagosProv.map((pg) => {
          const pedRef = mapPedidos.get(pg.id_pedido) || pg.pedido || {};
          const c = obtenerContactoCompradorPedido(pedRef);
          const esFoco = pedidoFoco && pg.id_pedido === pedidoFoco;
          const esConfirmado = pg.estado === 'confirmado';
          return `
            <tr ${esFoco ? 'style="background:var(--color-primario-claro);"' : ''}>
              <td class="texto-mono"><strong>${escaparHtml(pedRef.folio || pg.pedido?.folio || '')}</strong>${esFoco ? '<br><span class="estado-pill estado-pill--info">Seleccionado</span>' : ''}</td>
              <td><strong>${escaparHtml(c.nombre)}</strong><br><span class="campo__ayuda texto-mono">${escaparHtml(c.correo)}</span><br><span class="campo__ayuda">${escaparHtml(c.empresa)}</span></td>
              <td>${escaparHtml(pg.metodo_pago)}<br><span class="texto-mono">${escaparHtml(pg.referencia)}</span></td>
              <td class="texto-derecha">${mxn(pg.monto)}</td>
              <td>${pg.comprobante ? `<button type="button" class="boton boton--borde boton--pequeno" data-accion="ver-archivo-privado" data-bucket="comprobantes-pago" data-ruta="${escaparHtml(pg.comprobante)}">Ver archivo</button>` : '<span class="campo__ayuda">Pasarela / Directo</span>'}</td>
              <td><span class="estado-pill ${esConfirmado ? 'estado-pill--exito' : pg.estado === 'rechazado' ? 'estado-pill--error' : 'estado-pill--advertencia'}">${escaparHtml(pg.estado)}</span></td>
              <td class="tabla-comercial__acciones">
                ${pg.estado === 'pendiente' ? `<button type="button" class="boton boton--exito boton--pequeno" data-accion="confirmar-pago-proveedor" data-pago-id="${pg.id_pago}">Confirmar</button><button type="button" class="boton boton--peligro boton--pequeno" data-accion="rechazar-pago-proveedor" data-pago-id="${pg.id_pago}">Rechazar</button>` : esConfirmado ? `<span class="campo__ayuda">Conciliado</span> <a href="../logistica/gestionar-envio.html?pedido=${encodeURIComponent(pg.id_pedido)}" class="boton boton--secundario boton--pequeno">Preparar / Envío</a>` : '<span class="campo__ayuda">Rechazado</span>'}
              </td>
            </tr>`;
        });

        const pedidosSinPago = (pedidosProv || []).filter(
          (p) => !idsPedidosConPago.has(p.id_pedido) && ['pendiente_pago', 'pagado', 'en_preparacion', 'enviado', 'entregado'].includes(p.estado)
        );

        const filasPedidosDirectos = pedidosSinPago.map((p) => {
          const c = obtenerContactoCompradorPedido(p);
          const esFoco = pedidoFoco && p.id_pedido === pedidoFoco;
          const estaPagado = p.estado !== 'pendiente_pago';
          return `
            <tr ${esFoco ? 'style="background:var(--color-primario-claro);"' : ''}>
              <td class="texto-mono"><strong>${escaparHtml(p.folio)}</strong>${esFoco ? '<br><span class="estado-pill estado-pill--info">Seleccionado</span>' : ''}</td>
              <td><strong>${escaparHtml(c.nombre)}</strong><br><span class="campo__ayuda texto-mono">${escaparHtml(c.correo)}</span><br><span class="campo__ayuda">${escaparHtml(c.empresa)}</span></td>
              <td>${estaPagado ? 'Conciliación directa<br><span class="campo__ayuda">Pago validado por proveedor</span>' : 'Pendiente de pago<br><span class="campo__ayuda">Esperando pago o confirmación directa</span>'}</td>
              <td class="texto-derecha">${mxn(p.total)}</td>
              <td><span class="campo__ayuda">${estaPagado ? 'Confirmado directo' : 'Sin comprobante aún'}</span></td>
              <td><span class="estado-pill ${estaPagado ? 'estado-pill--exito' : 'estado-pill--advertencia'}">${estaPagado ? 'confirmado' : 'pendiente_pago'}</span></td>
              <td class="tabla-comercial__acciones">
                ${estaPagado ? `<span class="campo__ayuda">Conciliado</span> <a href="../logistica/gestionar-envio.html?pedido=${encodeURIComponent(p.id_pedido)}" class="boton boton--secundario boton--pequeno">Preparar / Envío</a>` : `<button type="button" class="boton boton--exito boton--pequeno" data-accion="confirmar-pedido-pago-directo" data-id-pedido="${p.id_pedido}">Confirmar pago recibido</button>`}
              </td>
            </tr>`;
        });

        const todasFilas = [...filasPagos, ...filasPedidosDirectos];
        tbody.innerHTML = todasFilas.length
          ? todasFilas.join('')
          : '<tr><td colspan="7">No hay comprobantes ni pedidos pendientes por conciliar.</td></tr>';
      } catch (err) {
        mostrarAviso(err.message, 'error');
      }
    }
  }

  // M8: Seguimiento de pedido — carga folio, nombre de producto(s), paquetería, guía, fecha estimada y stepper en vivo
  if (ruta.includes('/seguimiento-pedido.html')) {
    try {
      const paramsSeg = new URLSearchParams(window.location.search);
      const idParam = paramsSeg.get('pedido');
      const folioParam = paramsSeg.get('folio');
      const [pedidosComp, pedidosProv] = await Promise.all([
        ctx.empresa?.id_empresa ? cotPedSvc.listarPedidos(ctx.empresa.id_empresa, 'comprador') : Promise.resolve([]),
        ctx.empresa?.id_empresa && ctx.esProveedor ? cotPedSvc.listarPedidos(ctx.empresa.id_empresa, 'proveedor') : Promise.resolve([])
      ]);
      const idsComp = new Set((pedidosComp || []).map((p) => p.id_pedido));
      const pedidos = [
        ...(pedidosComp || []),
        ...(pedidosProv || []).filter((p) => !idsComp.has(p.id_pedido))
      ];
      const selSeg = document.getElementById('seg-selector-pedido');
      const btnConfirmar = document.querySelector('[data-accion="confirmar-recepcion-mercancia"]');

      const etiquetaEstadoEnvio = (est) => {
        if (est === 'en_preparacion') return 'En preparación';
        if (est === 'enviado') return 'Enviado / En tránsito';
        if (est === 'entregado') return 'Entregado';
        if (est === 'cerrado') return 'Recepción confirmada';
        if (est === 'pagado') return 'Pagado (pendiente de envío)';
        if (est === 'pendiente_pago') return 'Pendiente de pago';
        return est || 'Pendiente';
      };

      const renderizarSeguimientoPedido = (ped) => {
        const tituloEl = document.getElementById('seg-titulo-folio');
        const prodEl = document.getElementById('seg-productos');
        const transpEl = document.getElementById('seg-transportista');
        const guiaEl = document.getElementById('seg-guia');
        const fechaEl = document.getElementById('seg-fecha-estimada');
        const estadoEl = document.getElementById('seg-estado');
        const stepperEl = document.getElementById('seg-stepper');
        const destinoEl = document.getElementById('seg-destino');

        if (!ped) {
          if (tituloEl) tituloEl.textContent = 'Seguimiento de Envío';
          if (prodEl) {
            prodEl.textContent = `Aún no tienes pedidos en la sesión actual (${ctx.perfil?.correo || 'sin sesión'}).`;
          }
          if (btnConfirmar) btnConfirmar.disabled = true;
          return;
        }

        const env = Array.isArray(ped.envios) ? ped.envios[0] : ped.envios;
        const estadoLogistico = ped.confirmado_recepcion_en || ped.estado === 'cerrado' ? 'cerrado' : env?.estado || ped.estado;
        const prodTexto = obtenerDetalleProductosTexto(ped);
        const dirSnap = ped.direccion_entrega_snapshot || {};
        const dirTxt = env?.direccion_entrega || (dirSnap.calle_numero ? `${dirSnap.calle_numero}, ${dirSnap.colonia || ''}, ${dirSnap.ciudad || ''}, ${dirSnap.estado || ''}, CP ${dirSnap.codigo_postal || ''}` : 'Dirección registrada en el pedido');
        const esCompraPropia = ctx.empresa?.id_empresa && ped.id_empresa_compradora === ctx.empresa.id_empresa;

        if (tituloEl) {
          tituloEl.innerHTML = `Seguimiento de Envío — <span class="texto-mono">${escaparHtml(ped.folio)}</span>`;
        }
        if (prodEl) {
          prodEl.innerHTML = `Producto(s): <strong>${escaparHtml(prodTexto)}</strong> · ${esCompraPropia ? `Proveedor: ${escaparHtml(ped.proveedora?.nombre_comercial || 'Proveedor')}` : `Comprador: ${escaparHtml(ped.compradora?.nombre_comercial || 'Comprador')} (vista de envío)`}`;
        }
        if (transpEl) transpEl.textContent = env?.transportista || 'Por asignar';
        if (guiaEl) guiaEl.textContent = env?.numero_guia || 'Pendiente';
        if (fechaEl) fechaEl.textContent = env?.fecha_estimada ? formatearFechaSoloLocal(env.fecha_estimada) : 'Por confirmar';
        if (estadoEl) estadoEl.textContent = etiquetaEstadoEnvio(estadoLogistico);
        if (destinoEl) destinoEl.textContent = `Destino: ${dirTxt}`;

        if (stepperEl) {
          const pasoIndice = estadoLogistico === 'cerrado' ? 4 : estadoLogistico === 'entregado' ? 3 : estadoLogistico === 'enviado' ? 2 : 1;
          const etiquetas = ['1. En preparación', '2. Enviado / En tránsito', '3. Entregado', '4. Recepción confirmada'];
          stepperEl.innerHTML = etiquetas
            .map((et, idx) => {
              const num = idx + 1;
              const cls = num < pasoIndice ? 'stepper__paso stepper__paso--completado' : num === pasoIndice ? (pasoIndice === 4 ? 'stepper__paso stepper__paso--completado' : 'stepper__paso stepper__paso--actual') : 'stepper__paso';
              return `<div class="${cls}">${et}</div>`;
            })
            .join('');
        }

        if (btnConfirmar) {
          btnConfirmar.dataset.idPedido = ped.id_pedido;
          btnConfirmar.disabled = !esCompraPropia || !['enviado', 'entregado'].includes(estadoLogistico);
        }
      };

      const objetivo =
        pedidos.find((p) => p.id_pedido === idParam) ||
        pedidos.find((p) => p.folio === folioParam) ||
        pedidos.find((p) => ['entregado', 'enviado', 'en_preparacion'].includes(p.estado)) ||
        pedidos[0] ||
        null;

      if (selSeg) {
        if (pedidos.length) {
          selSeg.innerHTML = pedidos
            .map((p) => {
              const etiquetaRol = idsComp.has(p.id_pedido) ? '' : ' · Venta enviada';
              return `<option value="${p.id_pedido}" ${objetivo && p.id_pedido === objetivo.id_pedido ? 'selected' : ''}>${escaparHtml(p.folio)} — ${escaparHtml(obtenerResumenProductosPedido(p))} (${escaparHtml(etiquetaEstadoEnvio(p.estado))}${etiquetaRol})</option>`;
            })
            .join('');
          selSeg.addEventListener('change', () => {
            const pSel = pedidos.find((x) => x.id_pedido === selSeg.value);
            renderizarSeguimientoPedido(pSel || null);
          });
        } else {
          selSeg.innerHTML = '<option value="">Sin pedidos registrados en esta cuenta</option>';
        }
      }
      renderizarSeguimientoPedido(objetivo);
    } catch (err) {
      mostrarAviso(`No se pudo cargar el seguimiento: ${err.message}`, 'error');
    }
  }

  // M11: Centro de Notificaciones (Comprador/Proveedor) — muestra nombre del producto, estado vigente y fecha local exacta
  if (ruta.includes('/notificaciones.html')) {
    const tbodyNotif = document.getElementById('tbody-notificaciones') || document.querySelector('.tabla-comercial tbody');
    if (tbodyNotif) {
      try {
        const [notifsDb, pedidosComp, pedidosProv] = await Promise.all([
          adminNotifSvc.listarNotificaciones(ctx.perfil.id_usuario),
          ctx.empresa?.id_empresa ? cotPedSvc.listarPedidos(ctx.empresa.id_empresa, 'comprador') : Promise.resolve([]),
          ctx.empresa?.id_empresa && ctx.esProveedor ? cotPedSvc.listarPedidos(ctx.empresa.id_empresa, 'proveedor') : Promise.resolve([])
        ]);

        const todosPedidos = [...(pedidosComp || []), ...(pedidosProv || [])];
        const pedidosPorId = new Map(todosPedidos.map((p) => [p.id_pedido, p]));

        const etiquetaEvento = (tipo) => {
          if (tipo === 'envio_actualizado') return 'Envío';
          if (tipo === 'pago_confirmado' || tipo === 'pago_rechazado') return 'Pago';
          if (tipo === 'cotizacion_aceptada' || tipo === 'nuevo_pedido') return 'Pedido';
          return 'Aviso';
        };

        const textoEstadoActual = (ped) => {
          const env = Array.isArray(ped.envios) ? ped.envios[0] : ped.envios;
          const est = ped.confirmado_recepcion_en || ped.estado === 'cerrado' ? 'cerrado' : env?.estado || ped.estado;
          if (est === 'pagado') return 'pagado (listo para preparar envío)';
          if (est === 'en_preparacion') return 'en preparación';
          if (est === 'enviado') return 'enviado / en tránsito';
          if (est === 'entregado') return 'entregado';
          if (est === 'cerrado') return 'recepción confirmada';
          if (est === 'cancelado') return 'cancelado';
          return 'en espera de pago';
        };

        const items = (notifsDb || []).map((n) => {
          const pedRel = n.referencia_tipo === 'pedido' ? pedidosPorId.get(n.referencia_id) : null;
          let tituloLimpio = pedRel ? formatearTextoNotificacionSinFolio(n.titulo, pedRel) : n.titulo;
          let contenidoLimpio = pedRel ? formatearTextoNotificacionSinFolio(n.contenido, pedRel) : n.contenido;
          let fechaNotif = n.fecha;

          if (pedRel && n.tipo_evento === 'nuevo_pedido' && pedRel.estado !== 'pendiente_pago') {
            const prodNombre = obtenerResumenProductosPedido(pedRel);
            const env = Array.isArray(pedRel.envios) ? pedRel.envios[0] : pedRel.envios;
            const guiaTxt = env?.numero_guia ? ` · Guía ${env.transportista || 'paquetería'} ${env.numero_guia}` : '';
            const estTxt = textoEstadoActual(pedRel);
            tituloLimpio = `Pedido de ${prodNombre} (${estTxt})`;
            contenidoLimpio = `Estado actual en plataforma: ${estTxt}${guiaTxt} · Total ${mxn(pedRel.total)}.`;
            fechaNotif = env?.fecha_entrega || env?.fecha_envio || env?.updated_at || n.fecha;
          }

          return {
            evento: etiquetaEvento(n.tipo_evento),
            titulo: tituloLimpio,
            contenido: contenidoLimpio,
            fechaIso: fechaNotif,
            leida: Boolean(n.estado_lectura),
            idPedido: pedRel?.id_pedido || (n.referencia_tipo === 'pedido' ? n.referencia_id : null),
            tipoEvento: n.tipo_evento
          };
        });

        // Agregar notificaciones de envío en tiempo real con nombre de producto y fecha exacta del registro
        for (const ped of pedidosComp || []) {
          const env = Array.isArray(ped.envios) ? ped.envios[0] : ped.envios;
          if (!env && !['en_preparacion', 'enviado', 'entregado', 'cerrado'].includes(ped.estado)) continue;
          const yaExisteEnvio = items.some((it) => it.idPedido === ped.id_pedido && it.tipoEvento === 'envio_actualizado');
          if (yaExisteEnvio) continue;

          const prodNombre = obtenerResumenProductosPedido(ped);
          const estadoEnv = env?.estado || ped.estado;
          const textoEstado = estadoEnv === 'en_preparacion' ? 'en preparación' : estadoEnv === 'enviado' ? 'enviado / en tránsito' : estadoEnv === 'entregado' ? 'entregado' : 'actualizado';
          const fechaEnvioReal = env?.fecha_entrega || env?.fecha_envio || env?.updated_at || ped.fecha_pedido;
          const estEntregaTxt = env?.fecha_estimada ? ` · Entrega estimada: ${formatearFechaSoloLocal(env.fecha_estimada)}` : '';
          const guiaTxt = env?.numero_guia ? `Guía ${env.transportista || 'paquetería'} ${env.numero_guia}` : 'En preparación logística';

          items.push({
            evento: 'Envío',
            titulo: `Envío de ${prodNombre} (${textoEstado})`,
            contenido: `${guiaTxt}${estEntregaTxt}.`,
            fechaIso: fechaEnvioReal,
            leida: false,
            idPedido: ped.id_pedido,
            tipoEvento: 'envio_actualizado'
          });
        }

        items.sort((a, b) => new Date(b.fechaIso || 0).getTime() - new Date(a.fechaIso || 0).getTime());

        tbodyNotif.innerHTML = items.length
          ? items
              .map(
                (it) => `
              <tr>
                <td><span class="estado-pill ${it.evento === 'Envío' ? 'estado-pill--info' : it.evento === 'Pago' ? 'estado-pill--exito' : 'estado-pill--advertencia'}">${escaparHtml(it.evento)}</span></td>
                <td><strong>${escaparHtml(it.titulo)}:</strong> ${escaparHtml(it.contenido)}</td>
                <td>${escaparHtml(formatearFechaHoraLocal(it.fechaIso))}</td>
                <td><span class="estado-pill ${it.leida ? 'estado-pill--neutro' : 'estado-pill--advertencia'}">${it.leida ? 'Leída' : 'No leída'}</span></td>
                <td>${it.idPedido ? `<a href="../logistica/seguimiento-pedido.html?pedido=${encodeURIComponent(it.idPedido)}" class="boton boton--borde boton--pequeno">Ver envío</a>` : '—'}</td>
              </tr>`
              )
              .join('')
          : '<tr><td colspan="5">No tienes notificaciones nuevas por el momento.</td></tr>';
      } catch (err) {
        mostrarAviso(`No se pudieron cargar las notificaciones: ${err.message}`, 'error');
      }
    }
  }

  // M4: Promociones del proveedor — tabla real + modal crear
  if (ruta.includes('/gestionar-promociones.html') && ctx.empresa) {
    const tbody = document.querySelector('.tabla-comercial tbody');
    if (tbody) {
      try {
        const promos = await promoSvc.listarMisPromociones(ctx.empresa.id_empresa);
        tbody.innerHTML = promos.length
          ? promos
              .map(
                (pr) => `
              <tr>
                <td>${escaparHtml(pr.nombre)}</td>
                <td>${escaparHtml(pr.tipo_descuento)} (${pr.valor_descuento})</td>
                <td class="texto-mono">${escaparHtml(pr.codigo_cupon || '—')}</td>
                <td>${String(pr.fecha_inicio).slice(0, 10)} a ${String(pr.fecha_fin).slice(0, 10)}</td>
                <td>${pr.usos_actuales} / ${pr.limite_usos ?? '∞'}</td>
                <td><span class="estado-pill ${pr.estado === 'activa' ? 'estado-pill--exito' : 'estado-pill--neutro'}">${escaparHtml(pr.estado)}</span></td>
                <td><button type="button" class="boton boton--borde boton--pequeno" data-accion="toggle-promocion" data-promocion-id="${pr.id_promocion}" data-estado-actual="${pr.estado}">${pr.estado === 'activa' ? 'Pausar' : 'Activar'}</button></td>
              </tr>`
              )
              .join('')
          : '<tr><td colspan="7">Sin promociones registradas.</td></tr>';
      } catch {}
    }

    const formPromo = document.querySelector('form[data-accion="crear-promocion"]');
    const selTipoPromo = formPromo?.querySelector('select[name="tipo_descuento"]');
    const inputValorPromo = formPromo?.querySelector('input[name="valor_descuento"]');
    const syncMaxPromo = () => {
      if (!selTipoPromo || !inputValorPromo) return;
      inputValorPromo.max = selTipoPromo.value === 'porcentaje' ? '99.99' : '9999999999.99';
    };
    selTipoPromo?.addEventListener('change', syncMaxPromo);
    syncMaxPromo();

    formPromo?.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!validarFormularioDOM(e.target)) return;
      try {
        const promoVal = validarPromocionCampos(Object.fromEntries(new FormData(e.target).entries()));
        await promoSvc.crearPromocion(ctx.empresa.id_empresa, promoVal);
        mostrarAviso('Promoción creada en Supabase.', 'exito');
        setTimeout(() => window.location.reload(), 500);
      } catch (err) {
        mostrarAviso(err.message, 'error');
      }
    });
  }

  // M10: Verificación de proveedores — vista robusta con pestañas, documentos y RPC atómica
  if (ruta.includes('/verificar-proveedores.html') && ctx.esAdmin) {
    const bloque = document.getElementById('contenedor-verificacion-proveedores') || document.querySelector('.panel-contenido .bloque-panel');
    let filtroActual = 'pendiente';
    let empresaRechazoSeleccionada = null;

    async function cargarExpedientesProveedores() {
      if (!bloque) return;
      try {
        const todos = await adminNotifSvc.listarProveedoresVerificacion('todos');
        const pendientes = todos.filter((e) => e.estado_verificacion === 'pendiente');
        const verificados = todos.filter((e) => e.estado_verificacion === 'verificado');
        const rechazados = todos.filter((e) => e.estado_verificacion === 'rechazado');

        const setCnt = (id, val) => {
          const el = document.getElementById(id);
          if (el) el.textContent = String(val);
        };
        setCnt('cnt-verif-pendiente', pendientes.length);
        setCnt('cnt-verif-verificado', verificados.length);
        setCnt('cnt-verif-rechazado', rechazados.length);
        setCnt('cnt-verif-todos', todos.length);

        const lista =
          filtroActual === 'pendiente'
            ? pendientes
            : filtroActual === 'verificado'
              ? verificados
              : filtroActual === 'rechazado'
                ? rechazados
                : todos;

        const pillEstado = (est) => {
          if (est === 'verificado') return '<span class="estado-pill estado-pill--exito">Verificado</span>';
          if (est === 'rechazado') return '<span class="estado-pill estado-pill--error">Rechazado</span>';
          return '<span class="estado-pill estado-pill--advertencia">Pendiente</span>';
        };

        bloque.innerHTML = lista.length
          ? lista
              .map((emp) => {
                const docsHtml = emp.documentos?.length
                  ? emp.documentos
                      .map(
                        (d) =>
                          `<button type="button" class="boton boton--borde boton--pequeno" data-accion="ver-archivo-privado" data-bucket="${escaparHtml(d.bucket_storage)}" data-ruta="${escaparHtml(d.ruta_storage)}">📄 ${escaparHtml(d.nombre_archivo)}</button>`
                      )
                      .join(' ')
                  : '<span class="campo__ayuda">Sin documentos adjuntos todavía.</span>';

                const accionesHtml =
                  emp.estado_verificacion === 'pendiente'
                    ? `<button type="button" class="boton boton--exito boton--pequeno" data-accion="aprobar-proveedor-admin" data-empresa-id="${emp.id_empresa}" data-empresa-nombre="${escaparHtml(emp.nombre_comercial)}">Aprobar proveedor</button>
                       <button type="button" class="boton boton--peligro boton--pequeno" data-accion="abrir-rechazo-proveedor" data-empresa-id="${emp.id_empresa}" data-empresa-nombre="${escaparHtml(emp.nombre_comercial)}">Rechazar con motivo</button>`
                    : emp.estado_verificacion === 'rechazado'
                      ? `<button type="button" class="boton boton--exito boton--pequeno" data-accion="aprobar-proveedor-admin" data-empresa-id="${emp.id_empresa}" data-empresa-nombre="${escaparHtml(emp.nombre_comercial)}">Aprobar ahora</button>
                         <button type="button" class="boton boton--borde boton--pequeno" data-accion="reabrir-proveedor-admin" data-empresa-id="${emp.id_empresa}">Pasar a pendiente</button>`
                      : `<span class="campo__ayuda">Verificado el ${emp.verificada_en ? String(emp.verificada_en).slice(0, 10) : '—'}</span>`;

                return `
                <div class="expediente-verificacion" style="margin-bottom:1rem;">
                  <div class="expediente-verificacion__cabecera">
                    <div>
                      <strong>${escaparHtml(emp.nombre_comercial)}</strong> — ${escaparHtml(emp.razon_social)}
                      <div class="campo__ayuda">
                        RFC: <span class="texto-mono">${escaparHtml(emp.rfc)}</span> · ${escaparHtml(emp.ciudad)}, ${escaparHtml(emp.estado)}
                        ${emp.representante ? ` · Rep.: ${escaparHtml(emp.representante.nombre)} (${escaparHtml(emp.representante.correo)})` : ''}
                      </div>
                      ${emp.motivo_rechazo ? `<div class="campo__ayuda" style="color:var(--color-error);">Motivo de rechazo: ${escaparHtml(emp.motivo_rechazo)}</div>` : ''}
                    </div>
                    ${pillEstado(emp.estado_verificacion)}
                  </div>
                  <div class="expediente-verificacion__docs" style="margin:0.65rem 0;">${docsHtml}</div>
                  <div class="tabla-comercial__acciones">${accionesHtml}</div>
                </div>`;
              })
              .join('')
          : `<div class="alerta">No hay proveedores en estado <strong>${escaparHtml(filtroActual)}</strong>. Usa las pestañas superiores para consultar otros expedientes.</div>`;
      } catch (err) {
        bloque.innerHTML = `<div class="alerta alerta--error">Error cargando proveedores: ${escaparHtml(err.message)}</div>`;
        mostrarAviso(err.message, 'error');
      }
    }

    document.querySelectorAll('[data-filtro-verif]').forEach((tab) => {
      tab.addEventListener('click', () => {
        filtroActual = tab.getAttribute('data-filtro-verif') || 'pendiente';
        document.querySelectorAll('[data-filtro-verif]').forEach((t) => t.classList.remove('filtros-tabs__btn--activo'));
        tab.classList.add('filtros-tabs__btn--activo');
        cargarExpedientesProveedores();
      });
    });

    // Exponer recarga y selección de modal de rechazo para la delegación global
    window._trimexiRecargarProveedores = cargarExpedientesProveedores;
    window._trimexiAbrirRechazoProv = (idEmpresa, nombre) => {
      empresaRechazoSeleccionada = idEmpresa;
      const lbl = document.getElementById('modal-rechazar-prov-empresa');
      const txt = document.getElementById('input-motivo-rechazo-prov');
      if (lbl) lbl.textContent = `Empresa seleccionada: ${nombre}`;
      if (txt) txt.value = '';
      window.TrimexiUI?.abrirModal('modal-rechazar-prov');
    };
    window._trimexiConfirmarRechazoProv = async () => {
      const txt = document.getElementById('input-motivo-rechazo-prov');
      const motivo = txt?.value?.trim() || '';
      if (!empresaRechazoSeleccionada) return;
      if (motivo.length < 5) {
        mostrarAviso('Escribe un motivo claro de al menos 5 caracteres.', 'advertencia');
        return;
      }
      await adminNotifSvc.resolverVerificacionProveedor(ctx, empresaRechazoSeleccionada, 'rechazado', motivo);
      window.TrimexiUI?.cerrarModal('modal-rechazar-prov');
      mostrarAviso('Proveedor rechazado y registrado en bitácora. Puedes consultarlo en la pestaña Rechazados.', 'exito');
      await cargarExpedientesProveedores();
    };

    await cargarExpedientesProveedores();
  }

  // M10: Categorías — lista real + modal crear
  if (ruta.includes('/gestionar-categorias.html') && ctx.esAdmin) {
    const tbody = document.querySelector('.tabla-comercial tbody');
    if (tbody) {
      try {
        const cats = await adminNotifSvc.listarCategoriasAdmin();
        tbody.innerHTML = cats
          .map(
            (c) => `<tr><td><strong>${escaparHtml(c.nombre)}</strong></td><td>${c.id_categoria_padre ? 'Subcategoría' : 'Raíz'}</td><td class="texto-mono">${escaparHtml(c.slug)}</td><td><span class="estado-pill estado-pill--exito">${escaparHtml(c.estado)}</span></td><td>—</td></tr>`
          )
          .join('');
      } catch {}
    }

    document.querySelector('form[data-accion="guardar-categoria-admin"]')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!validarFormularioDOM(e.target)) return;
      try {
        const raw = Object.fromEntries(new FormData(e.target).entries());
        const nombre = validarTextoObligatorio(raw.nombre, 'Nombre de categoría', { min: 2, max: 120 });
        const id_categoria_padre = validarUUID(raw.id_categoria_padre, 'Categoría padre', { obligatorio: false });
        const descripcion = validarTextoOpcional(raw.descripcion, 'Descripción', { max: 500 });
        await adminNotifSvc.guardarCategoriaAdmin(ctx, { nombre, id_categoria_padre, descripcion });
        mostrarAviso('Categoría creada y registrada en bitácora.', 'exito');
        setTimeout(() => window.location.reload(), 500);
      } catch (err) {
        mostrarAviso(err.message, 'error');
      }
    });
  }

  // M10: Moderación de productos
  if (ruta.includes('/moderar-publicaciones.html') && ctx.esAdmin) {
    const tbodyMod = document.querySelector('.tabla-comercial tbody');
    if (tbodyMod) {
      try {
        const prods = await adminNotifSvc.listarProductosModeracion();
        tbodyMod.innerHTML = prods
          .map(
            (p) => `
          <tr>
            <td><strong>${escaparHtml(p.nombre)}</strong></td>
            <td>${escaparHtml(p.empresa?.nombre_comercial || '—')}</td>
            <td>${escaparHtml(p.categoria?.nombre || '—')}</td>
            <td><span class="estado-pill ${p.estado_publicacion === 'activo' ? 'estado-pill--exito' : 'estado-pill--advertencia'}">${escaparHtml(p.estado_publicacion)}</span></td>
            <td class="tabla-comercial__acciones">
              ${p.estado_publicacion !== 'activo' ? `<button type="button" class="boton boton--exito boton--pequeno" data-accion="aprobar-producto-admin" data-producto-id="${p.id_producto}">Aprobar</button>` : ''}
              <button type="button" class="boton boton--peligro boton--pequeno" data-accion="ocultar-producto-admin" data-producto-id="${p.id_producto}">Desactivar</button>
            </td>
          </tr>`
          )
          .join('');
      } catch {}
    }
  }

  // M11: Mensajería B2B en vivo
  if (ruta.includes('/mensajes.html')) {
    const contMsg = document.querySelector('.chat-mensajes');
    try {
      const mensajes = await adminNotifSvc.listarMensajesUsuario(ctx.perfil.id_usuario);
      if (contMsg && mensajes.length) {
        contMsg.innerHTML = mensajes
          .map(
            (m) =>
              `<div class="burbuja ${m.id_usuario_remitente === ctx.perfil.id_usuario ? 'burbuja--enviada' : 'burbuja--recibida'}"><strong>${escaparHtml(m.remitente?.nombre || 'Usuario')}:</strong><br>${escaparHtml(m.contenido)}</div>`
          )
          .join('');
      }
    } catch {}

    document.querySelector('form[data-accion="enviar-mensaje-b2b"]')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!validarFormularioDOM(e.target)) return;
      try {
        const contenido = validarTextoObligatorio(new FormData(e.target).get('contenido'), 'Mensaje', { min: 1, max: 2000 });
        await adminNotifSvc.enviarMensajeB2B(ctx, {
          id_usuario_destinatario: ctx.perfil.id_usuario === '30000000-0000-0000-0000-000000000001' ? '30000000-0000-0000-0000-000000000002' : '30000000-0000-0000-0000-000000000001',
          id_producto: '60000000-0000-0000-0000-000000000001',
          contenido
        });
        mostrarAviso('Mensaje enviado.', 'exito');
        setTimeout(() => window.location.reload(), 400);
      } catch (err) {
        mostrarAviso(err.message, 'error');
      }
    });
  }

  // M5/M6: Confirmación de pedido — carga productos reales seleccionados, direcciones y perfil fiscal
  const formConfPedido = document.getElementById('form-confirmacion-pedido');
  if (formConfPedido && ctx.empresa) {
    const paramsConf = new URLSearchParams(window.location.search);
    const provParam = paramsConf.get('proveedor');
    const itemsParamRaw = paramsConf.get('items') || '';
    const cuponParam = paramsConf.get('cupon') || '';
    const idsSeleccionadosParam = itemsParamRaw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    const selDir = document.getElementById('conf-direccion');
    const bloqueNuevaDir = document.getElementById('bloque-nueva-direccion');
    const inputCuponConf = document.getElementById('conf-cupon');
    const boxFiscal = document.getElementById('conf-datos-fiscales-box');
    const tituloProv = document.getElementById('conf-titulo-proveedor');
    const tbodyConf = document.getElementById('conf-tabla-productos');
    const btnConfirmarFormal = document.getElementById('btn-confirmar-pedido-formal');

    if (inputCuponConf && cuponParam) inputCuponConf.value = cuponParam;

    let grupoActivo = null;
    let itemsConfirmar = [];

    try {
      const [grupos, direcciones, df] = await Promise.all([
        cartSvc.obtenerCarritoAgrupadoPorProveedor(ctx),
        opsSvc.listarDireccionesEntrega(ctx.empresa.id_empresa),
        opsSvc.obtenerDatosFiscales(ctx.empresa.id_empresa)
      ]);

      grupoActivo = (provParam ? grupos.find((g) => g.proveedor.id_empresa === provParam) : null) || grupos[0] || null;
      if (grupoActivo) {
        itemsConfirmar =
          idsSeleccionadosParam.length > 0
            ? grupoActivo.items.filter((it) => idsSeleccionadosParam.includes(it.id_carrito_item))
            : grupoActivo.items;
      }

      if (tituloProv) {
        tituloProv.textContent = grupoActivo
          ? `2. Resumen financiero — ${grupoActivo.proveedor.nombre_comercial}`
          : '2. Resumen financiero';
      }

      if (tbodyConf) {
        if (!itemsConfirmar.length) {
          tbodyConf.innerHTML =
            '<tr><td colspan="4">No hay productos seleccionados para este pedido. <a href="carrito.html">Volver al carrito</a>.</td></tr>';
          if (btnConfirmarFormal) btnConfirmarFormal.disabled = true;
        } else {
          tbodyConf.innerHTML = itemsConfirmar
            .map(
              (it) => `
            <tr>
              <td><strong>${escaparHtml(it.nombre)}</strong>${it.variante ? `<br><span class="campo__ayuda">Variante: ${escaparHtml(it.variante)}</span>` : ''}</td>
              <td>${it.cantidad}</td>
              <td class="texto-derecha">${mxn(it.precio_unitario)}</td>
              <td class="texto-derecha">${mxn(it.subtotal)}</td>
            </tr>`
            )
            .join('');
        }
      }

      const recalcularTotalesConf = (descuento = 0) => {
        const sub = Math.round(itemsConfirmar.reduce((acc, it) => acc + Number(it.subtotal || 0), 0) * 100) / 100;
        const desc = Math.min(Number(descuento || 0), Math.max(0, sub - 0.01));
        const base = Math.max(0, sub - desc);
        const iva = Math.round(base * 0.16 * 100) / 100;
        const tot = Math.round((base + iva) * 100) / 100;
        const setTxt = (id, v) => {
          const el = document.getElementById(id);
          if (el) el.textContent = v;
        };
        setTxt('conf-subtotal', mxn(sub));
        setTxt('conf-descuento', `-${mxn(desc)}`);
        setTxt('conf-envio', mxn(0));
        setTxt('conf-iva', mxn(iva));
        setTxt('conf-total', `${mxn(tot)} MXN`);
      };

      let descuentoInicial = 0;
      if (cuponParam && grupoActivo && itemsConfirmar.length) {
        try {
          const sub = itemsConfirmar.reduce((acc, it) => acc + Number(it.subtotal || 0), 0);
          const resCup = await promoSvc.validarCuponProveedor(grupoActivo.proveedor.id_empresa, cuponParam, sub);
          descuentoInicial = resCup.descuento;
        } catch {}
      }
      recalcularTotalesConf(descuentoInicial);

      inputCuponConf?.addEventListener('change', async () => {
        const cod = inputCuponConf.value.trim();
        if (!cod || !grupoActivo || !itemsConfirmar.length) {
          recalcularTotalesConf(0);
          return;
        }
        try {
          const sub = itemsConfirmar.reduce((acc, it) => acc + Number(it.subtotal || 0), 0);
          const resCup = await promoSvc.validarCuponProveedor(grupoActivo.proveedor.id_empresa, cod, sub);
          recalcularTotalesConf(resCup.descuento);
          mostrarAviso(`Cupón ${cod.toUpperCase()} válido (-${mxn(resCup.descuento)}).`, 'exito');
        } catch (err) {
          recalcularTotalesConf(0);
          mostrarAviso(err.message, 'advertencia');
        }
      });

      const renderOpcionesDireccion = (lista, seleccionarId = null) => {
        if (!selDir) return;
        if (!lista.length) {
          selDir.innerHTML = '<option value="">Sin direcciones guardadas — agrega una nueva</option>';
          return;
        }
        selDir.innerHTML = lista
          .map(
            (d) =>
              `<option value="${d.id_direccion}" ${seleccionarId === d.id_direccion || (!seleccionarId && d.es_predeterminada) ? 'selected' : ''}>${escaparHtml(d.alias)} — ${escaparHtml(d.calle_numero)}, ${escaparHtml(d.ciudad)}, CP ${escaparHtml(d.codigo_postal)}</option>`
          )
          .join('');
      };

      renderOpcionesDireccion(direcciones);
      if (!direcciones.length && bloqueNuevaDir) {
        bloqueNuevaDir.style.display = 'block';
        const setDirVal = (id, v) => {
          const el = document.getElementById(id);
          if (el && v) el.value = String(v);
        };
        setDirVal('dir-alias', 'Dirección Principal');
        setDirVal('dir-destinatario', ctx.perfil.nombre);
        setDirVal('dir-telefono', normalizarTelefono10(ctx.perfil.telefono || ctx.empresa.telefono || ''));
        setDirVal('dir-calle', ctx.empresa.direccion);
        setDirVal('dir-ciudad', ctx.empresa.ciudad);
        setDirVal('dir-estado', ctx.empresa.estado);
      }

      document.getElementById('btn-mostrar-nueva-direccion')?.addEventListener('click', () => {
        if (bloqueNuevaDir) bloqueNuevaDir.style.display = bloqueNuevaDir.style.display === 'none' ? 'block' : 'none';
      });
      document.getElementById('btn-cancelar-nueva-direccion')?.addEventListener('click', () => {
        if (bloqueNuevaDir) bloqueNuevaDir.style.display = 'none';
      });
      document.getElementById('btn-guardar-nueva-direccion')?.addEventListener('click', async () => {
        try {
          const alias = validarTextoObligatorio(document.getElementById('dir-alias')?.value, 'Alias', { min: 2, max: 80 });
          const destinatario = validarTextoObligatorio(document.getElementById('dir-destinatario')?.value, 'Destinatario', { min: 3, max: 160 });
          const telRaw = normalizarTelefono10(document.getElementById('dir-telefono')?.value);
          if (telRaw.length !== 10) throw new Error('El teléfono de entrega debe tener exactamente 10 dígitos.');
          const cp = validarTextoObligatorio(document.getElementById('dir-cp')?.value, 'Código Postal', { min: 5, max: 5 });
          if (!/^[0-9]{5}$/.test(cp)) throw new Error('El código postal debe tener 5 dígitos numéricos.');
          const calle_numero = validarTextoObligatorio(document.getElementById('dir-calle')?.value, 'Calle y número', { min: 4, max: 220 });
          const colonia = validarTextoObligatorio(document.getElementById('dir-colonia')?.value, 'Colonia', { min: 2, max: 140 });
          const ciudad = validarTextoObligatorio(document.getElementById('dir-ciudad')?.value, 'Ciudad', { min: 2, max: 100 });
          const estado = validarTextoObligatorio(document.getElementById('dir-estado')?.value, 'Estado', { min: 2, max: 100 });

          const nueva = await opsSvc.crearDireccionEntrega(ctx.empresa.id_empresa, {
            alias,
            destinatario,
            telefono_contacto: telRaw,
            codigo_postal: cp,
            calle_numero,
            colonia,
            ciudad,
            estado,
            es_predeterminada: direcciones.length === 0
          });
          direcciones.push(nueva);
          renderOpcionesDireccion(direcciones, nueva.id_direccion);
          if (bloqueNuevaDir) bloqueNuevaDir.style.display = 'none';
          mostrarAviso('Dirección de entrega guardada.', 'exito');
        } catch (err) {
          mostrarAviso(err.message, 'error');
        }
      });

      if (boxFiscal) {
        if (df) {
          boxFiscal.innerHTML = `<strong>Datos fiscales congelados al confirmar (M9):</strong><br>RFC: <span class="texto-mono">${escaparHtml(df.rfc)}</span> · ${escaparHtml(df.razon_social)} · Régimen ${escaparHtml(df.regimen_fiscal)} · Uso CFDI ${escaparHtml(df.uso_cfdi)}. <a href="../impuestos/perfil-fiscal.html">Actualizar perfil fiscal</a>`;
        } else {
          boxFiscal.innerHTML = `<strong>Datos fiscales de tu empresa (M9):</strong><br>RFC: <span class="texto-mono">${escaparHtml(ctx.empresa.rfc)}</span> · ${escaparHtml(ctx.empresa.razon_social)}. <a href="../impuestos/perfil-fiscal.html">Completar régimen y uso CFDI</a>`;
        }
      }
    } catch (err) {
      mostrarAviso(`Error cargando confirmación: ${err.message}`, 'error');
    }

    formConfPedido.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!validarFormularioDOM(formConfPedido)) return;
      if (!grupoActivo || !itemsConfirmar.length) {
        mostrarAviso('No hay productos seleccionados para confirmar.', 'advertencia');
        return;
      }
      const fd = new FormData(formConfPedido);
      try {
        const idDir = validarUUID(fd.get('id_direccion_entrega'), 'Dirección de entrega');
        const cupon = validarTextoOpcional(fd.get('codigo_cupon'), 'Código de cupón', { max: 60 });
        const idsConfirmar = itemsConfirmar.map((it) => it.id_carrito_item);
        const res = await cartSvc.confirmarBloqueProveedor(
          grupoActivo.proveedor.id_empresa,
          idDir,
          cupon,
          0,
          idsConfirmar,
          ctx
        );
        await actualizarContadoresHeader(ctx);
        mostrarAviso(res.avisoFirma || 'Pedido confirmado y firmado.', 'exito');
        setTimeout(() => {
          window.location.href = `../pagos/registrar-pago.html?pedido=${res.id_pedido}`;
        }, 1200);
      } catch (err) {
        mostrarAviso(err.message, 'error');
      }
    });
  }

  const formSolicitudRfq = document.getElementById('form-solicitud-cotizacion');
  if (formSolicitudRfq) {
    try {
      const cats = await catSvc.listarCategoriasActivas();
      const selCat = formSolicitudRfq.querySelector('select[name="id_categoria"]');
      if (selCat && cats.length) {
        selCat.innerHTML = cats.map((c) => `<option value="${c.id_categoria}">${escaparHtml(c.nombre)}</option>`).join('');
      }
    } catch {}

    formSolicitudRfq.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!validarFormularioDOM(formSolicitudRfq)) return;
      try {
        const datosRfq = validarSolicitudCotizacionCampos(Object.fromEntries(new FormData(formSolicitudRfq).entries()));
        await cotPedSvc.crearSolicitudCotizacion(ctx, datosRfq);
        mostrarAviso('Solicitud de cotización publicada en Supabase.', 'exito');
        formSolicitudRfq.reset();
      } catch (err) {
        mostrarAviso(err.message, 'error');
      }
    });
  }

  document.querySelector('form[data-accion="enviar-propuesta-cotizacion"]')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!validarFormularioDOM(e.target)) return;
    try {
      const datosProp = validarPropuestaCotizacionCampos(Object.fromEntries(new FormData(e.target).entries()));
      const idSol = e.target.dataset.idSolicitud;
      if (!idSol) throw new Error('Selecciona una solicitud de cotización válida.');
      await cotPedSvc.enviarPropuestaCotizacion(ctx, { id_solicitud: idSol, ...datosProp });
      mostrarAviso('Cotización enviada correctamente.', 'exito');
      window.TrimexiUI?.cerrarModal('modal-responder-rfq');
    } catch (err) {
      mostrarAviso(err.message, 'error');
    }
  });

  document.getElementById('form-registrar-pago')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!validarFormularioDOM(e.target)) return;
    const fd = new FormData(e.target);
    if (fd.get('metodo_pago') === 'pasarela_externa') {
      document.getElementById('btn-pagar-pasarela')?.click();
      return;
    }
    const archivo = document.getElementById('pago-archivo')?.files?.[0] || null;
    try {
      window._trimexiVerificarGatePagoActual?.();
      const datosPago = validarPagoManualCampos(Object.fromEntries(fd.entries()), archivo);
      validarDocumentoPrivado(archivo);
      await opsSvc.registrarPagoComprobante(ctx, {
        ...datosPago,
        archivo
      });
      mostrarAviso('Comprobante registrado y enviado a conciliación del proveedor.', 'exito');
      setTimeout(() => {
        window.location.href = 'historial-pagos.html';
      }, 1000);
    } catch (err) {
      mostrarAviso(err.message, 'error');
    }
  });

  const formEnvio = document.getElementById('form-registro-envio');
  if (formEnvio && ctx.empresa) {
    const selPedEnvio = document.getElementById('envio-pedido');
    const infoCompradorEl = document.getElementById('envio-comprador-info');
    let pedidosEnvio = [];

    try {
      const todosProv = await cotPedSvc.listarPedidos(ctx.empresa.id_empresa, 'proveedor');
      pedidosEnvio = todosProv.filter((p) => ['pagado', 'en_preparacion', 'enviado', 'entregado'].includes(p.estado));
      if (selPedEnvio) {
        if (pedidosEnvio.length) {
          const pedidoUrl = new URLSearchParams(window.location.search).get('pedido');
          selPedEnvio.innerHTML = pedidosEnvio
            .map((p) => {
              const c = obtenerContactoCompradorPedido(p);
              return `<option value="${p.id_pedido}" ${p.id_pedido === pedidoUrl ? 'selected' : ''}>${escaparHtml(p.folio)} — ${escaparHtml(c.nombre)} (${escaparHtml(c.correo)}) · ${escaparHtml(c.empresa)}</option>`;
            })
            .join('');
        } else {
          selPedEnvio.innerHTML = '<option value="">Sin pedidos pagados listos para envío</option>';
        }
      }
      const pendientesPago = todosProv.filter((p) => p.estado === 'pendiente_pago');
      const actualizarInfoCompradorEnvio = () => {
        if (!infoCompradorEl || !selPedEnvio) return;
        const pedSel = pedidosEnvio.find((p) => p.id_pedido === selPedEnvio.value);
        if (!pedSel) {
          if (pendientesPago.length) {
            const listaFolios = pendientesPago.slice(0, 3).map((x) => `<span class="texto-mono">${escaparHtml(x.folio)}</span>`).join(', ');
            infoCompradorEl.innerHTML = `Tienes <strong>${pendientesPago.length}</strong> pedido(s) en <code>pendiente_pago</code> (${listaFolios}). <a href="../pagos/conciliacion-pagos.html">Concilia el pago aquí</a> para habilitar su envío y ver al comprador.`;
          } else {
            infoCompradorEl.textContent = 'Aún no hay pedidos pagados disponibles para envío.';
          }
          return;
        }
        const c = obtenerContactoCompradorPedido(pedSel);
        const dir = pedSel.direccion_entrega_snapshot || {};
        const dirTxt = dir.calle_numero ? `${dir.calle_numero}, ${dir.ciudad || ''} ${dir.codigo_postal || ''}` : 'Dirección confirmada en pedido';
        infoCompradorEl.innerHTML = `Comprador: <strong>${escaparHtml(c.nombre)}</strong> (${escaparHtml(c.correo)}) · ${escaparHtml(c.empresa)} · Destino: ${escaparHtml(dirTxt)}`;
      };
      selPedEnvio?.addEventListener('change', actualizarInfoCompradorEnvio);
      actualizarInfoCompradorEnvio();
    } catch {}

    formEnvio.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!validarFormularioDOM(formEnvio)) return;
      try {
        const datosEnvio = validarEnvioCampos(Object.fromEntries(new FormData(formEnvio).entries()));
        const pedSel = pedidosEnvio.find((p) => p.id_pedido === datosEnvio.id_pedido);
        const dir = pedSel?.direccion_entrega_snapshot || {};
        const dirStr = dir.calle_numero
          ? `${dir.calle_numero}, ${dir.colonia || ''}, ${dir.ciudad || ''}, ${dir.estado || ''}, CP ${dir.codigo_postal || ''}`
          : 'Dirección confirmada en pedido';
        await opsSvc.guardarEnvioProveedor({ ...datosEnvio, direccion_entrega: dirStr });
        mostrarAviso('Envío actualizado en Supabase y comprador notificado.', 'exito');
      } catch (err) {
        mostrarAviso(err.message, 'error');
      }
    });
  }

  const formDatosFiscales = document.getElementById('form-datos-fiscales');
  if (formDatosFiscales) {
    if (ctx?.empresa?.id_empresa) {
      try {
        const df = await opsSvc.obtenerDatosFiscales(ctx.empresa.id_empresa);
        if (df) {
          const setVal = (name, val) => {
            const el = formDatosFiscales.querySelector(`[name="${name}"]`);
            if (el && val !== undefined && val !== null) el.value = String(val);
          };
          setVal('rfc', df.rfc);
          setVal('razon_social', df.razon_social);
          setVal('regimen_fiscal', df.regimen_fiscal);
          setVal('codigo_postal', df.codigo_postal);
          setVal('uso_cfdi', df.uso_cfdi);
          setVal('correo_facturacion', df.correo_facturacion || '');
        }
      } catch {}
    }
    formDatosFiscales.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!validarFormularioDOM(formDatosFiscales)) return;
      try {
        const datos = validarDatosFiscalesCampos(Object.fromEntries(new FormData(formDatosFiscales).entries()));
        await opsSvc.guardarDatosFiscales(ctx.empresa.id_empresa, datos);
        mostrarAviso('Perfil fiscal guardado en Supabase.', 'exito');
      } catch (err) {
        mostrarAviso(err.message, 'error');
      }
    });
  }

  // Delegación global de acciones (todos los botones de auditoría conectados)
  document.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-accion]');
    if (!btn) return;
    const accion = btn.getAttribute('data-accion');

    try {
      if (accion === 'aprobar-proveedor-admin' && btn.dataset.empresaId) {
        btn.disabled = true;
        await adminNotifSvc.resolverVerificacionProveedor(ctx, btn.dataset.empresaId, 'verificado', 'Documentación verificada correctamente');
        mostrarAviso(`Proveedor ${btn.dataset.empresaNombre || ''} aprobado. Disponible en la pestaña Verificados.`, 'exito');
        if (window._trimexiRecargarProveedores) await window._trimexiRecargarProveedores();
        else setTimeout(() => window.location.reload(), 500);
      } else if (accion === 'abrir-rechazo-proveedor' && btn.dataset.empresaId) {
        window._trimexiAbrirRechazoProv?.(btn.dataset.empresaId, btn.dataset.empresaNombre || 'Proveedor');
      } else if (accion === 'confirmar-rechazo-proveedor-modal') {
        await window._trimexiConfirmarRechazoProv?.();
      } else if (accion === 'reabrir-proveedor-admin' && btn.dataset.empresaId) {
        await adminNotifSvc.resolverVerificacionProveedor(ctx, btn.dataset.empresaId, 'pendiente', 'Expediente reabierto para nueva revisión');
        mostrarAviso('Expediente movido nuevamente a Pendientes.', 'info');
        if (window._trimexiRecargarProveedores) await window._trimexiRecargarProveedores();
      } else if (accion === 'consultar-estado-pago-servidor' && btn.dataset.idPedido) {
        const estadoReal = await opsSvc.consultarEstadoPagoServidor(btn.dataset.idPedido);
        const est = estadoReal?.ultimo_pago?.estado || 'pendiente';
        mostrarAviso(`Estado verificado en servidor: pago ${est} · pedido ${estadoReal?.pedido?.estado || ''}.`, est === 'confirmado' ? 'exito' : 'info');
      } else if (accion === 'confirmar-pago-proveedor' && btn.dataset.pagoId) {
        btn.disabled = true;
        await opsSvc.conciliarPagoProveedor(btn.dataset.pagoId, 'confirmado');
        mostrarAviso('Pago confirmado. El pedido pasó a estado Pagado y ya está disponible en Registro de Envíos.', 'exito');
        setTimeout(() => window.location.reload(), 500);
      } else if (accion === 'confirmar-pedido-pago-directo' && btn.dataset.idPedido) {
        btn.disabled = true;
        await opsSvc.confirmarPedidoPagadoDirecto(ctx, btn.dataset.idPedido);
        mostrarAviso('Pago confirmado directamente. El pedido pasó a estado Pagado y ya aparece en Registro de Envíos.', 'exito');
        setTimeout(() => window.location.reload(), 500);
      } else if (accion === 'rechazar-pago-proveedor' && btn.dataset.pagoId) {
        const motivoRaw = window.prompt('Motivo obligatorio del rechazo del comprobante (mínimo 5 caracteres):');
        if (motivoRaw === null) return;
        const motivo = validarTextoObligatorio(motivoRaw, 'Motivo de rechazo', { min: 5, max: 500 });
        await opsSvc.conciliarPagoProveedor(btn.dataset.pagoId, 'rechazado', motivo);
        mostrarAviso('Pago rechazado y comprador notificado.', 'exito');
        setTimeout(() => window.location.reload(), 500);
      } else if (accion === 'ejecutar-cancelacion-pedido') {
        const txtMotivo = document.getElementById('motivo-cancelacion');
        const motivo = validarTextoObligatorio(txtMotivo?.value, 'Motivo de cancelación', { min: 5, max: 500 });
        const idPedido = btn.dataset.idPedido || new URLSearchParams(window.location.search).get('pedido');
        if (!idPedido) throw new Error('No se identificó el pedido a cancelar.');
        await cotPedSvc.cancelarPedido(idPedido, motivo);
        mostrarAviso('Pedido cancelado y stock liberado.', 'exito');
        window.TrimexiUI?.cerrarModal('modal-cancelar-pedido');
      } else if (accion === 'registrar-incidencia-devolucion') {
        const modalInc = document.getElementById('modal-incidencia');
        const tipo = modalInc?.querySelector('[name="tipo_incidencia"]')?.value;
        const motivo = validarTextoObligatorio(
          modalInc?.querySelector('[name="motivo_incidencia"]')?.value,
          'Descripción de incidencia',
          { min: 10, max: 1000 }
        );
        const idPedido = document.querySelector('[data-accion="confirmar-recepcion-mercancia"]')?.dataset?.idPedido || new URLSearchParams(window.location.search).get('pedido');
        if (!idPedido) throw new Error('Selecciona un pedido válido desde Mis Pedidos para reportar incidencia.');
        const ped = await cotPedSvc.obtenerDetallePedido(idPedido);
        await opsSvc.registrarIncidenciaDevolucion(ctx, {
          id_pedido: ped.id_pedido,
          id_empresa_proveedora: ped.id_empresa_proveedora,
          tipo_incidencia: tipo,
          motivo
        });
        mostrarAviso('Incidencia registrada y notificada.', 'exito');
        window.TrimexiUI?.cerrarModal('modal-incidencia');
      } else if (accion === 'ver-archivo-privado' && btn.dataset.bucket && btn.dataset.ruta) {
        const url = await opsSvc.obtenerUrlFirmadaPrivada(btn.dataset.bucket, btn.dataset.ruta);
        window.open(url, '_blank', 'noopener');
      } else if (accion === 'toggle-promocion' && btn.dataset.promocionId) {
        const nuevo = btn.dataset.estadoActual === 'activa' ? 'pausada' : 'activa';
        await promoSvc.cambiarEstadoPromocion(btn.dataset.promocionId, nuevo);
        mostrarAviso(`Promoción actualizada a ${nuevo}.`, 'exito');
        setTimeout(() => window.location.reload(), 400);
      } else if (accion === 'aprobar-producto-admin' && btn.dataset.productoId) {
        await adminNotifSvc.moderarProductoAdmin(ctx, btn.dataset.productoId, 'activo', 'Aprobado para catálogo público');
        mostrarAviso('Producto aprobado y visible en el catálogo.', 'exito');
        setTimeout(() => window.location.reload(), 500);
      } else if (accion === 'ocultar-producto-admin' && btn.dataset.productoId) {
        await adminNotifSvc.moderarProductoAdmin(ctx, btn.dataset.productoId, 'inactivo', 'Desactivado por moderación');
        mostrarAviso('Producto desactivado.', 'exito');
        setTimeout(() => window.location.reload(), 500);
      } else if (accion === 'eliminar-item-carrito' && btn.dataset.itemId) {
        await cartSvc.eliminarItemCarrito(btn.dataset.itemId);
        await actualizarContadoresHeader(ctx);
        mostrarAviso('Artículo eliminado del carrito.', 'exito');
        setTimeout(() => window.location.reload(), 400);
      } else if (accion === 'confirmar-recepcion-mercancia') {
        const idPedido = btn.dataset.idPedido;
        if (!idPedido) throw new Error('Selecciona un pedido entregado desde Mis Pedidos para confirmar recepción.');
        await opsSvc.confirmarRecepcionPedido(idPedido);
        mostrarAviso('Recepción confirmada. Pedido cerrado.', 'exito');
      } else if (accion === 'verificar-firma-transaccion') {
        const idFirma = btn.dataset.idFirma || '97000000-0000-0000-0000-000000000001';
        const res = await cotPedSvc.verificarFirmaTransaccion(idFirma);
        mostrarAviso(res.integridad_ok ? 'Integridad verificada (SHA-256 + ECDSA válidos).' : 'Alerta: discrepancia de integridad.', res.integridad_ok ? 'exito' : 'error');
      } else if (accion === 'marcar-todas-leidas') {
        await adminNotifSvc.marcarTodasNotificacionesLeidas(ctx.perfil.id_usuario);
        mostrarAviso('Notificaciones marcadas como leídas.', 'exito');
      }
    } catch (err) {
      mostrarAviso(err.message, 'error');
    }
  });
}

function vincularContactoAyuda(ctx) {
  const formContacto = document.getElementById('form-contacto-ayuda');
  if (!formContacto) return;

  const CLAVE_TICKETS = 'trimexi_consultas_soporte_v1';
  const resultadoEl = document.getElementById('ayuda-contacto-resultado');
  const historialEl = document.getElementById('ayuda-contacto-historial');

  const prellenar = (id, valor) => {
    const el = document.getElementById(id);
    if (el && !el.value && valor) el.value = String(valor).trim();
  };
  if (ctx?.perfil) {
    prellenar('contacto-nombre', ctx.perfil.nombre);
    prellenar('contacto-correo', ctx.perfil.correo);
    if (ctx.perfil.telefono) {
      const tel = String(ctx.perfil.telefono).replace(/\D/g, '').slice(-10);
      if (tel.length === 10) prellenar('contacto-telefono', tel);
    }
  }
  if (ctx?.empresa) {
    prellenar('contacto-empresa', ctx.empresa.nombre_comercial || ctx.empresa.razon_social);
  }

  const leerTickets = () => {
    try {
      const raw = localStorage.getItem(CLAVE_TICKETS);
      const lista = raw ? JSON.parse(raw) : [];
      return Array.isArray(lista) ? lista : [];
    } catch {
      return [];
    }
  };

  const renderizarHistorial = () => {
    if (!historialEl) return;
    const lista = leerTickets();
    if (!lista.length) {
      historialEl.innerHTML = '';
      return;
    }
    historialEl.innerHTML = `
      <h3 style="font-size:1rem; margin-bottom:0.5rem;">Tus consultas registradas en este navegador</h3>
      <div class="tabla-contenedor">
        <table class="tabla-comercial">
          <thead>
            <tr><th>Folio</th><th>Fecha</th><th>Tema</th><th>Resumen</th><th>Estado</th></tr>
          </thead>
          <tbody>
            ${lista
              .slice(0, 5)
              .map(
                (t) => `
              <tr>
                <td class="texto-mono"><strong>${escaparHtml(t.folio)}</strong></td>
                <td>${escaparHtml(String(t.fecha).slice(0, 10))}</td>
                <td>${escaparHtml(t.tema)}</td>
                <td>${escaparHtml(t.mensaje.slice(0, 90))}${t.mensaje.length > 90 ? '…' : ''}</td>
                <td><span class="estado-pill estado-pill--advertencia">${escaparHtml(t.estado)}</span></td>
              </tr>`
              )
              .join('')}
          </tbody>
        </table>
      </div>`;
  };
  renderizarHistorial();

  formContacto.addEventListener('submit', (e) => {
    e.preventDefault();
    if (!validarFormularioDOM(formContacto)) return;
    try {
      const fd = new FormData(formContacto);
      const nombre = validarTextoObligatorio(fd.get('nombre'), 'Nombre completo', { min: 3, max: 120 });
      const correo = validarCorreo(fd.get('correo'), 'Correo electrónico de contacto');
      const telRaw = String(fd.get('telefono') ?? '').trim();
      const telefono = telRaw ? normalizarTelefono10(telRaw, 'Teléfono de contacto') : null;
      const empresa = validarTextoOpcional(fd.get('empresa'), 'Empresa / Razón Social', { max: 150 });
      const tema = validarTextoObligatorio(fd.get('tema'), 'Tema de tu consulta', { min: 2, max: 80 });
      const referencia = validarTextoOpcional(fd.get('referencia'), 'Folio o SKU relacionado', { max: 60 });
      const mensaje = validarTextoObligatorio(fd.get('mensaje'), 'Duda específica', { min: 15, max: 1200 });

      const folio = `SOP-${new Date().getFullYear()}-${String(Date.now()).slice(-6)}`;
      const ticket = {
        folio,
        fecha: new Date().toISOString(),
        nombre,
        correo,
        telefono,
        empresa,
        tema,
        referencia,
        mensaje,
        estado: 'Recibido'
      };

      const actuales = leerTickets();
      actuales.unshift(ticket);
      localStorage.setItem(CLAVE_TICKETS, JSON.stringify(actuales.slice(0, 10)));

      if (resultadoEl) {
        resultadoEl.style.display = 'block';
        resultadoEl.className = 'alerta alerta--exito';
        resultadoEl.innerHTML = `
          <strong>Consulta registrada con folio <span class="texto-mono">${escaparHtml(folio)}</span></strong><br>
          Tema: <strong>${escaparHtml(tema)}</strong> · Te responderemos al correo <strong>${escaparHtml(correo)}</strong> en menos de 24 horas hábiles.
          ${referencia ? `<br>Referencia vinculada: <span class="texto-mono">${escaparHtml(referencia)}</span>.` : ''}`;
      }

      formContacto.reset();
      if (ctx?.perfil) {
        prellenar('contacto-nombre', ctx.perfil.nombre);
        prellenar('contacto-correo', ctx.perfil.correo);
      }
      renderizarHistorial();
      mostrarAviso(`Consulta ${folio} enviada correctamente.`, 'exito');
    } catch (err) {
      mostrarAviso(err.message, 'error');
    }
  });
}

function descargarArchivoBytes(bytes, nombreArchivo, mime = 'application/pdf') {
  const blob = new Blob([bytes], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = nombreArchivo;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

async function vincularPerfilTerminosYActualizacion(ctx) {
  const tbodyPerf = document.getElementById('perfil-tbody-aceptaciones');
  const estadoPerf = document.getElementById('perfil-terminos-estado');

  if (ctx?.perfil?.id_usuario) {
    try {
      const check = await terminosSvc.verificarAceptacionVigenteUsuario(ctx);
      if (tbodyPerf) {
        const lista = await terminosSvc.listarAceptacionesUsuario(ctx.perfil.id_usuario);
        tbodyPerf.innerHTML = lista.length
          ? lista
              .map(
                (a) => `
              <tr>
                <td>${escaparHtml(a.tipo_aceptacion)}</td>
                <td class="texto-mono"><strong>${escaparHtml(a.version_aceptada)}</strong></td>
                <td class="texto-mono" style="font-size:0.78rem;">${escaparHtml(String(a.hash_aceptado || '').slice(0, 20))}…</td>
                <td>${escaparHtml(formatearFechaHoraLocal(a.fecha_aceptacion))}</td>
                <td><span class="estado-pill ${a.estado_aceptacion === 'aceptado' ? 'estado-pill--exito' : 'estado-pill--advertencia'}">${escaparHtml(a.estado_aceptacion)}</span></td>
              </tr>`
              )
              .join('')
          : '<tr><td colspan="5">Aún no hay aceptaciones registradas en este perfil.</td></tr>';
      }
      if (estadoPerf && check.version_vigente) {
        estadoPerf.innerHTML = check.requiere_aceptacion
          ? `Existe una nueva versión vigente (<strong class="texto-mono">${escaparHtml(check.version_vigente.version)}</strong>) pendiente de aceptación.`
          : `Estás al día con los Términos vigentes (<strong class="texto-mono">${escaparHtml(check.version_vigente.version)}</strong>).`;
      }

      // Mostrar aviso de actualización SOLO si el usuario tiene sesión y existe una versión nueva aún no aceptada
      // (no aparece en inicios de sesión normales si la versión vigente ya fue aceptada; tampoco interrumpe login/registro).
      const ruta = window.location.pathname;
      const esAuth = ruta.includes('/iniciar-sesion.html') || ruta.includes('/registro.html') || ruta.includes('/terminos-condiciones.html');
      if (!esAuth && check.requiere_aceptacion && check.aceptacion_actual && check.version_vigente) {
        const idBanner = 'banner-actualizacion-terminos';
        if (!document.getElementById(idBanner)) {
          const contMain = document.querySelector('.panel-contenido') || document.querySelector('main .contenedor');
          if (contMain) {
            const box = document.createElement('div');
            box.id = idBanner;
            box.className = 'alerta alerta--advertencia';
            box.style.marginBottom = '1rem';
            box.innerHTML = `
              <strong>Actualización de Términos y Condiciones (${escaparHtml(check.version_vigente.version)}):</strong>
              ${escaparHtml(check.version_vigente.descripcion_cambios || 'Se publicó una versión actualizada de las condiciones generales.')}
              <div style="margin-top:0.5rem; display:flex; gap:0.5rem; flex-wrap:wrap; align-items:center;">
                <a href="${ruta.includes('/paginas/') ? '../legal/terminos-condiciones.html' : 'paginas/legal/terminos-condiciones.html'}" class="boton boton--borde boton--pequeno" target="_blank" rel="noopener">Leer versión ${escaparHtml(check.version_vigente.version)}</a>
                <button type="button" class="boton boton--primario boton--pequeno" id="btn-aceptar-actualizacion-terminos">Aceptar nueva versión (${escaparHtml(check.version_vigente.version)})</button>
              </div>`;
            contMain.prepend(box);
            document.getElementById('btn-aceptar-actualizacion-terminos')?.addEventListener('click', async () => {
              try {
                await terminosSvc.registrarAceptacionTerminos(ctx, {
                  tipo_aceptacion: 'actualizacion_terminos',
                  termino: check.version_vigente,
                  texto_declaracion: TEXTO_DECLARACION_REGISTRO
                });
                box.remove();
                mostrarAviso(`Versión ${check.version_vigente.version} aceptada con evidencia SHA-256.`, 'exito');
              } catch (err) {
                mostrarAviso(err.message, 'error');
              }
            });
          }
        }
      }
    } catch {}
  }
}

async function vincularPaginaTerminosPublica() {
  if (!window.location.pathname.includes('/terminos-condiciones.html')) return;
  const selVer = document.getElementById('term-selector-version');
  const tituloEl = document.getElementById('term-publico-titulo');
  const metaEl = document.getElementById('term-publico-meta');
  const estadoEl = document.getElementById('term-publico-estado');
  const hashEl = document.getElementById('term-publico-hash');
  const cambiosEl = document.getElementById('term-publico-cambios');
  const contenidoEl = document.getElementById('term-publico-contenido');
  const btnPdf = document.getElementById('btn-descargar-terminos-pdf');

  try {
    const versiones = await terminosSvc.listarVersionesTerminos('terminos_generales');
    let actual = versiones.find((v) => v.estado === 'vigente') || versiones[0];

    const renderVersion = (t) => {
      if (!t) return;
      actual = t;
      if (tituloEl) tituloEl.textContent = t.titulo;
      if (metaEl) {
        metaEl.textContent = `Versión ${t.version} · Publicado: ${formatearFechaSoloLocal(t.fecha_publicacion)} · Vigencia: ${formatearFechaSoloLocal(t.fecha_vigencia)}`;
      }
      if (estadoEl) {
        estadoEl.textContent = t.estado === 'vigente' ? 'Vigente' : t.estado === 'sustituido' ? 'Sustituida (Histórica)' : t.estado;
        estadoEl.className = `estado-pill ${t.estado === 'vigente' ? 'estado-pill--exito' : 'estado-pill--neutro'}`;
      }
      if (hashEl) hashEl.textContent = t.hash_documento || '—';
      if (cambiosEl) cambiosEl.textContent = t.descripcion_cambios || '—';
      if (contenidoEl) contenidoEl.textContent = t.contenido;
    };

    if (selVer && versiones.length) {
      selVer.innerHTML = versiones
        .map(
          (v) =>
            `<option value="${v.id_termino}" ${actual && v.id_termino === actual.id_termino ? 'selected' : ''}>${escaparHtml(v.version)} — ${escaparHtml(v.estado.toUpperCase())} (${formatearFechaSoloLocal(v.fecha_publicacion)})</option>`
        )
        .join('');
      selVer.addEventListener('change', () => {
        const encontrada = versiones.find((v) => v.id_termino === selVer.value);
        if (encontrada) renderVersion(encontrada);
      });
    }
    renderVersion(actual);

    btnPdf?.addEventListener('click', () => {
      if (!actual) return;
      const bytes = generarPdfTerminosBytes(actual);
      descargarArchivoBytes(bytes, `Trimexi_Terminos_${actual.version}.pdf`);
    });
  } catch (err) {
    if (contenidoEl) contenidoEl.textContent = `No se pudieron cargar los términos: ${err.message}`;
  }
}

async function vincularPaginaContratoYFirma(ctx) {
  if (!window.location.pathname.includes('/contrato-firma.html') || !ctx?.empresa) return;

  const params = new URLSearchParams(window.location.search);
  const pedidoParam = params.get('pedido') || '';
  const selPed = document.getElementById('ctr-selector-pedido');
  const badgeEstado = document.getElementById('ctr-estado-badge');
  const avisoPolitica = document.getElementById('ctr-politica-aviso');
  const rolSelect = document.getElementById('ctr-rol-firmante');

  let pedidosTodos = [];
  let pedidoActual = null;
  let contratoActual = null;
  let firmasActuales = [];
  let identidadDemo = null;

  try {
    const [pComp, pProv] = await Promise.all([
      cotPedSvc.listarPedidos(ctx.empresa.id_empresa, 'comprador'),
      ctx.esProveedor ? cotPedSvc.listarPedidos(ctx.empresa.id_empresa, 'proveedor') : Promise.resolve([])
    ]);
    const vistos = new Set();
    pedidosTodos = [...(pComp || []), ...(pProv || [])].filter((p) => {
      if (vistos.has(p.id_pedido)) return false;
      vistos.add(p.id_pedido);
      return true;
    });
  } catch (err) {
    mostrarAviso(`Error cargando pedidos: ${err.message}`, 'error');
  }

  const refrescarIdentidadDemo = (rol) => {
    identidadDemo = generarIdentidadDemo({
      nombre: ctx.perfil?.nombre,
      rfc: ctx.empresa?.rfc,
      empresa: ctx.empresa?.razon_social || ctx.empresa?.nombre_comercial,
      rol
    });
    const elCert = document.getElementById('demo-cert-detalle');
    if (elCert) {
      const c = identidadDemo.certificado;
      elCert.innerHTML = `
        <strong>Titular demostrativo:</strong> ${escaparHtml(c.titular_demostrativo)}<br>
        <strong>RFC demostración:</strong> <span class="texto-mono">${escaparHtml(c.rfc_demostrativo)}</span><br>
        <strong>ID certificado:</strong> <span class="texto-mono">${escaparHtml(c.identificador_certificado)}</span><br>
        <strong>Generado:</strong> ${escaparHtml(formatearFechaHoraLocal(c.fecha_generacion))} · <strong>Estado:</strong> ${escaparHtml(c.estado)}`;
    }
  };

  const renderizarContratoActual = async (ped) => {
    pedidoActual = ped;
    if (!ped) return;

    const esComp = ped.id_empresa_compradora === ctx.empresa.id_empresa;
    const esVend = ped.id_empresa_proveedora === ctx.empresa.id_empresa;
    if (rolSelect) {
      const optComp = rolSelect.querySelector('option[value="comprador"]');
      const optVend = rolSelect.querySelector('option[value="vendedor"]');
      if (optComp) optComp.disabled = !esComp;
      if (optVend) optVend.disabled = !esVend;
      if (esVend && !esComp) rolSelect.value = 'vendedor';
      else rolSelect.value = 'comprador';
    }
    refrescarIdentidadDemo(rolSelect?.value || 'comprador');

    const evalRes = await contratosSvc.evaluarRequisitoContratoPedido(ctx, ped);
    contratoActual = evalRes.contrato;
    firmasActuales = evalRes.firmas || [];

    if (avisoPolitica) {
      const estadoFirmasTxt = `Comprador: ${evalRes.firmado_comprador ? '✓ Firmó' : '✗ Pendiente'}${evalRes.requiere_doble_firma ? ` · Vendedor: ${evalRes.firmado_vendedor ? '✓ Firmó' : '✗ Pendiente'}` : ''}`;
      avisoPolitica.className = !evalRes.requiere_contrato || evalRes.firmas_completas ? 'alerta alerta--exito' : 'alerta alerta--advertencia';
      avisoPolitica.innerHTML = evalRes.requiere_contrato
        ? evalRes.firmas_completas
          ? `<strong>Firmas obligatorias completadas (${estadoFirmasTxt}).</strong> El pedido ya está habilitado para continuar al pago (sujeto a aceptación comercial).`
          : `<strong>Contrato y firma requeridos (Política comercial ≥ ${mxn(evalRes.monto_minimo_contrato)}):</strong> ${estadoFirmasTxt}. El comprador no podrá pagar hasta completar ${evalRes.requiere_doble_firma ? 'las firmas de comprador y vendedor (el vendedor debe firmar desde su cuenta o el Admin puede cambiar a "Solo Comprador")' : 'la firma del comprador'}.`
        : `<strong>Pedido debajo del umbral (${mxn(evalRes.monto_minimo_contrato)}):</strong> No es obligatorio firmar contrato para pagar (${estadoFirmasTxt}), pero puedes generar y firmar un contrato demostrativo si ambas partes lo desean.`;
    }

    const estKey = contratoActual?.estado || 'pendiente_generacion';
    if (badgeEstado) {
      badgeEstado.textContent = ETIQUETAS_ESTADO_CONTRATO[estKey] || estKey;
      badgeEstado.className = `estado-pill ${
        estKey === 'firma_validada_demostrativo' || estKey === 'firmado_ambas_partes'
          ? 'estado-pill--exito'
          : ['contrato_rechazado', 'contrato_cancelado', 'firma_no_valida'].includes(estKey)
            ? 'estado-pill--error'
            : 'estado-pill--advertencia'
      }`;
    }

    const snap = contratoActual?.snapshot_datos || contratosSvc.construirSnapshotContrato(ped, {}, 1);
    const setTxt = (id, v) => {
      const el = document.getElementById(id);
      if (el) el.textContent = v;
    };
    setTxt('ctr-folio', contratoActual?.folio_contrato || 'Sin generar aún');
    setTxt('ctr-pedido-folio', ped.folio);
    setTxt('ctr-total', `${mxn(ped.total)} MXN`);
    setTxt('ctr-hash', contratoActual ? `v${contratoActual.version} · ${contratoActual.hash_documento}` : 'Se calculará al congelar PDF');

    const elComp = document.getElementById('ctr-comprador-detalle');
    const elVend = document.getElementById('ctr-vendedor-detalle');
    if (elComp) {
      elComp.innerHTML = `${escaparHtml(snap.comprador?.razon_social || '[Pendiente de configuración]')}<br>RFC: <span class="texto-mono">${escaparHtml(snap.comprador?.rfc || '[Pendiente]')}</span> · Rep.: ${escaparHtml(snap.comprador?.representante || '[Pendiente]')}<br>Domicilio: ${escaparHtml(snap.comprador?.domicilio || '[Pendiente de configuración]')}`;
    }
    if (elVend) {
      elVend.innerHTML = `${escaparHtml(snap.vendedor?.razon_social || '[Pendiente de configuración]')}<br>RFC: <span class="texto-mono">${escaparHtml(snap.vendedor?.rfc || '[Pendiente]')}</span> · Rep.: ${escaparHtml(snap.vendedor?.representante || '[Pendiente]')}<br>Domicilio: ${escaparHtml(snap.vendedor?.domicilio || '[Pendiente de configuración]')}`;
    }

    const elProds = document.getElementById('ctr-resumen-productos');
    if (elProds) {
      const listaProds = (snap.productos || []).map((p, idx) => {
        const detReal = (ped.detalles || [])[idx] || {};
        const cant = Number(p.cantidad || detReal.cantidad || 0);
        const pu = Number(p.precio_unitario || detReal.precio_unitario || 0);
        const sub = Number(p.subtotal || detReal.subtotal || cant * pu);
        return { ...p, cantidad: cant, precio_unitario: pu, subtotal: sub };
      });
      elProds.innerHTML = `
        <div class="tabla-envoltura">
          <table class="tabla-comercial">
            <thead><tr><th>Producto</th><th>Cant.</th><th class="texto-derecha">Unitario</th><th class="texto-derecha">Importe</th></tr></thead>
            <tbody>
              ${listaProds
                .map(
                  (p) =>
                    `<tr><td><strong>${escaparHtml(p.nombre || 'Producto')}</strong>${p.variante ? ` (${escaparHtml(p.variante)})` : ''}</td><td>${p.cantidad} ${escaparHtml(p.unidad_medida || 'pzs')}</td><td class="texto-derecha">${mxn(p.precio_unitario)}</td><td class="texto-derecha">${mxn(p.subtotal)}</td></tr>`
                )
                .join('')}
            </tbody>
          </table>
        </div>
        <div class="resumen-financiero" style="margin-top:0.75rem;">
          <div class="resumen-financiero__fila"><span>Subtotal</span><span>${mxn(snap.subtotal ?? ped.subtotal)}</span></div>
          <div class="resumen-financiero__fila"><span>Descuento</span><span>-${mxn(snap.descuento ?? ped.descuento)}</span></div>
          <div class="resumen-financiero__fila"><span>Envío</span><span>${mxn(snap.envio ?? ped.envio)}</span></div>
          <div class="resumen-financiero__fila"><span>IVA (16%)</span><span>${mxn(snap.iva ?? ped.iva)}</span></div>
          <div class="resumen-financiero__fila resumen-financiero__total"><span>Total (${escaparHtml(snap.moneda || 'MXN')})</span><span>${mxn(snap.total ?? ped.total)}</span></div>
        </div>`;
    }

    const hayContrato = Boolean(contratoActual);
    const hayFirmas = firmasActuales.length > 0;
    const btnDescCtr = document.getElementById('btn-descargar-contrato-pdf');
    const btnDescConst = document.getElementById('btn-descargar-constancia-pdf');
    const btnVerif = document.getElementById('btn-verificar-integridad');
    const btnRech = document.getElementById('btn-rechazar-contrato');
    const btnIrPago = document.getElementById('ctr-btn-ir-pago');
    const btnGen = document.getElementById('btn-generar-contrato');

    if (btnDescCtr) btnDescCtr.disabled = !hayContrato;
    if (btnDescConst) btnDescConst.disabled = !hayContrato || !hayFirmas;
    if (btnVerif) btnVerif.disabled = !hayContrato || !hayFirmas;
    if (btnRech) btnRech.disabled = !hayContrato || ['contrato_rechazado', 'contrato_cancelado', 'sustituido_nueva_version'].includes(estKey);
    if (btnGen) btnGen.textContent = hayContrato ? 'Generar nueva versión (si hubo cambios)' : 'Generar y congelar contrato PDF';
    if (btnIrPago) {
      btnIrPago.href = `../pagos/registrar-pago.html?pedido=${encodeURIComponent(ped.id_pedido)}`;
      btnIrPago.style.display =
        esComp && ped.estado === 'pendiente_pago' && evalRes.firmas_completas ? 'inline-flex' : 'none';
    }

    const tbodyFirmas = document.getElementById('ctr-tbody-firmas');
    if (tbodyFirmas) {
      tbodyFirmas.innerHTML = firmasActuales.length
        ? firmasActuales
            .map(
              (f) => `
            <tr>
              <td><strong>${escaparHtml(f.tipo_firmante.toUpperCase())}</strong></td>
              <td>${escaparHtml(f.nombre_firmante)}<br><span class="campo__ayuda texto-mono">${escaparHtml(f.rfc_firmante)}</span></td>
              <td class="texto-mono">${escaparHtml(f.certificado_demo_id)}<br><span class="campo__ayuda">${escaparHtml(f.algoritmo)}</span></td>
              <td class="texto-mono" style="font-size:0.75rem;">${escaparHtml(String(f.hash_documento).slice(0, 18))}…</td>
              <td>${escaparHtml(formatearFechaHoraLocal(f.fecha_firma))}<br><span class="campo__ayuda">Registro sistema (no timestamp SAT)</span></td>
              <td><span class="estado-pill ${f.resultado_verificacion ? 'estado-pill--exito' : 'estado-pill--error'}">${f.resultado_verificacion ? 'Validada (Modo Demo)' : 'No válida'}</span></td>
            </tr>`
            )
            .join('')
        : '<tr><td colspan="6">Sin firmas registradas sobre esta versión.</td></tr>';
    }

    const tbodyHist = document.getElementById('ctr-tbody-historial');
    if (tbodyHist) {
      const versiones = await contratosSvc.obtenerContratosPorPedido(ped.id_pedido);
      const hist = contratoActual ? await contratosSvc.listarHistorialContrato(contratoActual.id_contrato) : [];
      const filasHist = [
        ...hist.map((h) => ({
          ver: `v${contratoActual.version} (Evento)`,
          est: ETIQUETAS_ESTADO_CONTRATO[h.estado_nuevo] || h.estado_nuevo,
          desc: h.descripcion,
          fecha: h.fecha_evento
        })),
        ...versiones
          .filter((v) => !contratoActual || v.id_contrato !== contratoActual.id_contrato)
          .map((v) => ({
            ver: `v${v.version} (${v.folio_contrato})`,
            est: ETIQUETAS_ESTADO_CONTRATO[v.estado] || v.estado,
            desc: `Versión histórica conservada · SHA-256: ${v.hash_documento}`,
            fecha: v.fecha_generacion
          }))
      ];
      tbodyHist.innerHTML = filasHist.length
        ? filasHist
            .map(
              (x) => `
            <tr>
              <td class="texto-mono">${escaparHtml(x.ver)}</td>
              <td>${escaparHtml(x.est)}</td>
              <td>${escaparHtml(x.desc)}</td>
              <td>${escaparHtml(formatearFechaHoraLocal(x.fecha))}</td>
            </tr>`
            )
            .join('')
        : '<tr><td colspan="4">Sin eventos registrados todavía.</td></tr>';
    }
  };

  if (selPed) {
    if (pedidosTodos.length) {
      const objetivo = pedidosTodos.find((p) => p.id_pedido === pedidoParam) || pedidosTodos[0];
      selPed.innerHTML = pedidosTodos
        .map(
          (p) =>
            `<option value="${p.id_pedido}" ${objetivo && p.id_pedido === objetivo.id_pedido ? 'selected' : ''}>${escaparHtml(p.folio)} — ${escaparHtml(obtenerResumenProductosPedido(p))} (${mxn(p.total)})</option>`
        )
        .join('');
      selPed.addEventListener('change', async () => {
        const p = pedidosTodos.find((x) => x.id_pedido === selPed.value);
        if (p) await renderizarContratoActual(p);
      });
      await renderizarContratoActual(objetivo);
    } else {
      selPed.innerHTML = '<option value="">No tienes pedidos disponibles</option>';
    }
  }

  rolSelect?.addEventListener('change', () => refrescarIdentidadDemo(rolSelect.value));
  document.getElementById('btn-regenerar-identidad-demo')?.addEventListener('click', () => {
    refrescarIdentidadDemo(rolSelect?.value || 'comprador');
    mostrarAviso('Nueva identidad JSON de demostración generada en memoria.', 'exito');
  });
  document.getElementById('btn-descargar-cert-demo')?.addEventListener('click', () => {
    if (!identidadDemo) return;
    descargarArchivoBytes(
      new TextEncoder().encode(JSON.stringify(identidadDemo.certificado, null, 2)),
      'certificado-demo.json',
      'application/json'
    );
  });
  document.getElementById('btn-descargar-llave-demo')?.addEventListener('click', () => {
    if (!identidadDemo) return;
    descargarArchivoBytes(
      new TextEncoder().encode(JSON.stringify(identidadDemo.llave, null, 2)),
      'llave-demo.enc.json',
      'application/json'
    );
  });

  document.getElementById('input-cert-demo-archivo')?.addEventListener('change', async (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    try {
      const parsed = await validarArchivoDemo(f, 'certificado');
      identidadDemo.certificado = parsed;
      mostrarAviso('certificado-demo.json validado correctamente.', 'exito');
    } catch (err) {
      e.target.value = '';
      mostrarAviso(err.message, 'error');
    }
  });
  document.getElementById('input-llave-demo-archivo')?.addEventListener('change', async (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    try {
      const parsed = await validarArchivoDemo(f, 'llave');
      identidadDemo.llave = parsed;
      mostrarAviso('llave-demo.enc.json validado correctamente.', 'exito');
    } catch (err) {
      e.target.value = '';
      mostrarAviso(err.message, 'error');
    }
  });

  document.getElementById('btn-generar-contrato')?.addEventListener('click', async () => {
    if (!pedidoActual) return;
    try {
      const forzar = Boolean(contratoActual);
      await contratosSvc.generarContratoCompraventa(ctx, pedidoActual, { forzarNuevaVersion: forzar });
      await renderizarContratoActual(pedidoActual);
      mostrarAviso(forzar ? 'Nueva versión del contrato PDF generada y congelada.' : 'Contrato PDF generado y congelado con huella SHA-256.', 'exito');
    } catch (err) {
      mostrarAviso(err.message, 'error');
    }
  });

  document.getElementById('btn-descargar-contrato-pdf')?.addEventListener('click', () => {
    if (!contratoActual) return;
    const bytes = base64ToBytes(contratoActual.pdf_base64);
    descargarArchivoBytes(bytes, `${contratoActual.folio_contrato}.pdf`);
  });

  document.getElementById('btn-descargar-constancia-pdf')?.addEventListener('click', () => {
    if (!contratoActual) return;
    const bytes = contratosSvc.generarBytesConstanciaContrato(contratoActual, firmasActuales);
    descargarArchivoBytes(bytes, `Constancia_Demo_${contratoActual.folio_contrato}.pdf`);
  });

  document.getElementById('btn-firmar-contrato-demo')?.addEventListener('click', async () => {
    if (!pedidoActual) return;
    const claveDemo = document.getElementById('ctr-clave-demo')?.value || '';
    const tipoFirmante = rolSelect?.value || 'comprador';
    try {
      if (!contratoActual) {
        contratoActual = await contratosSvc.generarContratoCompraventa(ctx, pedidoActual);
      }
      const resFirma = await contratosSvc.firmarContratoDemostrativo(ctx, {
        contrato: contratoActual,
        pedido: pedidoActual,
        tipo_firmante: tipoFirmante,
        certificadoDemo: identidadDemo?.certificado,
        claveDemo
      });
      const inpClave = document.getElementById('ctr-clave-demo');
      if (inpClave) inpClave.value = '';
      await renderizarContratoActual(pedidoActual);
      const faltaOtraParte = resFirma?.contrato?.estado === 'pendiente_firma_vendedor' || resFirma?.contrato?.estado === 'pendiente_firma_comprador';
      mostrarAviso(
        faltaOtraParte
          ? `Firma demostrativa de ${tipoFirmante} validada por Web Crypto. Falta la firma de la otra parte para habilitar el pago.`
          : `Firma demostrativa de ${tipoFirmante} completada y verificada por Web Crypto sobre el PDF exacto.`,
        'exito'
      );
    } catch (err) {
      mostrarAviso(err.message, 'error');
    }
  });

  document.getElementById('btn-verificar-integridad')?.addEventListener('click', async () => {
    if (!contratoActual) return;
    try {
      const res = await contratosSvc.verificarContratoIntegridad(contratoActual, firmasActuales);
      const box = document.getElementById('ctr-verificacion-resultado');
      if (box) {
        box.style.display = 'block';
        box.className = `alerta ${res.todas_validas ? 'alerta--exito' : 'alerta--error'}`;
        box.innerHTML = `
          <strong>${res.todas_validas ? 'Integridad y firmas verificadas correctamente (Web Crypto ECDSA P-256 + SHA-256)' : 'Alerta: Falló la verificación de integridad'}</strong>
          <ul style="margin-top:0.35rem; padding-left:1.1rem; list-style:disc;">
            ${res.resultados.map((r) => `<li>${escaparHtml(r.firma.tipo_firmante)} (${escaparHtml(r.firma.nombre_firmante)}): ${escaparHtml(r.motivo)}</li>`).join('')}
          </ul>`;
      }
    } catch (err) {
      mostrarAviso(err.message, 'error');
    }
  });

  document.getElementById('btn-rechazar-contrato')?.addEventListener('click', async () => {
    if (!contratoActual) return;
    const motivo = window.prompt('Motivo obligatorio para rechazar/cancelar esta versión del contrato (mínimo 5 caracteres):');
    if (motivo === null) return;
    try {
      await contratosSvc.rechazarOCancelarContrato(ctx, contratoActual, 'contrato_rechazado', motivo);
      await renderizarContratoActual(pedidoActual);
      mostrarAviso('Contrato marcado como rechazado en el historial inmutable.', 'advertencia');
    } catch (err) {
      mostrarAviso(err.message, 'error');
    }
  });
}

async function vincularPanelAdminTerminos(ctx) {
  if (!window.location.pathname.includes('/gestionar-terminos.html') || !ctx?.esAdmin) return;

  const formPol = document.getElementById('form-politica-contractual');
  const formTerm = document.getElementById('form-admin-terminos');
  const tbodyTerm = document.getElementById('admin-tbody-terminos');
  const tbodyAcep = document.getElementById('admin-tbody-aceptaciones');

  const cargarPolitica = async () => {
    const pol = await terminosSvc.obtenerPoliticaContractual();
    if (!formPol || !pol) return;
    const setV = (name, val) => {
      const el = formPol.querySelector(`[name="${name}"]`);
      if (el && val !== undefined && val !== null) el.value = String(val);
    };
    setV('monto_minimo_contrato', Number(pol.monto_minimo_contrato ?? 50000).toFixed(2));
    setV('requiere_doble_firma', String(Boolean(pol.requiere_doble_firma ?? true)));
    setV('vigencia_dias_contrato', pol.vigencia_dias_contrato || 30);
    setV('nombre_comercial_plataforma', pol.nombre_comercial_plataforma || 'Trimexi.com');
    setV('razon_social_plataforma', pol.razon_social_plataforma || '');
    setV('rfc_plataforma', pol.rfc_plataforma || '');
    setV('correo_soporte', pol.correo_soporte || 'soporte@trimexi.com');
    setV('telefono_soporte', pol.telefono_soporte || '');
    setV('domicilio_plataforma', pol.domicilio_plataforma || '');
    setV('jurisdiccion', pol.jurisdiccion || '');
  };

  const cargarTablaVersiones = async () => {
    const lista = await terminosSvc.listarVersionesTerminos();
    if (tbodyTerm) {
      tbodyTerm.innerHTML = lista.length
        ? lista
            .map(
              (t) => `
            <tr>
              <td><strong>${escaparHtml(t.titulo)}</strong><br><span class="campo__ayuda">${escaparHtml(t.tipo_documento)}</span></td>
              <td class="texto-mono"><strong>${escaparHtml(t.version)}</strong></td>
              <td><span class="estado-pill ${t.estado === 'vigente' ? 'estado-pill--exito' : t.estado === 'borrador' ? 'estado-pill--advertencia' : 'estado-pill--neutro'}">${escaparHtml(t.estado)}</span></td>
              <td>${escaparHtml(formatearFechaSoloLocal(t.fecha_publicacion))}</td>
              <td class="texto-mono" style="font-size:0.74rem;">${escaparHtml(String(t.hash_documento || '').slice(0, 18))}…</td>
              <td class="tabla-comercial__acciones">
                <button type="button" class="boton boton--borde boton--pequeno" data-admin-descargar-term="${t.id_termino}">PDF</button>
                ${t.estado === 'borrador' ? `<button type="button" class="boton boton--borde boton--pequeno" data-admin-editar-term="${t.id_termino}">Editar</button><button type="button" class="boton boton--exito boton--pequeno" data-admin-publicar-term="${t.id_termino}">Publicar</button>` : ''}
              </td>
            </tr>`
            )
            .join('')
        : '<tr><td colspan="6">Sin versiones registradas.</td></tr>';
    }
    if (tbodyAcep) {
      const aceps = await terminosSvc.listarAceptacionesAdmin();
      tbodyAcep.innerHTML = aceps.length
        ? aceps
            .map(
              (a) => `
            <tr>
              <td>${escaparHtml(a.usuario?.nombre || a.id_usuario)}<br><span class="campo__ayuda">${escaparHtml(a.empresa?.nombre_comercial || a.rol_usuario)}</span></td>
              <td>${escaparHtml(a.tipo_aceptacion)}</td>
              <td class="texto-mono">${escaparHtml(a.version_aceptada)}</td>
              <td class="texto-mono" style="font-size:0.74rem;">${escaparHtml(String(a.hash_aceptado || '').slice(0, 18))}…</td>
              <td><span class="estado-pill ${a.estado_aceptacion === 'aceptado' ? 'estado-pill--exito' : 'estado-pill--advertencia'}">${escaparHtml(a.estado_aceptacion)}</span></td>
              <td>${escaparHtml(formatearFechaHoraLocal(a.fecha_aceptacion))}</td>
            </tr>`
            )
            .join('')
        : '<tr><td colspan="6">Aún no se registran aceptaciones de términos.</td></tr>';
    }
  };

  formPol?.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!validarFormularioDOM(formPol)) return;
    try {
      const raw = Object.fromEntries(new FormData(formPol).entries());
      await terminosSvc.guardarPoliticaContractualAdmin(ctx, {
        ...raw,
        requiere_doble_firma: raw.requiere_doble_firma === 'true'
      });
      mostrarAviso('Política contractual y datos de plataforma actualizados.', 'exito');
    } catch (err) {
      mostrarAviso(err.message, 'error');
    }
  });

  document.getElementById('btn-nuevo-borrador-terminos')?.addEventListener('click', () => {
    const inpId = document.getElementById('term-edit-id');
    const lblTit = document.getElementById('term-form-titulo');
    if (inpId) inpId.value = '';
    if (lblTit) lblTit.textContent = 'Crear nuevo borrador';
    formTerm?.reset();
  });

  formTerm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!validarFormularioDOM(formTerm)) return;
    try {
      const fd = new FormData(formTerm);
      const idEdit = String(fd.get('id_termino') || '').trim();
      const datos = {
        tipo_documento: fd.get('tipo_documento'),
        version: fd.get('version'),
        titulo: fd.get('titulo'),
        descripcion_cambios: fd.get('descripcion_cambios'),
        contenido: fd.get('contenido')
      };
      if (idEdit) {
        await terminosSvc.actualizarBorradorTerminos(ctx, idEdit, datos);
        mostrarAviso('Borrador actualizado.', 'exito');
      } else {
        await terminosSvc.crearBorradorTerminos(ctx, datos);
        mostrarAviso('Nuevo borrador creado con huella SHA-256.', 'exito');
      }
      document.getElementById('btn-nuevo-borrador-terminos')?.click();
      await cargarTablaVersiones();
    } catch (err) {
      mostrarAviso(err.message, 'error');
    }
  });

  tbodyTerm?.addEventListener('click', async (e) => {
    const btnDesc = e.target.closest('[data-admin-descargar-term]');
    const btnEdit = e.target.closest('[data-admin-editar-term]');
    const btnPub = e.target.closest('[data-admin-publicar-term]');
    try {
      if (btnDesc) {
        const t = await terminosSvc.obtenerTerminoPorId(btnDesc.dataset.adminDescargarTerm);
        if (t) descargarArchivoBytes(generarPdfTerminosBytes(t), `Trimexi_${t.tipo_documento}_${t.version}.pdf`);
      } else if (btnEdit) {
        const t = await terminosSvc.obtenerTerminoPorId(btnEdit.dataset.adminEditarTerm);
        if (!t) return;
        document.getElementById('term-edit-id').value = t.id_termino;
        document.getElementById('term-tipo').value = t.tipo_documento;
        document.getElementById('term-version').value = t.version;
        document.getElementById('term-titulo').value = t.titulo;
        document.getElementById('term-cambios').value = t.descripcion_cambios || '';
        document.getElementById('term-contenido').value = t.contenido;
        document.getElementById('term-form-titulo').textContent = `Editando borrador ${t.version}`;
      } else if (btnPub) {
        await terminosSvc.publicarVersionTerminos(ctx, btnPub.dataset.adminPublicarTerm);
        mostrarAviso('Versión publicada como vigente. La versión anterior pasó a sustituido.', 'exito');
        await cargarTablaVersiones();
      }
    } catch (err) {
      mostrarAviso(err.message, 'error');
    }
  });

  await cargarPolitica();
  await cargarTablaVersiones();
}

document.addEventListener('DOMContentLoaded', async () => {
  vincularValidacionEnVivo(document);
  let ctx = null;
  if (isSupabaseConfigured) {
    try {
      ctx = await authSvc.obtenerContextoUsuario();
    } catch (err) {
      console.warn('[Trimexi] Sesión:', err.message);
    }
  } else {
    mostrarAviso('Supabase no está configurado en .env.local.', 'advertencia');
  }

  if (!verificarGuardiaRuta(ctx)) return;

  await inicializarEncabezadoAutenticado(ctx);
  vincularModuloM1(ctx);
  await vincularModulosM2yM3(ctx);
  vincularContactoAyuda(ctx);
  await vincularPaginaTerminosPublica();
  await vincularPerfilTerminosYActualizacion(ctx);
  await vincularPaginaContratoYFirma(ctx);
  await vincularPanelAdminTerminos(ctx);
  await vincularVistasOperativasEnVivo(ctx);

  window.TrimexiServicios = {
    authSvc,
    catSvc,
    promoSvc,
    cartSvc,
    cotPedSvc,
    opsSvc,
    adminNotifSvc,
    validadores: { validarRFC, validarCodigoPostal, validarImagenesProducto, validarDocumentoPrivado, validarFacturaFiscal }
  };
});
