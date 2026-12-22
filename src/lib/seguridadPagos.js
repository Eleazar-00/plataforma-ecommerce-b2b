/**
 * SEGURIDADPAGOS.JS — Lógica criptográfica y de validación de pagos (Mercado Pago + PCI-DSS + SAT)
 * Reutilizable en verificación técnica y pruebas automatizadas de los 16 escenarios obligatorios.
 *
 * Referencias oficiales:
 *   - Mercado Pago Webhooks HMAC-SHA256: manifest `id:<data.id>;request-id:<x-request-id>;ts:<ts>;`
 *   - PCI-DSS FAQ 1154: prohibición de almacenar PAN completo, CVV/CVC o datos 3DS sensibles.
 *   - OWASP TLS Cheat Sheet: exigir HTTPS en todas las URLs de pago y webhook.
 *   - SAT RMF Regla 2.7.1.32: Complemento para recepción de pagos 2.0 hasta el 5.º día natural del mes siguiente.
 */

export const ESTADOS_PAGO_PASARELA = {
  approved: 'confirmado',
  authorized: 'autorizado',
  in_process: 'en_procesamiento',
  pending: 'pendiente',
  in_mediation: 'en_disputa',
  rejected: 'rechazado',
  cancelled: 'cancelado',
  refunded: 'reembolsado',
  charged_back: 'en_disputa'
};

/**
 * Parsea el encabezado oficial `x-signature` de Mercado Pago: "ts=1704908010,v1=hex..."
 */
export function parsearHeaderFirmaMercadoPago(headerFirma) {
  if (!headerFirma || typeof headerFirma !== 'string') return null;
  let ts = null;
  let v1 = null;
  for (const parte of headerFirma.split(',')) {
    const [clave, valor] = parte.split('=').map((s) => s?.trim());
    if (clave === 'ts' && valor) ts = valor;
    if (clave === 'v1' && valor) v1 = valor.toLowerCase();
  }
  if (!ts || !v1 || !/^\d+$/.test(ts) || !/^[0-9a-f]{64}$/.test(v1)) {
    return null;
  }
  return { ts, v1 };
}

/**
 * Construye exactamente el manifest oficial de Mercado Pago para firma HMAC-SHA256.
 * Regla oficial: campos ausentes se omiten; data.id alfanumérico se convierte a minúsculas.
 */
export function construirManifestMercadoPago({ dataId, requestId, ts }) {
  const partes = [];
  if (dataId !== undefined && dataId !== null && String(dataId).trim() !== '') {
    partes.push(`id:${String(dataId).trim().toLowerCase()};`);
  }
  if (requestId !== undefined && requestId !== null && String(requestId).trim() !== '') {
    partes.push(`request-id:${String(requestId).trim()};`);
  }
  if (ts !== undefined && ts !== null && String(ts).trim() !== '') {
    partes.push(`ts:${String(ts).trim()};`);
  }
  return partes.join('');
}

/**
 * Comparación en tiempo constante para cadenas hexadecimales (previene ataques de temporización).
 */
export function comparacionTiempoConstante(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

/**
 * Calcula HMAC-SHA256 en hexadecimal usando Web Crypto API (compatible con Deno y Node 20+).
 */
export async function calcularHmacSha256Hex(secreto, mensaje) {
  const subtle = globalThis.crypto?.subtle;
  if (subtle) {
    const enc = new TextEncoder();
    const clave = await subtle.importKey(
      'raw',
      enc.encode(secreto),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['sign']
    );
    const firma = await subtle.sign('HMAC', clave, enc.encode(mensaje));
    return Array.from(new Uint8Array(firma))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  const { createHmac } = await import('node:crypto');
  return createHmac('sha256', secreto).update(mensaje).digest('hex');
}

/**
 * Valida la firma HMAC-SHA256 y la vigencia temporal de una notificación Webhook de Mercado Pago.
 */
export async function validarWebhookMercadoPago({
  headerSignature,
  headerRequestId,
  dataId,
  webhookSecret,
  ahoraSegundos = Math.floor(Date.now() / 1000),
  toleranciaSegundos = 300
}) {
  if (!webhookSecret) {
    return { valida: false, motivo: 'secreto_no_configurado' };
  }
  if (!headerSignature || !headerRequestId || !dataId) {
    return { valida: false, motivo: 'encabezados_faltantes' };
  }
  const parsed = parsearHeaderFirmaMercadoPago(headerSignature);
  if (!parsed) {
    return { valida: false, motivo: 'formato_firma_invalido' };
  }

  const tsNum = Number(parsed.ts);
  if (Math.abs(ahoraSegundos - tsNum) > toleranciaSegundos) {
    return { valida: false, motivo: 'timestamp_expirado', ts: tsNum };
  }

  const manifest = construirManifestMercadoPago({
    dataId,
    requestId: headerRequestId,
    ts: parsed.ts
  });
  const firmaCalculada = await calcularHmacSha256Hex(webhookSecret, manifest);
  const coincide = comparacionTiempoConstante(firmaCalculada, parsed.v1);

  return {
    valida: coincide,
    motivo: coincide ? 'firma_valida' : 'firma_invalida',
    ts: tsNum,
    manifest
  };
}

/**
 * Normaliza el estado de Mercado Pago a los estados internos de Trimexi,
 * diferenciando autorización, 3D Secure pendiente, captura definitiva y reembolso parcial.
 */
export function normalizarEstadoMercadoPago(pagoApi) {
  const raw = String(pagoApi?.status || '').toLowerCase();
  const detalle = String(pagoApi?.status_detail || '').toLowerCase();
  const monto = Number(pagoApi?.transaction_amount || 0);
  const reembolsado = Number(pagoApi?.transaction_amount_refunded || 0);

  let requiere3ds = Boolean(pagoApi?.three_ds_info || detalle.includes('challenge') || detalle.includes('3ds'));
  let estado3ds = 'no_aplica';

  if (detalle === 'pending_challenge') {
    return {
      estado: 'requiere_autenticacion',
      requiere3ds: true,
      estado3ds: 'challenge_requerido',
      puedeMarcarPedidoPagado: false
    };
  }

  if (raw === 'approved' && reembolsado > 0 && reembolsado < monto) {
    return {
      estado: 'reembolsado_parcial',
      requiere3ds,
      estado3ds: requiere3ds ? 'autenticado' : 'no_aplica',
      puedeMarcarPedidoPagado: false
    };
  }

  if (requiere3ds) {
    if (raw === 'approved') estado3ds = 'autenticado';
    else if (raw === 'rejected') estado3ds = 'rechazado';
    else estado3ds = 'pendiente';
  }

  const estado = ESTADOS_PAGO_PASARELA[raw] || 'pendiente';
  return {
    estado,
    requiere3ds,
    estado3ds,
    // Regla crítica: 'autorizado' NO equivale a capturado/liquidado. Solo 'confirmado' paga el pedido.
    puedeMarcarPedidoPagado: estado === 'confirmado'
  };
}

/**
 * Verifica los 7 criterios obligatorios contra la respuesta directa de la API oficial de Mercado Pago.
 */
export function verificarTransaccionContraPedido({
  pagoApi,
  pedidoDb,
  entornoEsperado = 'sandbox',
  collectorIdEsperado = null,
  yaProcesada = false
}) {
  if (!pagoApi || !pagoApi.id) {
    return { ok: false, codigo: 'transaccion_inexistente', mensaje: 'La transacción no existe en la API oficial.' };
  }
  if (!pedidoDb || !pedidoDb.id_pedido) {
    return { ok: false, codigo: 'pedido_inexistente', mensaje: 'El identificador de pedido no existe en el sistema.' };
  }
  if (String(pagoApi.external_reference || '') !== String(pedidoDb.id_pedido)) {
    return { ok: false, codigo: 'pedido_no_coincide', mensaje: 'La transacción no corresponde al pedido indicado.' };
  }
  const montoApi = Math.round(Number(pagoApi.transaction_amount || 0) * 100);
  const montoPedido = Math.round(Number(pedidoDb.total || 0) * 100);
  if (montoApi !== montoPedido) {
    return {
      ok: false,
      codigo: 'monto_inconsistente',
      mensaje: `Importe distinto: API reportó ${(montoApi / 100).toFixed(2)} y el pedido requiere ${(montoPedido / 100).toFixed(2)}.`
    };
  }
  if (String(pagoApi.currency_id || '').toUpperCase() !== 'MXN') {
    return {
      ok: false,
      codigo: 'moneda_inconsistente',
      mensaje: `Moneda distinta (${pagoApi.currency_id}); el pedido requiere MXN.`
    };
  }
  const liveEsperado = entornoEsperado === 'produccion';
  if (typeof pagoApi.live_mode === 'boolean' && pagoApi.live_mode !== liveEsperado) {
    return {
      ok: false,
      codigo: 'entorno_inconsistente',
      mensaje: `Entorno distinto: la transacción es live_mode=${pagoApi.live_mode} pero el sistema opera en ${entornoEsperado}.`
    };
  }
  if (collectorIdEsperado && String(pagoApi.collector_id || '') !== String(collectorIdEsperado)) {
    return {
      ok: false,
      codigo: 'cuenta_comercial_inconsistente',
      mensaje: 'La transacción pertenece a otra cuenta comercial.'
    };
  }
  if (yaProcesada) {
    return { ok: false, codigo: 'operacion_duplicada', mensaje: 'Esta operación ya fue procesada previamente.' };
  }

  return { ok: true, codigo: 'verificada', normalizado: normalizarEstadoMercadoPago(pagoApi) };
}

/**
 * Exige HTTPS (permite localhost solo en desarrollo local explícito).
 */
export function validarUrlHttps(url, permitirLocalhostDev = false) {
  try {
    const u = new URL(url);
    if (u.protocol === 'https:') return true;
    if (permitirLocalhostDev && (u.hostname === 'localhost' || u.hostname === '127.0.0.1')) return true;
    return false;
  } catch {
    return false;
  }
}

/**
 * Verifica que un objeto o texto no contenga PAN completo, CVV ni secretos antes de persistir o registrar en logs.
 */
export function contieneDatosSensiblesPago(textoOObjeto) {
  const texto = typeof textoOObjeto === 'string' ? textoOObjeto : JSON.stringify(textoOObjeto || {});
  const patronPan = /(^|[^0-9])\d{13,19}([^0-9]|$)/;
  const patronCvv = /"(cvv|cvc|security_code|card_number|pan|private_key)"\s*:/i;
  return patronPan.test(texto) || patronCvv.test(texto);
}

/**
 * Calcula fecha límite del Complemento para Recepción de Pagos 2.0 conforme a Regla 2.7.1.32 RMF:
 * 5.º día natural del mes inmediato siguiente al mes en que se recibió el pago.
 */
export function calcularFechaLimiteComplementoPago(fechaPagoIso) {
  const fecha = new Date(fechaPagoIso);
  const anio = fecha.getUTCFullYear();
  const mes = fecha.getUTCMonth(); // 0..11
  const limite = new Date(Date.UTC(anio, mes + 1, 5));
  return limite.toISOString().slice(0, 10);
}

/**
 * Calcula SHA-256 en hexadecimal (compatible con navegador, Deno y Node 20+).
 */
export async function calcularSha256Hex(texto) {
  const enc = new TextEncoder().encode(String(texto ?? ''));
  if (globalThis.crypto?.subtle) {
    const buf = await globalThis.crypto.subtle.digest('SHA-256', enc);
    return Array.from(new Uint8Array(buf))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  const { createHash } = await import('node:crypto');
  return createHash('sha256').update(enc).digest('hex');
}

/**
 * Valida datos de tarjeta en memoria y genera un token PCI-safe (nunca retorna PAN completo ni CVV).
 */
export function validarYTokenizarTarjeta({ titular, numero, expiracion, cvv, tipo = 'credito' }) {
  const titularLimpio = String(titular ?? '').trim();
  if (titularLimpio.length < 3 || titularLimpio.length > 100 || !/^[A-Za-zÁÉÍÓÚáéíóúÑñÜü\s.'-]+$/.test(titularLimpio)) {
    throw new Error('Ingresa el nombre completo del titular de la tarjeta (solo letras y espacios).');
  }

  const digitos = String(numero ?? '').replace(/[\s-]/g, '');
  if (!/^\d{13,19}$/.test(digitos)) {
    throw new Error('El número de tarjeta debe tener entre 13 y 19 dígitos.');
  }

  // Algoritmo de Luhn
  let suma = 0;
  let alternar = false;
  for (let i = digitos.length - 1; i >= 0; i--) {
    let n = Number(digitos[i]);
    if (alternar) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    suma += n;
    alternar = !alternar;
  }
  if (suma % 10 !== 0) {
    throw new Error(
      'El número de tarjeta no es válido (falló la verificación Luhn). Verifica los dígitos o usa una tarjeta sandbox válida (ej. 4111 1111 1111 1111 o 4242 4242 4242 4242).'
    );
  }

  const exp = String(expiracion ?? '').trim();
  const matchExp = /^(0[1-9]|1[0-2])\/(\d{2})$/.exec(exp);
  if (!matchExp) {
    throw new Error('La fecha de expiración debe tener formato MM/AA (ej. 08/29).');
  }
  const mesExp = Number(matchExp[1]);
  const anioExp = 2000 + Number(matchExp[2]);
  const ahora = new Date();
  const mesActual = ahora.getMonth() + 1;
  const anioActual = ahora.getFullYear();
  if (anioExp < anioActual || (anioExp === anioActual && mesExp < mesActual)) {
    throw new Error('La tarjeta ingresada se encuentra vencida.');
  }

  const cvvLimpio = String(cvv ?? '').trim();
  if (!/^\d{3,4}$/.test(cvvLimpio)) {
    throw new Error('El código CVV/CVC debe tener 3 o 4 dígitos numéricos.');
  }

  let marca = 'Tarjeta';
  if (/^4/.test(digitos)) marca = 'Visa';
  else if (/^(5[1-5]|2[2-7])/.test(digitos)) marca = 'Mastercard';
  else if (/^3[47]/.test(digitos)) marca = 'Amex';

  const ultimosCuatro = digitos.slice(-4);
  const sufijoAleat = Math.random().toString(36).slice(2, 10).toUpperCase();

  return {
    ok: true,
    marca_tarjeta: marca,
    ultimos_cuatro: ultimosCuatro,
    token_pago_id: `tok_acad_${marca.toLowerCase()}_${ultimosCuatro}_${sufijoAleat}`,
    metodo_pago: tipo === 'debito' ? 'tarjeta_debito' : 'tarjeta_credito'
  };
}

/**
 * Motor de OTP de autorización comercial (6 dígitos, hash SHA-256, 10 min, 5 intentos, 1 uso, cooldown 60s).
 */
export function crearAlmacenOtpMemoria() {
  const registros = new Map();

  return {
    async solicitar({ id_pedido, monto, destino = 'usuario@empresa.mx', ahoraMs = Date.now() }) {
      if (!id_pedido) throw new Error('id_pedido es obligatorio para generar el código.');
      const montoNum = Number(monto);
      if (!Number.isFinite(montoNum) || montoNum <= 0) throw new Error('Importe inválido para autorización.');

      const prev = registros.get(id_pedido);
      if (prev && !prev.usado) {
        const transcurridos = (ahoraMs - prev.ultimo_reenvio_ms) / 1000;
        if (transcurridos < 60) {
          throw new Error(`Espera ${Math.ceil(60 - transcurridos)} segundos antes de reenviar el código.`);
        }
      }

      const arr = new Uint32Array(1);
      if (globalThis.crypto?.getRandomValues) {
        globalThis.crypto.getRandomValues(arr);
      } else {
        const { randomInt } = await import('node:crypto');
        arr[0] = randomInt(0, 1000000);
      }
      const codigo = String(arr[0] % 1000000).padStart(6, '0');
      const salt = Math.random().toString(16).slice(2, 18).padEnd(16, '0');
      const montoStr = montoNum.toFixed(2);
      const codigoHash = await calcularSha256Hex(`${codigo}:${salt}:${id_pedido}:${montoStr}`);

      const registro = {
        id_autorizacion: `otp_${Date.now()}`,
        id_pedido,
        monto_autorizado: montoStr,
        destino,
        codigo_hash_sha256: codigoHash,
        salt_hex: salt,
        intentos: 0,
        max_intentos: 5,
        usado: false,
        expira_ms: ahoraMs + 10 * 60 * 1000,
        ultimo_reenvio_ms: ahoraMs
      };
      registros.set(id_pedido, registro);

      return {
        id_autorizacion: registro.id_autorizacion,
        expira_en: new Date(registro.expira_ms).toISOString(),
        cooldown_segundos: 60,
        codigo_sandbox: codigo
      };
    },

    async verificar({ id_pedido, monto, codigo, ahoraMs = Date.now() }) {
      const reg = registros.get(id_pedido);
      if (!reg) throw new Error('No hay código de autorización activo para este pedido.');
      if (reg.usado) throw new Error('Este código ya fue utilizado o invalidado. Solicita uno nuevo.');
      if (ahoraMs > reg.expira_ms) {
        reg.usado = true;
        throw new Error('El código expiró (vigencia máxima de 10 minutos). Solicita uno nuevo.');
      }
      if (reg.intentos >= reg.max_intentos) {
        reg.usado = true;
        throw new Error('Se alcanzó el límite de 5 intentos fallidos. Solicita un nuevo código.');
      }
      const montoStr = Number(monto).toFixed(2);
      if (reg.monto_autorizado !== montoStr) {
        throw new Error('El importe del pedido no coincide con el código generado.');
      }
      const limpio = String(codigo ?? '').trim();
      if (!/^\d{6}$/.test(limpio)) {
        throw new Error('El código de autorización debe tener exactamente 6 dígitos numéricos.');
      }

      const hash = await calcularSha256Hex(`${limpio}:${reg.salt_hex}:${id_pedido}:${montoStr}`);
      if (hash !== reg.codigo_hash_sha256) {
        reg.intentos += 1;
        if (reg.intentos >= reg.max_intentos) {
          reg.usado = true;
          throw new Error('Código incorrecto. Se agotaron los 5 intentos; solicita un nuevo código.');
        }
        throw new Error(`Código incorrecto. Te quedan ${reg.max_intentos - reg.intentos} intento(s).`);
      }

      reg.usado = true;
      return {
        autorizado: true,
        id_autorizacion: reg.id_autorizacion,
        id_pedido,
        monto_autorizado: Number(montoStr),
        autorizado_en: new Date(ahoraMs).toISOString()
      };
    },

    obtenerRegistroInterno(id_pedido) {
      return registros.get(id_pedido) || null;
    }
  };
}

/**
 * Construye la simulación académica distribuida de timbrado CFDI 4.0 / Complemento 2.0 ante PAC y SAT.
 */
export async function construirSimulacionCfdiDistribuidoSAT({
  folio,
  rfcEmisor,
  razonEmisor,
  rfcReceptor,
  razonReceptor,
  subtotal,
  iva,
  total,
  metodoPagoSat = 'PUE',
  formaPagoSat = '04',
  usoCfdi = 'G03'
}) {
  const fechaTimbrado = new Date().toISOString();
  const uuidSim = globalThis.crypto?.randomUUID
    ? globalThis.crypto.randomUUID().toUpperCase()
    : 'SIM-CFDI-40-' + Date.now();
  const cadenaOriginal = `||4.0|${uuidSim}|${fechaTimbrado}|${rfcEmisor}|${rfcReceptor}|${Number(subtotal).toFixed(2)}|${Number(iva).toFixed(2)}|${Number(total).toFixed(2)}|${metodoPagoSat}|${formaPagoSat}|${usoCfdi}||`;
  const selloDigest = await calcularSha256Hex(cadenaOriginal);
  const selloSimulado = `SIM-SAT-${selloDigest.slice(0, 48).toUpperCase()}`;
  const fechaLimiteComplemento = metodoPagoSat === 'PPD' ? calcularFechaLimiteComplementoPago(fechaTimbrado) : null;

  const xmlSimulado = `<?xml version="1.0" encoding="UTF-8"?>
<!-- SIMULACIÓN ACADÉMICA DISTRIBUIDA (NO TIMBRADO REAL ANTE EL SAT) -->
<cfdi:Comprobante Version="4.0" Serie="TMX" Folio="${folio}" Fecha="${fechaTimbrado}" FormaPago="${formaPagoSat}" MetodoPago="${metodoPagoSat}" Moneda="MXN" SubTotal="${Number(subtotal).toFixed(2)}" Total="${Number(total).toFixed(2)}" TipoDeComprobante="I" Exportacion="01">
  <cfdi:Emisor Rfc="${rfcEmisor}" Nombre="${razonEmisor}" RegimenFiscal="601"/>
  <cfdi:Receptor Rfc="${rfcReceptor}" Nombre="${razonReceptor}" UsoCFDI="${usoCfdi}"/>
  <cfdi:Impuestos TotalImpuestosTrasladados="${Number(iva).toFixed(2)}"/>
  <cfdi:Complemento>
    <tfd:TimbreFiscalDigital Version="1.1" UUID="${uuidSim}" FechaTimbrado="${fechaTimbrado}" RfcProvCertif="PAC000000SIM" SelloCFD="${selloSimulado}" SelloSAT="${selloSimulado}"/>
  </cfdi:Complemento>
</cfdi:Comprobante>`;

  return {
    simulacion_academica: true,
    uuid_fiscal_simulado: uuidSim,
    fecha_timbrado_simulado: fechaTimbrado,
    pac_nodo_simulado: 'PAC-Distribuido-Simulado-MX (Sandbox Académico)',
    metodo_pago_sat: metodoPagoSat,
    forma_pago_sat: formaPagoSat,
    fecha_limite_complemento: fechaLimiteComplemento,
    cadena_original: cadenaOriginal,
    sello_digital_simulado: selloSimulado,
    xml_simulado: xmlSimulado
  };
}
