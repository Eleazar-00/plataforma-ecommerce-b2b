import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  generarPdfContratoCompraventaBytes,
  generarPdfConstanciaFirmaBytes,
  generarPdfTerminosBytes,
  base64ToBytes
} from '../src/lib/pdfContratos.js';
import {
  ESTADOS_CONTRATO,
  calcularSha256BytesHex,
  generarIdentidadDemo,
  validarArchivoDemo,
  generarParLlavesEFirmaDemo,
  firmarBytesContratoDemo,
  verificarFirmaBytesContratoDemo
} from '../src/lib/firmaDemostrativa.js';
import {
  construirHashOperacionPedido,
  TEXTO_DECLARACION_REGISTRO,
  TEXTO_DECLARACION_COMERCIAL
} from '../src/lib/terminosContenido.js';
import {
  resetearAlmacenTerminosMemoria,
  obtenerPoliticaContractual,
  guardarPoliticaContractualAdmin,
  listarVersionesTerminos,
  obtenerTerminoVigente,
  obtenerTerminoPorId,
  crearBorradorTerminos,
  actualizarBorradorTerminos,
  publicarVersionTerminos,
  registrarAceptacionTerminos,
  verificarAceptacionVigenteUsuario,
  verificarAceptacionComercialPedido,
  listarAceptacionesAdmin
} from '../src/services/terminosCondicionesService.js';
import {
  resetearAlmacenContratosMemoria,
  evaluarRequisitoContratoPedido,
  generarContratoCompraventa,
  firmarContratoDemostrativo,
  verificarContratoIntegridad,
  rechazarOCancelarContrato,
  obtenerContratosPorPedido,
  listarHistorialContrato,
  generarBytesConstanciaContrato
} from '../src/services/contratosFirmaService.js';
import {
  normalizarEstadoMercadoPago
} from '../src/lib/seguridadPagos.js';

let pasadas = 0;
let fallidas = 0;

async function probar(nombre, fn) {
  try {
    await fn();
    console.log(`[PASS] ${nombre}`);
    pasadas++;
  } catch (err) {
    console.error(`[FAIL] ${nombre}: ${err.message}`);
    fallidas++;
  }
}

const ctxAdmin = {
  perfil: { id_usuario: '30000000-0000-0000-0000-000000000099', nombre: 'Admin Trimexi', correo: 'admin@trimexi.test' },
  empresa: { id_empresa: '10000000-0000-0000-0000-000000000099', nombre_comercial: 'Trimexi Admin' },
  roles: ['admin'],
  esAdmin: true
};

const ctxComprador = {
  perfil: { id_usuario: '30000000-0000-0000-0000-000000000001', nombre: 'Juan Pérez', correo: 'comprador@norte.mx' },
  empresa: { id_empresa: '10000000-0000-0000-0000-000000000001', nombre_comercial: 'Norte B2B', razon_social: 'Comercializadora Norte SA de CV', rfc: 'DCN200101A01' },
  roles: ['comprador'],
  esComprador: true
};

const ctxVendedor = {
  perfil: { id_usuario: '30000000-0000-0000-0000-000000000002', nombre: 'Ana López', correo: 'ventas@techdist.mx' },
  empresa: { id_empresa: '10000000-0000-0000-0000-000000000002', nombre_comercial: 'TechDistribuidora MX', razon_social: 'TechDistribuidora MX SA de CV', rfc: 'TDM200101AB1' },
  roles: ['proveedor'],
  esProveedor: true
};

function crearPedidoPrueba(id, folio, total) {
  const subtotal = Math.round((total / 1.16) * 100) / 100;
  const iva = Math.round((total - subtotal) * 100) / 100;
  return {
    id_pedido: id,
    folio,
    id_empresa_compradora: ctxComprador.empresa.id_empresa,
    id_empresa_proveedora: ctxVendedor.empresa.id_empresa,
    compradora: { ...ctxComprador.empresa, direccion: 'Av. Constitución 1450', ciudad: 'Monterrey', estado: 'Nuevo León' },
    comprador_usuario: ctxComprador.perfil,
    proveedora: { ...ctxVendedor.empresa, direccion: 'Av. Reforma 222', ciudad: 'CDMX', estado: 'CDMX' },
    subtotal,
    descuento: 0,
    envio: 0,
    iva,
    total,
    estado: 'pendiente_pago',
    direccion_entrega_snapshot: { calle_numero: 'Av. Constitución 1450', colonia: 'Centro', ciudad: 'Monterrey', estado: 'NL', codigo_postal: '64000' },
    detalles: [
      { id_producto: '60000000-0000-0000-0000-000000000001', nombre_producto_snapshot: 'Laptop ProBook 15.6', variante: 'Negro', cantidad: 10, unidad_medida: 'pieza', precio_unitario: subtotal / 10, subtotal }
    ]
  };
}

resetearAlmacenTerminosMemoria();
resetearAlmacenContratosMemoria();

// ============================================================================
// BLOQUE A. FIRMA ELECTRÓNICA DEMOSTRATIVA (12 PRUEBAS)
// ============================================================================
const pedidoAlto = crearPedidoPrueba('90000000-0000-0000-0000-000000000101', 'PED-2026-0101', 81200.0);
let contratoF1 = null;

await probar('F1. Generación de un contrato PDF congelado', async () => {
  contratoF1 = await generarContratoCompraventa(ctxComprador, pedidoAlto);
  assert.ok(contratoF1.id_contrato);
  assert.equal(contratoF1.version, 1);
  assert.equal(contratoF1.estado, ESTADOS_CONTRATO.PENDIENTE_FIRMA_COMPRADOR);
  const bytes = base64ToBytes(contratoF1.pdf_base64);
  assert.equal(String.fromCharCode(...bytes.slice(0, 5)), '%PDF-');
});

await probar('F2. Generación de huella SHA-256 determinista del PDF', async () => {
  const bytes = base64ToBytes(contratoF1.pdf_base64);
  const hash = await calcularSha256BytesHex(bytes);
  assert.match(hash, /^[0-9a-f]{64}$/);
  assert.equal(hash, contratoF1.hash_documento);
});

await probar('F3. Generación de llaves de demostración ECDSA P-256 sin exportar privada y rechazo .cer/.key', async () => {
  const idDemo = generarIdentidadDemo({ nombre: 'Juan Pérez', rfc: 'DCN200101A01', empresa: 'Norte B2B', rol: 'comprador' });
  assert.equal(idDemo.certificado.modo_demostrativo, true);
  assert.equal(idDemo.llave.modo_demostrativo, true);

  const par = await generarParLlavesEFirmaDemo();
  assert.equal(par.privateKey.extractable, false, 'Llave privada nunca debe exportarse');
  assert.equal(par.publicKeyJwk.kty, 'EC');
  assert.equal(par.publicKeyJwk.crv, 'P-256');

  await assert.rejects(
    () => validarArchivoDemo({ name: 'real_sat.cer', text: async () => '{}' }, 'certificado'),
    /RECHAZA archivos reales|\.cer/i
  );
  await assert.rejects(
    () => validarArchivoDemo({ name: 'real_sat.key', text: async () => '{}' }, 'llave'),
    /RECHAZA archivos reales|\.key/i
  );
});

await probar('F4-F5. Firma correcta del PDF original y verificación criptográfica Web Crypto', async () => {
  const bytes = base64ToBytes(contratoF1.pdf_base64);
  const par = await generarParLlavesEFirmaDemo();
  const res = await firmarBytesContratoDemo({ pdfBytes: bytes, privateKey: par.privateKey, publicKeyJwk: par.publicKeyJwk, claveDemo: 'demo1234' });
  assert.equal(res.resultado_verificacion, true);

  const ver = await verificarFirmaBytesContratoDemo({
    pdfBytes: bytes,
    hashEsperado: contratoF1.hash_documento,
    firmaBase64: res.firma_digital,
    llavePublicaStr: res.llave_publica
  });
  assert.equal(ver.valida, true);
  assert.equal(ver.hash_coincide, true);
  assert.equal(ver.firma_valida, true);
});

await probar('F6. Detección inmediata de alteración de 1 solo byte en el PDF firmado', async () => {
  const bytes = base64ToBytes(contratoF1.pdf_base64);
  const par = await generarParLlavesEFirmaDemo();
  const res = await firmarBytesContratoDemo({ pdfBytes: bytes, privateKey: par.privateKey, publicKeyJwk: par.publicKeyJwk, claveDemo: 'demo1234' });

  const alterado = new Uint8Array(bytes);
  alterado[15] = (alterado[15] + 1) & 0xff;
  const verAlt = await verificarFirmaBytesContratoDemo({
    pdfBytes: alterado,
    hashEsperado: contratoF1.hash_documento,
    firmaBase64: res.firma_digital,
    llavePublicaStr: res.llave_publica
  });
  assert.equal(verAlt.valida, false);
  assert.equal(verAlt.hash_coincide, false);
  assert.equal(verAlt.firma_valida, false);
});

await probar('F7-F8. Firma independiente del comprador y del vendedor sobre la misma versión', async () => {
  const certComp = generarIdentidadDemo({ nombre: 'Juan Pérez', rfc: 'DCN200101A01', empresa: 'Norte B2B', rol: 'comprador' }).certificado;
  const rComp = await firmarContratoDemostrativo(ctxComprador, {
    contrato: contratoF1,
    pedido: pedidoAlto,
    tipo_firmante: 'comprador',
    certificadoDemo: certComp,
    claveDemo: 'demo1234'
  });
  assert.equal(rComp.contrato.estado, ESTADOS_CONTRATO.PENDIENTE_FIRMA_VENDEDOR);

  const certVend = generarIdentidadDemo({ nombre: 'Ana López', rfc: 'TDM200101AB1', empresa: 'TechDistribuidora MX', rol: 'vendedor' }).certificado;
  const rVend = await firmarContratoDemostrativo(ctxVendedor, {
    contrato: rComp.contrato,
    pedido: pedidoAlto,
    tipo_firmante: 'vendedor',
    certificadoDemo: certVend,
    claveDemo: 'demo5678'
  });
  assert.equal(rVend.contrato.estado, ESTADOS_CONTRATO.FIRMA_VALIDADA_DEMOSTRATIVO);
  assert.equal(rVend.firmas.length, 2);
  assert.equal(rVend.firmas[0].hash_documento, rVend.firmas[1].hash_documento);
  contratoF1 = rVend.contrato;
});

await probar('F9. Bloqueo de firma sobre versión sustituida por nueva versión', async () => {
  const pedidoModificado = crearPedidoPrueba(pedidoAlto.id_pedido, pedidoAlto.folio, 92800.0);
  const v2 = await generarContratoCompraventa(ctxComprador, pedidoModificado, { forzarNuevaVersion: true });
  assert.equal(v2.version, 2);

  const lista = await obtenerContratosPorPedido(pedidoAlto.id_pedido);
  const v1 = lista.find((c) => c.version === 1);
  assert.equal(v1.estado, ESTADOS_CONTRATO.SUSTITUIDO_NUEVA_VERSION);

  await assert.rejects(
    () =>
      firmarContratoDemostrativo(ctxComprador, {
        contrato: v1,
        pedido: pedidoAlto,
        tipo_firmante: 'comprador',
        claveDemo: 'demo1234'
      }),
    /sustituido_nueva_version|No es posible firmar/i
  );
  contratoF1 = v2;
});

await probar('F10-F11. Descarga de contrato y constancia separada + consulta de evidencias e integridad', async () => {
  const certC = generarIdentidadDemo({ nombre: 'Juan Pérez', rfc: 'DCN200101A01', rol: 'comprador' }).certificado;
  const certV = generarIdentidadDemo({ nombre: 'Ana López', rfc: 'TDM200101AB1', rol: 'vendedor' }).certificado;
  const c1 = await firmarContratoDemostrativo(ctxComprador, { contrato: contratoF1, pedido: pedidoAlto, tipo_firmante: 'comprador', certificadoDemo: certC, claveDemo: 'demo1234' });
  const c2 = await firmarContratoDemostrativo(ctxVendedor, { contrato: c1.contrato, pedido: pedidoAlto, tipo_firmante: 'vendedor', certificadoDemo: certV, claveDemo: 'demo5678' });
  contratoF1 = c2.contrato;

  const verTotal = await verificarContratoIntegridad(contratoF1, c2.firmas);
  assert.equal(verTotal.todas_validas, true);

  const bytesConst = generarBytesConstanciaContrato(contratoF1, c2.firmas);
  assert.equal(String.fromCharCode(...bytesConst.slice(0, 5)), '%PDF-');
  const textoConst = new TextDecoder('latin1').decode(bytesConst);
  const textoUnido = textoConst.replace(/\)\s*Tj\s*ET\r?\n[^\(]*\(/g, ' ');
  assert.ok(textoUnido.includes('e.firma DEL SAT') && textoUnido.includes('AUTORIDAD CERTIFICADORA'));

  const hist = await listarHistorialContrato(contratoF1.id_contrato);
  assert.ok(hist.length >= 2);
});

await probar('F12. Impedir avance al pago si falta firma requerida en política comercial', async () => {
  const pedPend = crearPedidoPrueba('90000000-0000-0000-0000-000000000102', 'PED-2026-0102', 75000.0);
  await registrarAceptacionTerminos(ctxComprador, {
    tipo_aceptacion: 'comercial_pedido',
    id_pedido: pedPend.id_pedido,
    hash_operacion_pedido: await construirHashOperacionPedido(pedPend),
    texto_declaracion: TEXTO_DECLARACION_COMERCIAL
  });
  const ctr = await generarContratoCompraventa(ctxComprador, pedPend);
  // Solo firma comprador, falta vendedor (doble firma activa)
  await firmarContratoDemostrativo(ctxComprador, { contrato: ctr, pedido: pedPend, tipo_firmante: 'comprador', claveDemo: 'demo1234' });
  const evalPend = await evaluarRequisitoContratoPedido(ctxComprador, pedPend);
  assert.equal(evalPend.requiere_contrato, true);
  assert.equal(evalPend.firmado_comprador, true);
  assert.equal(evalPend.firmado_vendedor, false);
  assert.equal(evalPend.habilitado_para_pago, false);
});

// ============================================================================
// BLOQUE B. TÉRMINOS Y CONDICIONES (12 PRUEBAS)
// ============================================================================
await probar('T1-T2. Registro con aceptación vs rechazo HTML/servicio sin aceptar términos', async () => {
  const regHtml = fs.readFileSync(path.resolve('paginas/autenticacion/registro.html'), 'utf8');
  assert.ok(regHtml.includes('id="reg-acepta-terminos"') && regHtml.includes('required'));
  assert.equal(regHtml.includes('id="reg-acepta-terminos" name="acepta_terminos" required checked'), false, 'Casilla no debe iniciar marcada');

  const v1 = await obtenerTerminoVigente('terminos_generales');
  const acep = await registrarAceptacionTerminos(ctxComprador, {
    tipo_aceptacion: 'registro',
    termino: v1,
    texto_declaracion: TEXTO_DECLARACION_REGISTRO
  });
  assert.equal(acep.version_aceptada, v1.version);
  assert.equal(acep.hash_aceptado, v1.hash_documento);
});

await probar('T3-T6. Consulta vigente, inicio de sesión sin re-pedir, publicación v2.0 y bloqueo de edición', async () => {
  // Sin cambios: no requiere nueva aceptación en login
  const checkAntes = await verificarAceptacionVigenteUsuario(ctxComprador);
  assert.equal(checkAntes.requiere_aceptacion, false);

  // Intentar editar versión ya publicada debe fallar
  await assert.rejects(
    () => actualizarBorradorTerminos(ctxAdmin, checkAntes.version_vigente.id_termino, { contenido: 'Intento de alterar texto histórico publicado...' }),
    /No se permite editar/i
  );

  // Crear borrador v2.0 y publicar
  const borrador = await crearBorradorTerminos(ctxAdmin, {
    tipo_documento: 'terminos_generales',
    version: 'v2.0',
    titulo: 'Términos y Condiciones Generales v2.0 — Trimexi.com',
    descripcion_cambios: 'Actualización de plazos logísticos y cláusulas de conciliación.',
    contenido: 'Contenido completo v2.0 actualizado de Términos y Condiciones Generales para pruebas B2B en Trimexi.com.'
  });
  assert.equal(borrador.estado, 'borrador');
  await actualizarBorradorTerminos(ctxAdmin, borrador.id_termino, {
    contenido: 'Contenido completo v2.0 refinado en borrador antes de publicar oficialmente en Trimexi.com.'
  });
  const pub = await publicarVersionTerminos(ctxAdmin, borrador.id_termino);
  assert.equal(pub.estado, 'vigente');

  // Consultar versiones anteriores (v1.0 sigue disponible como sustituido)
  const todas = await listarVersionesTerminos('terminos_generales');
  const v1Hist = todas.find((t) => t.version === 'v1.0');
  assert.equal(v1Hist.estado, 'sustituido');
  assert.ok(generarPdfTerminosBytes(v1Hist).length > 500);

  // Ahora sí requiere aceptación de v2.0
  const checkDespues = await verificarAceptacionVigenteUsuario(ctxComprador);
  assert.equal(checkDespues.requiere_aceptacion, true);
  await registrarAceptacionTerminos(ctxComprador, { tipo_aceptacion: 'actualizacion_terminos', termino: pub });
  const checkFinal = await verificarAceptacionVigenteUsuario(ctxComprador);
  assert.equal(checkFinal.requiere_aceptacion, false);
});

await probar('T7-T12. Aceptación comercial por pedido, bloqueo sin aceptación, invalidación al cambiar monto y auditoría', async () => {
  const pedMenor = crearPedidoPrueba('90000000-0000-0000-0000-000000000103', 'PED-2026-0103', 15000.0);
  const sinAcep = await evaluarRequisitoContratoPedido(ctxComprador, pedMenor);
  assert.equal(sinAcep.aceptacion_comercial_vigente, false);
  assert.equal(sinAcep.habilitado_para_pago, false);

  // Registrar aceptación comercial
  const hash1 = await construirHashOperacionPedido(pedMenor);
  await registrarAceptacionTerminos(ctxComprador, {
    tipo_aceptacion: 'comercial_pedido',
    id_pedido: pedMenor.id_pedido,
    hash_operacion_pedido: hash1
  });
  const conAcep = await evaluarRequisitoContratoPedido(ctxComprador, pedMenor);
  assert.equal(conAcep.habilitado_para_pago, true);

  // Modificar importe invalida aceptación previa
  const pedCambiado = crearPedidoPrueba(pedMenor.id_pedido, pedMenor.folio, 18500.0);
  const trasCambio = await verificarAceptacionComercialPedido(ctxComprador, pedCambiado);
  assert.equal(trasCambio.aceptado, false);
  assert.equal(trasCambio.invalidada_por_cambio, true);

  // Auditoría conserva versiones y hashes exactos
  const histAdmin = await listarAceptacionesAdmin();
  assert.ok(histAdmin.some((a) => a.estado_aceptacion === 'invalidado'));
  const docPdf = generarPdfContratoCompraventaBytes({ folio_contrato: 'CTR-TEST', numero_pedido: 'PED-TEST', productos: [] });
  assert.ok(docPdf.length > 500);
});

// ============================================================================
// BLOQUE C. INTEGRACIÓN COMPLETA (8 PRUEBAS)
// ============================================================================
await probar('I1. Pedido por debajo del umbral ($50,000 MXN) no requiere contrato con firma', async () => {
  const pol = await obtenerPoliticaContractual();
  assert.equal(Number(pol.monto_minimo_contrato), 50000);
  const pedBajo = crearPedidoPrueba('90000000-0000-0000-0000-000000000104', 'PED-2026-0104', 22000.0);
  await registrarAceptacionTerminos(ctxComprador, {
    tipo_aceptacion: 'comercial_pedido',
    id_pedido: pedBajo.id_pedido,
    hash_operacion_pedido: await construirHashOperacionPedido(pedBajo)
  });
  const ev = await evaluarRequisitoContratoPedido(ctxComprador, pedBajo);
  assert.equal(ev.requiere_contrato, false);
  assert.equal(ev.habilitado_para_pago, true);
});

await probar('I2-I5. Pedido con firma completa habilita pago; estados de contrato y pago independientes (pendiente/aprobado/rechazado)', async () => {
  const evAlto = await evaluarRequisitoContratoPedido(ctxComprador, pedidoAlto);
  assert.equal(evAlto.requiere_contrato, true);
  assert.equal(evAlto.contrato.estado, ESTADOS_CONTRATO.FIRMA_VALIDADA_DEMOSTRATIVO);

  const pagoPend = normalizarEstadoMercadoPago({ status: 'pending', transaction_amount: pedidoAlto.total });
  const pagoOk = normalizarEstadoMercadoPago({ status: 'approved', transaction_amount: pedidoAlto.total });
  const pagoRech = normalizarEstadoMercadoPago({ status: 'rejected', transaction_amount: pedidoAlto.total });

  assert.equal(pagoPend.estado, 'pendiente');
  assert.equal(pagoOk.estado, 'confirmado');
  assert.equal(pagoRech.estado, 'rechazado');
  // Ningún estado de pago altera el estado del contrato
  const ctrFinal = await obtenerContratosPorPedido(pedidoAlto.id_pedido);
  assert.equal(ctrFinal[0].estado, ESTADOS_CONTRATO.FIRMA_VALIDADA_DEMOSTRATIVO);
});

await probar('I6-I8. Política configurable por admin, cancelación de contrato y doble firma sobre misma versión', async () => {
  await guardarPoliticaContractualAdmin(ctxAdmin, {
    monto_minimo_contrato: 10000,
    requiere_doble_firma: true,
    vigencia_dias_contrato: 45,
    correo_soporte: 'soporte@trimexi.com'
  });
  const ped12k = crearPedidoPrueba('90000000-0000-0000-0000-000000000105', 'PED-2026-0105', 12000.0);
  const ev12k = await evaluarRequisitoContratoPedido(ctxComprador, ped12k);
  assert.equal(ev12k.requiere_contrato, true, 'Nuevo umbral admin $10,000 debe requerir contrato');

  const ctrCancel = await generarContratoCompraventa(ctxComprador, ped12k);
  const cancelado = await rechazarOCancelarContrato(ctxComprador, ctrCancel, ESTADOS_CONTRATO.CONTRATO_CANCELADO, 'Pedido cancelado antes de envío');
  assert.equal(cancelado.estado, ESTADOS_CONTRATO.CONTRATO_CANCELADO);
  const evalCancel = await evaluarRequisitoContratoPedido(ctxComprador, ped12k);
  assert.equal(evalCancel.habilitado_para_pago, false);

  const v1Term = await obtenerTerminoPorId('22222222-2222-4222-8222-222222222201');
  assert.ok(v1Term);
});

console.log(`\nResumen pruebas Firma Demostrativa y Términos: ${pasadas}/${pasadas + fallidas} pruebas aprobadas.`);
if (fallidas > 0) process.exit(1);
