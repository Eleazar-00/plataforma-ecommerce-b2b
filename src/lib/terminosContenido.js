import { calcularSha256Hex } from './seguridadPagos.js';

export const APP_VERSION_ACTUAL = 'trimexi-b2b-v2.0';
export const TEXTO_DECLARACION_REGISTRO =
  'Declaro que he leído y acepto los Términos y Condiciones generales de uso de la plataforma.';
export const TEXTO_DECLARACION_COMERCIAL =
  'Confirmo que he revisado los productos, cantidades, precios, importe total y condiciones comerciales de este pedido, y acepto el contrato de compraventa correspondiente.';

/**
 * Construye el texto completo estructurado (secciones 12.1 a 12.12) de los Términos
 * y Condiciones Generales de la plataforma, reflejando únicamente datos reales o
 * señalando explícitamente los que están pendientes de configuración administrativa.
 */
export function construirContenidoTerminosGenerales(politica = {}) {
  const dato = (v, etiqueta = 'Pendiente de configuración administrativa') =>
    v && String(v).trim() ? String(v).trim() : `[${etiqueta}]`;

  const montoMin = Number(politica.monto_minimo_contrato ?? 50000);
  const umbralTxt = `$${montoMin.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${politica.moneda || 'MXN'}`;

  return [
    `12.1. IDENTIFICACIÓN DE LA PLATAFORMA\n` +
      `Nombre comercial: ${dato(politica.nombre_comercial_plataforma, 'Trimexi.com')}.\n` +
      `Razón social del responsable: ${dato(politica.razon_social_plataforma)}.\n` +
      `RFC del responsable: ${dato(politica.rfc_plataforma)}.\n` +
      `Domicilio comercial: ${dato(politica.domicilio_plataforma)}.\n` +
      `Correo de contacto y soporte: ${dato(politica.correo_soporte, 'soporte@trimexi.com')}.\n` +
      `Teléfono oficial de atención: ${dato(politica.telefono_soporte)}.\n` +
      `Medios de atención: Centro de Ayuda / FAQ, formulario de contacto de soporte y mensajería interna B2B dentro de la plataforma.\n` +
      `Finalidad: Plataforma tecnológica B2B de comercio electrónico al mayoreo orientada a conectar empresas compradoras y proveedoras en México para la publicación de catálogos, solicitud de cotizaciones, formalización de pedidos, contratos demostrativos y gestión operativa.`,

    `12.2. REGISTRO Y CUENTAS DE USUARIO\n` +
      `Para crear una cuenta empresarial se requiere proporcionar nombre del representante, correo corporativo, contraseña y datos empresariales reales (razón social, nombre comercial, RFC, teléfono a 10 dígitos, domicilio físico, ciudad y estado). Las empresas con rol Proveedor o Dual deben cargar su constancia fiscal y comprobante de domicilio para verificación administrativa previa a publicar o cotizar. Cada usuario es responsable de resguardar sus credenciales y mantener actualizados a sus representantes. El acceso puede recuperarse mediante el enlace oficial de restablecimiento de correo en Supabase Auth. La administración podrá suspender cuentas en caso de información apócrifa, incumplimiento grave o intentos de eludir controles de seguridad.`,

    `12.3. CARACTERÍSTICAS DEL COMERCIO B2B\n` +
      `Trimexi.com distingue empresas compradoras, proveedoras y cuentas duales. Los proveedores verificados publican productos, inventarios, precios por volumen, promociones y responden solicitudes de cotización. Las empresas compradoras consultan catálogos, solicitan cotizaciones, generan pedidos independientes por proveedor y formalizan contratos cuando aplica. Cada empresa responde por la veracidad de sus ofertas, disponibilidad y cumplimiento logístico.`,

    `12.4. PRODUCTOS, PRECIOS Y DISPONIBILIDAD\n` +
      `Todos los precios se muestran en MXN desglosando subtotal, descuentos, costos de envío e IVA del 16% antes de confirmar cualquier operación. Las publicaciones indican cantidad mínima de compra (MOQ) y tramos de precio por volumen. La disponibilidad se valida en tiempo real antes de confirmar el pedido; si un producto reduce existencias por debajo del MOQ, la compra directa se bloquea automáticamente.`,

    `12.5. PEDIDOS Y CONFIRMACIONES\n` +
      `Un pedido se genera al confirmar el carrito o aceptar una cotización vigente, congelando importes, datos fiscales y dirección de entrega. Cuando el importe total iguale o supere la política comercial configurada (${umbralTxt}), el pedido requiere generar un contrato PDF y completar la simulación académica de firma electrónica antes de habilitar el pago. La aceptación de estos Términos Generales no sustituye la aceptación comercial específica ni el contrato de cada compraventa. Cualquier modificación al pedido invalida aceptaciones previas y exige nueva versión contractual.`,

    `12.6. PAGOS Y FACTURACIÓN\n` +
      `La plataforma admite pasarela externa tokenizada (Mercado Pago México en MXN con soporte 3D Secure 2, sin almacenar número completo de tarjeta ni CVV) y registro de transferencia SPEI / depósito directo para conciliación del proveedor. La firma del contrato y la autorización comercial son procesos independientes de la confirmación bancaria del pago. Los comprobantes fiscales CFDI 4.0 / Complemento 2.0 (PUE o PPD conforme a Regla 2.7.1.32 RMF) son emitidos por cada empresa vendedora; la simulación académica integrada no timbra ante el SAT.`,

    `12.7. ENTREGAS Y ENVÍOS\n` +
      `El proveedor registra la paquetería externa, número de guía, costo de envío y fecha estimada de entrega sobre la dirección confirmada en el pedido. Al recibir la mercancía, el comprador debe confirmar la recepción conforme o reportar daños/faltantes dentro de los primeros 5 días hábiles.`,

    `12.8. DEVOLUCIONES, CANCELACIONES Y GARANTÍAS\n` +
      `El comprador puede solicitar cancelación unilateral únicamente antes de que el pedido pase a estado Enviado, liberando el inventario reservado. Tras la entrega, las incidencias por mercancía dañada, faltantes o producto incorrecto se tramitan mediante el módulo de incidencias y devoluciones, sujeto a revisión administrativa y conciliación de reembolsos en la pasarela cuando proceda. Las garantías particulares de cada producto son definidas por el proveedor en la ficha técnica y el contrato específico.`,

    `12.9. PROTECCIÓN DE DATOS PERSONALES Y SEGURIDAD\n` +
      `El tratamiento de datos personales se rige de forma independiente por el Aviso de Privacidad de Trimexi.com (disponible en el pie de página y enlace específico del registro). La plataforma protege las operaciones mediante HTTPS/TLS, control de acceso RLS en PostgreSQL, tokenización sin almacenamiento de PAN/CVV y registro criptográfico SHA-256 / ECDSA P-256 para integridad documental. Las solicitudes ARCO pueden realizarse desde Perfil y cuenta o el canal de soporte administrativo.`,

    `12.10. PROPIEDAD INTELECTUAL Y USO DE LA PLATAFORMA\n` +
      `La marca, interfaz, código y contenidos editoriales de Trimexi.com están protegidos por la legislación aplicable. Queda prohibido usar la plataforma para fraudes, ingeniería inversa, suplantación empresarial o comercialización de bienes ilícitos. Cada proveedor conserva la titularidad sobre las marcas y fotografías que publica.`,

    `12.11. ATENCIÓN Y RESOLUCIÓN DE CONTROVERSIAS\n` +
      `Para aclaraciones operativas, reclamos de pago o reportes de incumplimiento, los usuarios disponen del correo ${dato(politica.correo_soporte, 'soporte@trimexi.com')}, el Centro de Contacto en Ayuda / FAQ y la mensajería B2B interna. Jurisdicción aplicable: ${dato(politica.jurisdiccion)}.`,

    `12.12. MODIFICACIONES DE LOS TÉRMINOS\n` +
      `Cada actualización se publica como una nueva versión numerada con fecha de publicación, fecha de entrada en vigor, descripción de cambios y estado (borrador, publicado, vigente o sustituido). Las versiones aceptadas en operaciones anteriores no se modifican retroactivamente. Cuando entre en vigor una nueva versión relevante, la plataforma solicitará su aceptación antes de continuar operaciones comerciales.`
  ].join('\n\n');
}

export function construirContenidoCondicionesComercialesBase(politica = {}) {
  const montoMin = Number(politica.monto_minimo_contrato ?? 50000);
  const umbralTxt = `$${montoMin.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${politica.moneda || 'MXN'}`;
  return [
    `1. Alcance comercial: Las presentes condiciones rigen cada pedido confirmado en Trimexi.com respecto a productos, cantidades, precios unitarios por volumen, descuentos, gastos de envío, moneda (MXN) e IVA (16%).`,
    `2. Política de contrato y firma demostrativa: Conforme a la política comercial vigente de la plataforma (no establecida por el SAT), los pedidos cuyo importe total sea igual o superior a ${umbralTxt} requieren contrato PDF congelado y firma criptográfica demostrativa antes de habilitar el pago.`,
    `3. Inmutabilidad y cambios: Cualquier ajuste en productos, cantidades, precios, entrega o importe invalida la aceptación comercial previa y requiere nueva aceptación y, en su caso, nueva versión contractual.`,
    `4. Independencia de pago: La aceptación comercial y la firma del contrato no aprueban el pago bancario ni sustituyen las validaciones de la pasarela o conciliación SPEI.`
  ].join('\n\n');
}

/**
 * Calcula una huella determinista SHA-256 de la operación comercial del pedido
 * para detectar cualquier cambio de importe, cantidades, productos o entrega.
 */
export async function construirHashOperacionPedido(pedido) {
  const detalles = Array.isArray(pedido?.detalles)
    ? [...pedido.detalles]
        .map((d) => ({
          id_producto: d.id_producto || '',
          nombre: d.nombre_producto_snapshot || '',
          variante: d.variante || '',
          cantidad: Number(d.cantidad || 0),
          precio_unitario: Number(d.precio_unitario || 0),
          subtotal: Number(d.subtotal || 0)
        }))
        .sort((a, b) => `${a.id_producto}:${a.variante}`.localeCompare(`${b.id_producto}:${b.variante}`))
    : [];

  const canonico = JSON.stringify({
    id_pedido: pedido?.id_pedido || '',
    folio: pedido?.folio || '',
    subtotal: Number(pedido?.subtotal || 0).toFixed(2),
    descuento: Number(pedido?.descuento || 0).toFixed(2),
    envio: Number(pedido?.envio || 0).toFixed(2),
    iva: Number(pedido?.iva || 0).toFixed(2),
    total: Number(pedido?.total || 0).toFixed(2),
    direccion: pedido?.direccion_entrega_snapshot || null,
    detalles
  });

  return calcularSha256Hex(canonico);
}
