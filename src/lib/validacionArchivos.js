/**
 * Validaciones de archivos y datos fiscales previas a envío a Supabase Storage / PostgreSQL.
 * Alineado con los límites definidos en `005_storage_policies.sql` y reglas de M9.
 */

const MB = 1024 * 1024;

export function validarRFC(rfc) {
  const limpio = String(rfc || '').trim().toUpperCase();
  return /^[A-ZÑ&]{3,4}[0-9]{6}[A-Z0-9]{3}$/.test(limpio);
}

export function validarCodigoPostal(cp) {
  return /^[0-9]{5}$/.test(String(cp || '').trim());
}

export function validarImagenesProducto(archivos) {
  const permitidos = ['image/jpeg', 'image/png', 'image/webp'];
  if (archivos.length > 6) {
    throw new Error('Máximo 6 imágenes por producto.');
  }
  for (const archivo of archivos) {
    if (!permitidos.includes(archivo.type)) {
      throw new Error(`Formato no permitido para "${archivo.name}". Usa JPG, PNG o WebP.`);
    }
    if (archivo.size > 5 * MB) {
      throw new Error(`La imagen "${archivo.name}" excede el límite de 5 MB.`);
    }
  }
}

export function validarDocumentoPrivado(archivo) {
  const permitidos = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'];
  if (!archivo) return;
  if (!permitidos.includes(archivo.type)) {
    throw new Error(`Formato no permitido para "${archivo.name}". Usa PDF, JPG, PNG o WebP.`);
  }
  if (archivo.size > 10 * MB) {
    throw new Error(`El archivo "${archivo.name}" excede el límite de 10 MB.`);
  }
}

export function validarFacturaFiscal(archivo, tipo) {
  if (!archivo) return;
  if (archivo.size > 10 * MB) {
    throw new Error(`El archivo "${archivo.name}" excede el límite de 10 MB.`);
  }
  const nombre = archivo.name.toLowerCase();
  if (tipo === 'pdf' && !nombre.endsWith('.pdf')) {
    throw new Error('La factura PDF debe tener extensión .pdf.');
  }
  if (tipo === 'xml' && !nombre.endsWith('.xml')) {
    throw new Error('La factura XML debe tener extensión .xml.');
  }
}
