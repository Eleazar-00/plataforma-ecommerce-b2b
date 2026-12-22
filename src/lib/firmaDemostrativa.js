/**
 * MÓDULO CRIPTOGRÁFICO DE FIRMA ELECTRÓNICA DEMOSTRATIVA (Web Crypto ECDSA P-256 + SHA-256)
 *
 * SIMULACIÓN ACADÉMICA DE FIRMA ELECTRÓNICA — NO CONECTADA AL SAT.
 * - Utiliza exclusivamente credenciales JSON demostrativas (certificado-demo.json y llave-demo.enc.json).
 * - Rechaza archivos .cer, .key, .pfx, .p12 o .pem reales del SAT.
 * - La llave privada vive únicamente en memoria durante la firma (nunca se exporta ni almacena).
 * - Firma directamente los bytes exactos del PDF original (detached signature).
 */

export const ALGORITMO_FIRMA_DEMO = 'ECDSA-P256-SHA256-DEMO';

export const ESTADOS_CONTRATO = Object.freeze({
  PENDIENTE_GENERACION: 'pendiente_generacion',
  PENDIENTE_FIRMA_COMPRADOR: 'pendiente_firma_comprador',
  FIRMADO_COMPRADOR: 'firmado_comprador',
  PENDIENTE_FIRMA_VENDEDOR: 'pendiente_firma_vendedor',
  FIRMADO_AMBAS_PARTES: 'firmado_ambas_partes',
  FIRMA_EN_VERIFICACION: 'firma_en_verificacion',
  FIRMA_VALIDADA_DEMOSTRATIVO: 'firma_validada_demostrativo',
  FIRMA_NO_VALIDA: 'firma_no_valida',
  CONTRATO_RECHAZADO: 'contrato_rechazado',
  CONTRATO_CANCELADO: 'contrato_cancelado',
  SUSTITUIDO_NUEVA_VERSION: 'sustituido_nueva_version'
});

export const ETIQUETAS_ESTADO_CONTRATO = Object.freeze({
  pendiente_generacion: 'Pendiente de generación',
  pendiente_firma_comprador: 'Pendiente de firma del comprador',
  firmado_comprador: 'Firmado por el comprador',
  pendiente_firma_vendedor: 'Pendiente de firma del vendedor',
  firmado_ambas_partes: 'Firmado por ambas partes',
  firma_en_verificacion: 'Firma en proceso de verificación',
  firma_validada_demostrativo: 'Firma validada en modo demostrativo',
  firma_no_valida: 'Firma no válida',
  contrato_rechazado: 'Contrato rechazado',
  contrato_cancelado: 'Contrato cancelado',
  sustituido_nueva_version: 'Contrato sustituido por nueva versión'
});

function obtenerSubtle() {
  if (!globalThis.crypto?.subtle) {
    throw new Error('La API Web Crypto (crypto.subtle) no está disponible en este entorno.');
  }
  return globalThis.crypto.subtle;
}

function bytesToBase64Url(bytes) {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

function base64ToUint8(b64) {
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(b64, 'base64'));
  }
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/**
 * Calcula huella SHA-256 hexadecimal determinista sobre bytes exactos (Uint8Array).
 */
export async function calcularSha256BytesHex(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length === 0) {
    throw new Error('Se requieren bytes válidos del PDF para calcular la huella SHA-256.');
  }
  const subtle = obtenerSubtle();
  const digest = await subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/**
 * Genera el paquete demostrativo en memoria (certificado-demo.json y llave-demo.enc.json).
 * Nunca genera ni simula certificados X.509 ni archivos .cer/.key del SAT.
 */
export function generarIdentidadDemo({ nombre, rfc, empresa, rol = 'comprador' }) {
  const ahora = new Date().toISOString();
  const sufijo = Math.random().toString(36).slice(2, 8).toUpperCase();
  const certId = `CERT-DEMO-${sufijo}-${Date.now().toString().slice(-4)}`;
  const rfcDemo = String(rfc || 'XAXX010101000').trim().toUpperCase().slice(0, 13);

  const certificado = {
    nombre_archivo: 'certificado-demo.json',
    titular_demostrativo: String(nombre || 'Representante Demostrativo').trim(),
    rfc_demostrativo: rfcDemo,
    empresa_representada: String(empresa || 'Empresa Demostrativa').trim(),
    rol_en_operacion: rol,
    identificador_certificado: certId,
    fecha_generacion: ahora,
    estado: 'certificado de prueba',
    modo_demostrativo: true,
    aviso: 'SIMULACIÓN ACADÉMICA DE FIRMA ELECTRÓNICA — NO CONECTADA AL SAT. No es un certificado X.509 oficial.'
  };

  const llave = {
    nombre_archivo: 'llave-demo.enc.json',
    identificador_llave: `KEY-DEMO-${sufijo}`,
    certificado_asociado: certId,
    algoritmo_criptografico: ALGORITMO_FIRMA_DEMO,
    estado: 'llave criptográfica de prueba (generada en memoria durante la firma)',
    modo_demostrativo: true,
    aviso: 'Llave de demostración exclusiva para pruebas académicas. La clave privada real permanece en Web Crypto y nunca se exporta.'
  };

  return { certificado, llave };
}

/**
 * Valida archivos seleccionados por el usuario y rechaza estrictamente archivos reales del SAT (.cer/.key/.pfx).
 */
export async function validarArchivoDemo(file, tipoEsperado = 'certificado') {
  if (!file) throw new Error('Selecciona un archivo JSON de demostración.');
  const nombre = String(file.name || '').toLowerCase();

  if (/\.(cer|key|pfx|p12|pem|der)$/i.test(nombre)) {
    throw new Error(
      'Por seguridad, este módulo académico RECHAZA archivos reales del SAT (.cer, .key, .pfx, .pem). Utiliza únicamente archivos de demostración .json (certificado-demo.json / llave-demo.enc.json).'
    );
  }
  if (!nombre.endsWith('.json')) {
    throw new Error('Solo se aceptan archivos de demostración en formato .json.');
  }
  const texto = await file.text();
  let parsed;
  try {
    parsed = JSON.parse(texto);
  } catch {
    throw new Error('El archivo de demostración no contiene JSON válido.');
  }
  if (!parsed || parsed.modo_demostrativo !== true) {
    throw new Error('El archivo JSON debe pertenecer al formato de demostración (modo_demostrativo: true).');
  }
  if (tipoEsperado === 'certificado' && !parsed.identificador_certificado) {
    throw new Error('El archivo no corresponde a certificado-demo.json.');
  }
  if (tipoEsperado === 'llave' && !parsed.identificador_llave) {
    throw new Error('El archivo no corresponde a llave-demo.enc.json.');
  }
  return parsed;
}

/**
 * Genera un par de llaves ECDSA P-256 en Web Crypto manteniendo la llave privada NO exportable.
 */
export async function generarParLlavesEFirmaDemo() {
  const subtle = obtenerSubtle();
  const keyPair = await subtle.generateKey(
    { name: 'ECDSA', namedCurve: 'P-256' },
    false, // La llave privada NO se exporta ni se almacena
    ['sign', 'verify']
  );
  const publicKeyJwk = await subtle.exportKey('jwk', keyPair.publicKey);
  return {
    privateKey: keyPair.privateKey,
    publicKey: keyPair.publicKey,
    publicKeyJwk,
    llavePublicaJson: JSON.stringify(publicKeyJwk)
  };
}

/**
 * Verifica una firma detached ECDSA P-256 + SHA-256 contra los bytes exactos del PDF original.
 */
export async function verificarFirmaBytesContratoDemo({ pdfBytes, hashEsperado, firmaBase64, llavePublicaStr }) {
  try {
    if (!(pdfBytes instanceof Uint8Array) || pdfBytes.length === 0) {
      return { valida: false, hash_coincide: false, firma_valida: false, motivo: 'Bytes del PDF ausentes.' };
    }
    const hashCalculado = await calcularSha256BytesHex(pdfBytes);
    const hashCoincide = !hashEsperado || hashCalculado === hashEsperado;

    const jwk = typeof llavePublicaStr === 'string' ? JSON.parse(llavePublicaStr) : llavePublicaStr;
    const subtle = obtenerSubtle();
    const publicKey = await subtle.importKey(
      'jwk',
      jwk,
      { name: 'ECDSA', namedCurve: 'P-256' },
      false,
      ['verify']
    );
    const firmaBytes = base64ToUint8(firmaBase64);
    const firmaValida = await subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      publicKey,
      firmaBytes,
      pdfBytes
    );

    const valida = Boolean(hashCoincide && firmaValida);
    return {
      valida,
      hash_coincide: hashCoincide,
      firma_valida: firmaValida,
      hash_calculado: hashCalculado,
      motivo: valida
        ? 'Firma criptográfica y huella SHA-256 verificadas correctamente en modo demostrativo.'
        : !hashCoincide
          ? 'Integridad comprometida: la huella SHA-256 del documento no coincide con el original firmado.'
          : 'Firma digital inválida para el documento o llave pública proporcionada.'
    };
  } catch (err) {
    return {
      valida: false,
      hash_coincide: false,
      firma_valida: false,
      motivo: `Error al verificar firma: ${err.message}`
    };
  }
}

/**
 * Firma los bytes exactos del PDF inmutable con ECDSA P-256 + SHA-256 en memoria
 * y verifica el resultado antes de devolver la evidencia.
 * Nunca guarda ni retorna la llave privada ni la contraseña de prueba.
 */
export async function firmarBytesContratoDemo({ pdfBytes, privateKey, publicKeyJwk, claveDemo }) {
  const claveLimpia = String(claveDemo ?? '').trim();
  if (claveLimpia.length < 4) {
    throw new Error('Introduce la clave de demostración (mínimo 4 caracteres) para continuar.');
  }
  if (!(pdfBytes instanceof Uint8Array) || pdfBytes.length === 0) {
    throw new Error('No se encontraron los bytes originales del contrato PDF para firmar.');
  }
  if (!privateKey || !publicKeyJwk) {
    throw new Error('No se encontró el par de llaves criptográficas de demostración en memoria.');
  }

  const subtle = obtenerSubtle();
  const hashDocumento = await calcularSha256BytesHex(pdfBytes);
  const sigBuffer = await subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' },
    privateKey,
    pdfBytes
  );

  const firmaBase64 = bytesToBase64Url(new Uint8Array(sigBuffer));
  const llavePublicaJson = typeof publicKeyJwk === 'string' ? publicKeyJwk : JSON.stringify(publicKeyJwk);

  const verificacion = await verificarFirmaBytesContratoDemo({
    pdfBytes,
    hashEsperado: hashDocumento,
    firmaBase64,
    llavePublicaStr: llavePublicaJson
  });

  if (!verificacion.valida) {
    throw new Error(`La firma no pudo verificarse criptográficamente: ${verificacion.motivo}`);
  }

  return {
    hash_documento: hashDocumento,
    algoritmo: ALGORITMO_FIRMA_DEMO,
    firma_digital: firmaBase64,
    llave_publica: llavePublicaJson,
    resultado_verificacion: true,
    modo_demostrativo: true
  };
}
