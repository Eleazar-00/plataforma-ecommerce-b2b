/**
 * VALIDACIONCAMPOS.JS — Validaciones centralizadas de campos y formularios (Trimexi.com)
 *
 * Previene el envío de valores nulos, vacíos (solo espacios), longitudes fuera de rango
 * o formatos inválidos hacia PostgreSQL / Supabase, alineado con las restricciones
 * NOT NULL, VARCHAR(N) y CHECK de las migraciones SQL.
 */
import { validarRFC, validarCodigoPostal } from './validacionArchivos.js';
import { contieneDatosSensiblesPago } from './seguridadPagos.js';

const REGEX_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const REGEX_CORREO = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const REGEX_TELEFONO_10 = /^[0-9]{10}$/;
const REGEX_CUPON = /^[A-Z0-9_-]{3,60}$/;

export function normalizarTelefono10(valor) {
  return String(valor ?? '').replace(/\D/g, '').slice(0, 10);
}

export function validarTextoObligatorio(valor, nombreCampo, { min = 1, max = 500 } = {}) {
  const limpio = String(valor ?? '').trim();
  if (!limpio) {
    throw new Error(`El campo "${nombreCampo}" es obligatorio y no puede quedar vacío.`);
  }
  if (limpio.length < min) {
    throw new Error(`"${nombreCampo}" debe tener al menos ${min} caracteres.`);
  }
  if (limpio.length > max) {
    throw new Error(`"${nombreCampo}" no puede exceder ${max} caracteres.`);
  }
  return limpio;
}

export function validarTextoOpcional(valor, nombreCampo, { max = 1000 } = {}) {
  const limpio = String(valor ?? '').trim();
  if (!limpio) return null;
  if (limpio.length > max) {
    throw new Error(`"${nombreCampo}" no puede exceder ${max} caracteres.`);
  }
  return limpio;
}

export function validarTelefono10(valor, nombreCampo = 'Teléfono') {
  const raw = String(valor ?? '').trim();
  if (!raw) {
    throw new Error(`El campo "${nombreCampo}" es obligatorio.`);
  }
  const soloDigitos = raw.replace(/[\s()-]/g, '');
  if (!/^[0-9]+$/.test(soloDigitos)) {
    throw new Error(`"${nombreCampo}" debe contener únicamente números (10 dígitos).`);
  }
  if (!REGEX_TELEFONO_10.test(soloDigitos)) {
    throw new Error(`"${nombreCampo}" debe tener exactamente 10 dígitos (sin lada internacional).`);
  }
  return soloDigitos;
}

export function validarCorreo(valor, nombreCampo = 'Correo electrónico', { obligatorio = true, min = 5, max = 50 } = {}) {
  const limpio = String(valor ?? '').trim().toLowerCase();
  if (!limpio) {
    if (obligatorio) {
      throw new Error(`El campo "${nombreCampo}" es obligatorio.`);
    }
    return null;
  }
  if (limpio.length < min) {
    throw new Error(`"${nombreCampo}" debe tener al menos ${min} caracteres.`);
  }
  if (limpio.length > max) {
    throw new Error(`"${nombreCampo}" no puede exceder ${max} caracteres.`);
  }
  if (!REGEX_CORREO.test(limpio)) {
    throw new Error(`El formato de "${nombreCampo}" no es válido.`);
  }
  return limpio;
}

export function validarPassword(password, { min = 8, max = 12 } = {}) {
  const str = String(password ?? '');
  if (!str.trim()) {
    throw new Error('La contraseña es obligatoria.');
  }
  if (str.length < min) {
    throw new Error(`La contraseña debe tener al menos ${min} caracteres.`);
  }
  if (str.length > max) {
    throw new Error(`La contraseña no puede exceder ${max} caracteres.`);
  }
  return str;
}

export function validarRFCObligatorio(rfc) {
  const limpio = String(rfc ?? '').trim().toUpperCase();
  if (!limpio) {
    throw new Error('El RFC es obligatorio.');
  }
  if (!validarRFC(limpio)) {
    throw new Error('RFC inválido (12 caracteres para persona moral o 13 para persona física).');
  }
  return limpio;
}

export function validarCodigoPostalObligatorio(cp) {
  const limpio = String(cp ?? '').trim();
  if (!limpio) {
    throw new Error('El código postal fiscal es obligatorio.');
  }
  if (!validarCodigoPostal(limpio)) {
    throw new Error('El código postal debe tener exactamente 5 dígitos numéricos.');
  }
  return limpio;
}

export function validarEntero(valor, nombreCampo, { min = 0, max = 2147483647, obligatorio = true } = {}) {
  const raw = String(valor ?? '').trim();
  if (!raw) {
    if (obligatorio) {
      throw new Error(`El campo "${nombreCampo}" es obligatorio.`);
    }
    return null;
  }
  const num = Number(raw);
  if (!Number.isFinite(num) || !Number.isInteger(num)) {
    throw new Error(`"${nombreCampo}" debe ser un número entero válido.`);
  }
  if (num < min) {
    throw new Error(`"${nombreCampo}" debe ser mayor o igual a ${min}.`);
  }
  if (num > max) {
    throw new Error(`"${nombreCampo}" no puede ser mayor a ${max}.`);
  }
  return num;
}

export function validarDecimal(valor, nombreCampo, { min = 0, minExclusivo = false, max = 999999999999.99, obligatorio = true } = {}) {
  const raw = String(valor ?? '').trim();
  if (!raw) {
    if (obligatorio) {
      throw new Error(`El campo "${nombreCampo}" es obligatorio.`);
    }
    return null;
  }
  const num = Number(raw);
  if (!Number.isFinite(num)) {
    throw new Error(`"${nombreCampo}" debe ser un número válido.`);
  }
  if (minExclusivo ? num <= min : num < min) {
    throw new Error(`"${nombreCampo}" debe ser ${minExclusivo ? 'mayor a' : 'mayor o igual a'} ${min}.`);
  }
  if (num > max) {
    throw new Error(`"${nombreCampo}" excede el máximo permitido.`);
  }
  return Math.round(num * 100) / 100;
}

export function validarFecha(valor, nombreCampo, { noPasada = false, obligatorio = true } = {}) {
  const raw = String(valor ?? '').trim();
  if (!raw) {
    if (obligatorio) {
      throw new Error(`El campo "${nombreCampo}" es obligatorio.`);
    }
    return null;
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    throw new Error(`"${nombreCampo}" debe tener una fecha válida (AAAA-MM-DD).`);
  }
  const fecha = new Date(`${raw}T00:00:00`);
  if (Number.isNaN(fecha.getTime())) {
    throw new Error(`"${nombreCampo}" no es una fecha válida.`);
  }
  if (noPasada) {
    const hoy = new Date();
    hoy.setHours(0, 0, 0, 0);
    if (fecha < hoy) {
      throw new Error(`"${nombreCampo}" no puede ser anterior a la fecha actual.`);
    }
  }
  return raw;
}

export function validarFechaHora(valor, nombreCampo, { futura = false, obligatorio = true } = {}) {
  const raw = String(valor ?? '').trim();
  if (!raw) {
    if (obligatorio) {
      throw new Error(`El campo "${nombreCampo}" es obligatorio.`);
    }
    return null;
  }
  const fecha = new Date(raw);
  if (Number.isNaN(fecha.getTime())) {
    throw new Error(`"${nombreCampo}" debe tener fecha y hora válidas.`);
  }
  if (futura && fecha.getTime() <= Date.now()) {
    throw new Error(`"${nombreCampo}" debe ser posterior a la fecha y hora actual.`);
  }
  return raw;
}

export function validarUUID(valor, nombreCampo, { obligatorio = true } = {}) {
  const raw = String(valor ?? '').trim();
  if (!raw) {
    if (obligatorio) {
      throw new Error(`Debe seleccionar una opción válida en "${nombreCampo}".`);
    }
    return null;
  }
  if (!REGEX_UUID.test(raw)) {
    throw new Error(`El identificador seleccionado en "${nombreCampo}" no es válido.`);
  }
  return raw;
}

export function validarRegistroEmpresaCampos(datos) {
  const tipoCuenta = String(datos.tipo_cuenta || '').trim();
  if (!['comprador', 'proveedor', 'ambos'].includes(tipoCuenta)) {
    throw new Error('Selecciona un tipo de cuenta empresarial válido.');
  }

  const nombre = validarTextoObligatorio(datos.nombre, 'Nombre completo', { min: 3, max: 50 });
  const correo = validarCorreo(datos.correo, 'Correo electrónico corporativo', { max: 50 });
  const password = validarPassword(datos.password, { min: 8, max: 12 });
  if (password !== String(datos.password_confirm ?? '')) {
    throw new Error('Las contraseñas no coinciden.');
  }

  const razon_social = validarTextoObligatorio(datos.razon_social, 'Razón social', { min: 3, max: 200 });
  const nombre_comercial = validarTextoObligatorio(datos.nombre_comercial, 'Nombre comercial', { min: 2, max: 160 });
  const rfc = validarRFCObligatorio(datos.rfc);
  const telefono = validarTelefono10(datos.telefono, 'Teléfono comercial');
  const direccion = validarTextoObligatorio(datos.direccion, 'Dirección física', { min: 5, max: 500 });
  const ciudad = validarTextoObligatorio(datos.ciudad, 'Ciudad', { min: 2, max: 100 });
  const estado = validarTextoObligatorio(datos.estado, 'Estado', { min: 2, max: 100 });

  return {
    tipo_cuenta: tipoCuenta,
    nombre,
    correo,
    password,
    razon_social,
    nombre_comercial,
    rfc,
    telefono,
    direccion,
    ciudad,
    estado
  };
}

export function validarPerfilCuentaCampos(datosUsuario, datosEmpresa) {
  const usuario = {
    nombre: validarTextoObligatorio(datosUsuario?.nombre, 'Nombre completo', { min: 3, max: 50 }),
    telefono: validarTelefono10(datosUsuario?.telefono, 'Teléfono de contacto'),
    acepta_promociones: Boolean(datosUsuario?.acepta_promociones)
  };

  let empresa = null;
  if (datosEmpresa) {
    empresa = {
      razon_social: validarTextoObligatorio(datosEmpresa.razon_social, 'Razón social', { min: 3, max: 200 }),
      nombre_comercial: validarTextoObligatorio(datosEmpresa.nombre_comercial, 'Nombre comercial', { min: 2, max: 160 }),
      telefono: validarTelefono10(datosEmpresa.telefono ?? usuario.telefono, 'Teléfono comercial'),
      direccion: validarTextoObligatorio(datosEmpresa.direccion, 'Dirección fiscal / comercial', { min: 5, max: 500 }),
      ciudad: validarTextoObligatorio(datosEmpresa.ciudad, 'Ciudad', { min: 2, max: 100 }),
      estado: validarTextoObligatorio(datosEmpresa.estado, 'Estado', { min: 2, max: 100 }),
      descripcion: validarTextoOpcional(datosEmpresa.descripcion, 'Descripción comercial', { max: 1000 })
    };
  }

  return { usuario, empresa };
}

export function validarDatosFiscalesCampos(datos) {
  return {
    rfc: validarRFCObligatorio(datos.rfc),
    razon_social: validarTextoObligatorio(datos.razon_social, 'Razón social', { min: 3, max: 200 }),
    regimen_fiscal: validarTextoObligatorio(datos.regimen_fiscal, 'Régimen fiscal', { min: 3, max: 120 }),
    codigo_postal: validarCodigoPostalObligatorio(datos.codigo_postal),
    uso_cfdi: validarTextoObligatorio(datos.uso_cfdi, 'Uso de CFDI', { min: 3, max: 100 }),
    correo_facturacion: validarCorreo(datos.correo_facturacion, 'Correo de facturación', { obligatorio: false, max: 255 })
  };
}

export function validarTramosVolumen(tramos, moqProducto) {
  if (!Array.isArray(tramos) || tramos.length === 0) {
    throw new Error('Debes registrar al menos un tramo de precio por volumen.');
  }

  const normalizados = tramos.map((t, idx) => {
    const fila = idx + 1;
    const min = validarEntero(t.cantidad_minima, `Cantidad mínima (tramo ${fila})`, { min: 1 });
    if (min < moqProducto) {
      throw new Error(`El tramo ${fila} inicia en ${min} unidades, menor al pedido mínimo (MOQ: ${moqProducto}).`);
    }
    const tieneMax = t.cantidad_maxima !== null && t.cantidad_maxima !== undefined && String(t.cantidad_maxima).trim() !== '';
    const max = tieneMax ? validarEntero(t.cantidad_maxima, `Cantidad máxima (tramo ${fila})`, { min: 1 }) : null;
    if (max !== null && max < min) {
      throw new Error(`En el tramo ${fila}, la cantidad máxima (${max}) no puede ser menor a la mínima (${min}).`);
    }
    const precio = validarDecimal(t.precio_unitario, `Precio unitario (tramo ${fila})`, { min: 0, minExclusivo: true });
    const observacion = validarTextoOpcional(t.observacion, `Observación (tramo ${fila})`, { max: 180 });
    return {
      cantidad_minima: min,
      cantidad_maxima: max,
      precio_unitario: precio,
      observacion
    };
  });

  const ordenados = [...normalizados].sort((a, b) => a.cantidad_minima - b.cantidad_minima);
  for (let i = 0; i < ordenados.length - 1; i++) {
    const actual = ordenados[i];
    const siguiente = ordenados[i + 1];
    const techoActual = actual.cantidad_maxima ?? Number.MAX_SAFE_INTEGER;
    if (siguiente.cantidad_minima <= techoActual) {
      throw new Error(
        `Los tramos [${actual.cantidad_minima} - ${actual.cantidad_maxima ?? '∞'}] y [${siguiente.cantidad_minima} - ${siguiente.cantidad_maxima ?? '∞'}] se traslapan.`
      );
    }
  }

  return ordenados;
}

export function validarProductoCampos(datos, tramos) {
  const nombre = validarTextoObligatorio(datos.nombre, 'Nombre comercial del producto', { min: 3, max: 200 });
  const id_categoria = validarUUID(datos.id_categoria, 'Categoría');
  const cantidad_minima = validarEntero(datos.cantidad_minima, 'Cantidad mínima de compra (MOQ)', { min: 1 });
  const existencias_disponibles = validarEntero(datos.existencias_disponibles, 'Inventario disponible inicial', { min: 0 });
  const descripcion = validarTextoObligatorio(datos.descripcion, 'Descripción técnica detallada', { min: 10, max: 5000 });
  const sku = validarTextoOpcional(datos.sku, 'SKU', { max: 80 });
  const palabras_clave = validarTextoOpcional(datos.palabras_clave, 'Palabras clave', { max: 300 });
  const variantes = validarTextoOpcional(datos.variantes, 'Variantes', { max: 500 });
  const tramosValidados = validarTramosVolumen(tramos, cantidad_minima);

  return {
    nombre,
    id_categoria,
    cantidad_minima,
    existencias_disponibles,
    descripcion,
    sku,
    palabras_clave,
    variantes,
    tramos: tramosValidados
  };
}

export function validarPromocionCampos(datos) {
  const nombre = validarTextoObligatorio(datos.nombre, 'Nombre de la promoción', { min: 3, max: 160 });
  const tipo_descuento = String(datos.tipo_descuento || '').trim();
  if (!['porcentaje', 'monto_fijo', 'volumen_adicional'].includes(tipo_descuento)) {
    throw new Error('Tipo de descuento inválido.');
  }

  const valor_descuento = validarDecimal(datos.valor_descuento, 'Valor del descuento', { min: 0, minExclusivo: true });
  if (tipo_descuento === 'porcentaje' && valor_descuento >= 100) {
    throw new Error('El porcentaje de descuento debe ser mayor a 0 y menor a 100.');
  }

  let codigo_cupon = validarTextoOpcional(datos.codigo_cupon, 'Código de cupón', { max: 60 });
  if (codigo_cupon) {
    codigo_cupon = codigo_cupon.toUpperCase();
    if (!REGEX_CUPON.test(codigo_cupon)) {
      throw new Error('El código de cupón debe tener entre 3 y 60 caracteres alfanuméricos (o guiones - / _).');
    }
  }

  const limite_usos = validarEntero(datos.limite_usos, 'Límite de usos', { min: 1, obligatorio: false });
  const fecha_inicio = validarFechaHora(datos.fecha_inicio, 'Fecha inicio');
  const fecha_fin = validarFechaHora(datos.fecha_fin, 'Fecha fin');

  if (new Date(fecha_fin).getTime() <= new Date(fecha_inicio).getTime()) {
    throw new Error('La fecha de fin de la promoción debe ser posterior a la fecha de inicio.');
  }

  return {
    nombre,
    tipo_descuento,
    valor_descuento,
    codigo_cupon,
    limite_usos,
    fecha_inicio,
    fecha_fin
  };
}

export function validarSolicitudCotizacionCampos(datos) {
  const producto_solicitado = validarTextoObligatorio(datos.producto_solicitado, 'Producto solicitado', { min: 3, max: 200 });
  const cantidad = validarEntero(datos.cantidad, 'Cantidad requerida', { min: 1 });
  const destino = validarTextoObligatorio(datos.destino, 'Destino de entrega', { min: 5, max: 500 });
  const fecha_deseada = validarFecha(datos.fecha_deseada, 'Fecha deseada de recepción', { noPasada: true });
  const especificaciones = validarTextoObligatorio(datos.especificaciones, 'Especificaciones técnicas y condiciones', { min: 10, max: 3000 });
  const catRaw = String(datos.id_categoria ?? '').trim();
  const id_categoria = catRaw && REGEX_UUID.test(catRaw) ? catRaw : null;

  return {
    producto_solicitado,
    cantidad,
    destino,
    fecha_deseada,
    especificaciones,
    id_categoria
  };
}

export function validarPropuestaCotizacionCampos(datos) {
  const precio_ofertado = validarDecimal(datos.precio_ofertado, 'Precio unitario ofertado', { min: 0, minExclusivo: true });
  const costo_envio = validarDecimal(datos.costo_envio ?? 0, 'Costo de envío', { min: 0 });
  const plazo_entrega = validarTextoObligatorio(datos.plazo_entrega, 'Plazo de entrega', { min: 2, max: 120 });
  const fecha_vigencia = validarFechaHora(datos.fecha_vigencia, 'Vigencia de la oferta', { futura: true });
  const condiciones_comerciales = validarTextoOpcional(datos.condiciones_comerciales, 'Condiciones comerciales', { max: 2000 });

  return {
    precio_ofertado,
    costo_envio,
    plazo_entrega,
    fecha_vigencia,
    condiciones_comerciales
  };
}

export function validarPagoManualCampos(datos, archivo) {
  const id_pedido = validarUUID(datos.id_pedido, 'Pedido pendiente de pago');
  const metodo_pago = String(datos.metodo_pago || '').trim();
  if (!['transferencia', 'deposito'].includes(metodo_pago)) {
    throw new Error('Selecciona un método de pago válido (Transferencia SPEI o Depósito).');
  }
  const monto = validarDecimal(datos.monto, 'Importe del pedido', { min: 0, minExclusivo: true });
  const referencia = validarTextoObligatorio(datos.referencia, 'Referencia / clave de rastreo bancaria', { min: 4, max: 120 });
  if (contieneDatosSensiblesPago(referencia)) {
    throw new Error('Por seguridad PCI-DSS, nunca captures números completos de tarjeta ni códigos CVV en la referencia.');
  }
  if (!archivo) {
    throw new Error('Debes adjuntar el comprobante digital del pago (PDF, JPG, PNG o WebP).');
  }
  const metodo_pago_sat = datos.metodo_pago_sat === 'PPD' ? 'PPD' : 'PUE';

  return { id_pedido, metodo_pago, monto, referencia, metodo_pago_sat };
}

export function validarEnvioCampos(datos) {
  const id_pedido = validarUUID(datos.id_pedido, 'Pedido');
  const estado = String(datos.estado || '').trim();
  if (!['en_preparacion', 'enviado', 'entregado'].includes(estado)) {
    throw new Error('Selecciona un estado logístico válido.');
  }
  const requiereGuia = estado === 'enviado' || estado === 'entregado';
  const transportista = requiereGuia
    ? validarTextoObligatorio(datos.transportista, 'Empresa transportista externa', { min: 2, max: 50 })
    : validarTextoOpcional(datos.transportista, 'Empresa transportista externa', { max: 50 });
  const numero_guia = requiereGuia
    ? validarTextoObligatorio(datos.numero_guia, 'Número de guía', { min: 5, max: 30 })
    : validarTextoOpcional(datos.numero_guia, 'Número de guía', { max: 30 });
  if (numero_guia && !/^[A-Za-z0-9-]+$/.test(numero_guia)) {
    throw new Error('El número de guía solo puede contener letras, números y guiones (-), máximo 30 caracteres.');
  }
  const costo_envio = validarDecimal(datos.costo_envio ?? 0, 'Costo de envío', { min: 0 });
  const fecha_estimada = validarFecha(datos.fecha_estimada, 'Fecha estimada de entrega');

  return { id_pedido, estado, transportista, numero_guia, costo_envio, fecha_estimada };
}

// ---------------------------------------------------------------------------
// UTILIDADES DE INTERFAZ EN NAVEGADOR (errores inline y saneamiento en vivo)
// ---------------------------------------------------------------------------
export function mostrarErrorCampo(elemento, mensaje) {
  if (!elemento) return;
  const contenedor = elemento.closest('.campo');
  if (contenedor) {
    contenedor.classList.add('campo--error');
    let errEl = contenedor.querySelector('.campo__error');
    if (!errEl) {
      errEl = document.createElement('span');
      errEl.className = 'campo__error';
      errEl.setAttribute('role', 'alert');
      contenedor.appendChild(errEl);
    }
    errEl.textContent = mensaje;
  }
  elemento.setAttribute('aria-invalid', 'true');
}

export function limpiarErrorCampo(elemento) {
  if (!elemento) return;
  const contenedor = elemento.closest('.campo');
  if (contenedor) {
    contenedor.classList.remove('campo--error');
    const errEl = contenedor.querySelector('.campo__error');
    if (errEl) errEl.textContent = '';
  }
  elemento.removeAttribute('aria-invalid');
  if (typeof elemento.setCustomValidity === 'function') {
    elemento.setCustomValidity('');
  }
}

export function limpiarErroresFormulario(form) {
  if (!form) return;
  form.querySelectorAll('.campo--error').forEach((c) => c.classList.remove('campo--error'));
  form.querySelectorAll('.campo__error').forEach((e) => {
    e.textContent = '';
  });
  form.querySelectorAll('[aria-invalid="true"]').forEach((el) => el.removeAttribute('aria-invalid'));
}

function validarCampoIndividualDOM(el) {
  if (!el || el.disabled || el.type === 'hidden' || el.type === 'checkbox' || el.type === 'radio' || el.type === 'file') {
    return true;
  }
  const val = String(el.value ?? '');
  const trimmed = val.trim();

  if (el.required && !trimmed) {
    mostrarErrorCampo(el, 'Este campo es obligatorio.');
    return false;
  }

  if (trimmed && (el.type === 'tel' || el.name === 'telefono' || el.dataset.validacion === 'telefono')) {
    const digitos = trimmed.replace(/\D/g, '');
    if (digitos.length !== 10) {
      mostrarErrorCampo(el, 'El teléfono debe tener exactamente 10 dígitos numéricos.');
      return false;
    }
  }

  if (trimmed && el.name === 'rfc') {
    if (!validarRFC(trimmed)) {
      mostrarErrorCampo(el, 'RFC inválido (12 caracteres persona moral o 13 física).');
      return false;
    }
  }

  if (trimmed && el.name === 'codigo_postal') {
    if (!validarCodigoPostal(trimmed)) {
      mostrarErrorCampo(el, 'El código postal debe tener exactamente 5 dígitos.');
      return false;
    }
  }

  if (trimmed && el.type === 'email' && !REGEX_CORREO.test(trimmed)) {
    mostrarErrorCampo(el, 'Ingresa un correo electrónico válido.');
    return false;
  }

  if (trimmed && el.minLength > 0 && trimmed.length < el.minLength) {
    mostrarErrorCampo(el, `Debe contener al menos ${el.minLength} caracteres.`);
    return false;
  }

  if (trimmed && el.maxLength > 0 && trimmed.length > el.maxLength) {
    mostrarErrorCampo(el, `No puede exceder ${el.maxLength} caracteres.`);
    return false;
  }

  if (trimmed && el.type === 'number') {
    const n = Number(trimmed);
    if (!Number.isFinite(n)) {
      mostrarErrorCampo(el, 'Ingresa un número válido.');
      return false;
    }
    if (el.min !== '' && n < Number(el.min)) {
      mostrarErrorCampo(el, `El valor mínimo permitido es ${el.min}.`);
      return false;
    }
    if (el.max !== '' && n > Number(el.max)) {
      mostrarErrorCampo(el, `El valor máximo permitido es ${el.max}.`);
      return false;
    }
  }

  limpiarErrorCampo(el);
  return true;
}

export function validarFormularioDOM(form) {
  if (!form) return true;
  limpiarErroresFormulario(form);
  let valido = true;
  let primerInvalido = null;

  const campos = form.querySelectorAll('input, select, textarea');
  campos.forEach((el) => {
    // Ignorar campos dentro de secciones ocultas (display: none)
    if (el.offsetParent === null && el.type !== 'hidden') return;
    if (!validarCampoIndividualDOM(el)) {
      valido = false;
      if (!primerInvalido) primerInvalido = el;
    }
  });

  if (!valido && primerInvalido) {
    primerInvalido.focus();
  }
  return valido;
}

export function vincularValidacionEnVivo(root = document) {
  if (typeof document === 'undefined' || !root) return;

  root.querySelectorAll('input[type="tel"], input[name="telefono"]').forEach((el) => {
    if (el.dataset.valBound) return;
    el.dataset.valBound = '1';
    el.setAttribute('maxlength', '10');
    el.setAttribute('inputmode', 'numeric');
    el.addEventListener('input', () => {
      const limpio = normalizarTelefono10(el.value);
      if (el.value !== limpio) el.value = limpio;
      if (limpio.length === 10 || (!el.required && limpio.length === 0)) {
        limpiarErrorCampo(el);
      }
    });
  });

  root.querySelectorAll('input[name="rfc"]').forEach((el) => {
    if (el.dataset.valBound) return;
    el.dataset.valBound = '1';
    el.setAttribute('maxlength', '13');
    el.addEventListener('input', () => {
      const pos = el.selectionStart;
      el.value = el.value.toUpperCase().replace(/[^A-ZÑ&0-9]/g, '').slice(0, 13);
      if (pos !== null) {
        try {
          el.setSelectionRange(pos, pos);
        } catch {}
      }
      if (validarRFC(el.value)) limpiarErrorCampo(el);
    });
  });

  root.querySelectorAll('input[name="codigo_postal"]').forEach((el) => {
    if (el.dataset.valBound) return;
    el.dataset.valBound = '1';
    el.setAttribute('maxlength', '5');
    el.setAttribute('inputmode', 'numeric');
    el.addEventListener('input', () => {
      el.value = el.value.replace(/\D/g, '').slice(0, 5);
      if (validarCodigoPostal(el.value)) limpiarErrorCampo(el);
    });
  });

  root.querySelectorAll('input[name="numero_guia"]').forEach((el) => {
    if (el.dataset.valBound) return;
    el.dataset.valBound = '1';
    el.setAttribute('maxlength', '30');
    el.addEventListener('input', () => {
      el.value = el.value.toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 30);
    });
  });

  root.querySelectorAll('input[name="transportista"]').forEach((el) => {
    if (el.dataset.valBound) return;
    el.dataset.valBound = '1';
    el.setAttribute('maxlength', '50');
  });

  root.querySelectorAll('input, textarea').forEach((el) => {
    if (el.type === 'hidden' || el.type === 'file' || el.type === 'checkbox' || el.type === 'radio') return;
    if (el.maxLength > 0 && !el.dataset.maxBound) {
      el.dataset.maxBound = '1';
      el.addEventListener('input', () => {
        if (el.value.length > el.maxLength) {
          el.value = el.value.slice(0, el.maxLength);
        }
      });
    }
    if (el.type === 'number' && el.max !== '' && !el.dataset.numBound) {
      el.dataset.numBound = '1';
      el.addEventListener('input', () => {
        const maxVal = Number(el.max);
        const num = Number(el.value);
        if (el.value !== '' && Number.isFinite(maxVal) && Number.isFinite(num) && num > maxVal) {
          mostrarErrorCampo(el, `El valor máximo permitido es ${el.max}.`);
        }
      });
    }
  });

  root.querySelectorAll('input, select, textarea').forEach((el) => {
    if (el.dataset.blurBound) return;
    el.dataset.blurBound = '1';
    el.addEventListener('blur', () => {
      if (el.offsetParent === null) return;
      validarCampoIndividualDOM(el);
    });
    el.addEventListener('input', () => {
      if (el.closest('.campo--error')) {
        validarCampoIndividualDOM(el);
      }
    });
  });
}
