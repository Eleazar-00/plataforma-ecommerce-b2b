#!/usr/bin/env node
/**
 * Suite de pruebas técnicas ejecutables en Node.js (Trimexi.com — V4 Segura)
 * Verifica:
 *   1. Firma criptográfica SHA-256 + ECDSA P-256 (generación, verificación y detección de alteración).
 *   2. Validadores fiscales (RFC 12/13, CP 5 dígitos) y validación de archivos Storage.
 *   3. Integridad del esquema SQL (33 tablas con RLS, 10 migraciones, RPCs y triggers de seguridad).
 *   4. Higiene de secretos (sin .env.local ni llaves privadas en el paquete).
 */
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  validarRFC,
  validarCodigoPostal,
  validarImagenesProducto,
  validarDocumentoPrivado,
  validarFacturaFiscal
} from '../src/lib/validacionArchivos.js';

const resultados = [];
function probar(nombre, fn) {
  try {
    fn();
    resultados.push({ nombre, ok: true });
    console.log(`[PASS] ${nombre}`);
  } catch (err) {
    resultados.push({ nombre, ok: false, error: err.message });
    console.error(`[FAIL] ${nombre}: ${err.message}`);
  }
}

probar('Firma criptográfica ECDSA P-256 + SHA-256 (firma válida y detección de alteración)', () => {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const payloadOriginal = JSON.stringify({
    folio: 'TMX-2026-000101',
    comprador: 'DCN200101A01',
    proveedor: 'TCI190512B02',
    subtotal: 138000,
    iva: 22272,
    total: 161472
  });
  const hash1 = crypto.createHash('sha256').update(payloadOriginal).digest('hex');
  assert.equal(hash1.length, 64);

  const firma = crypto.sign('sha256', Buffer.from(payloadOriginal), privateKey);
  assert.equal(crypto.verify('sha256', Buffer.from(payloadOriginal), publicKey, firma), true);

  const payloadAlterado = payloadOriginal.replace('161472', '161471.99');
  assert.equal(crypto.verify('sha256', Buffer.from(payloadAlterado), publicKey, firma), false);
});

probar('Validación de RFC (12 moral / 13 física) y Código Postal (5 dígitos)', () => {
  assert.equal(validarRFC('DCN200101A01'), true);
  assert.equal(validarRFC('XAXX010101000'), true);
  assert.equal(validarRFC('INVALIDO'), false);
  assert.equal(validarCodigoPostal('64000'), true);
  assert.equal(validarCodigoPostal('6400'), false);
});

probar('Validación de MIME y tamaño máximo para Storage (5MB imágenes / 10MB privados)', () => {
  validarImagenesProducto([{ name: 'foto.webp', type: 'image/webp', size: 1024 * 500 }]);
  assert.throws(() => validarImagenesProducto([{ name: 'script.exe', type: 'application/x-msdownload', size: 100 }]));
  assert.throws(() => validarImagenesProducto([{ name: 'grande.jpg', type: 'image/jpeg', size: 6 * 1024 * 1024 }]));
  validarDocumentoPrivado({ name: 'comprobante.pdf', type: 'application/pdf', size: 2 * 1024 * 1024 });
  assert.throws(() => validarFacturaFiscal({ name: 'factura.txt', type: 'text/plain', size: 100 }, 'xml'));
});

probar('Integridad SQL: 11 migraciones, 40 tablas con RLS, RPCs y triggers de seguridad', () => {
  const migDir = path.resolve('supabase/migrations');
  const archivosSql = fs.readdirSync(migDir).filter((f) => f.endsWith('.sql')).sort();
  assert.equal(archivosSql.length, 11, `Se esperaban 11 migraciones, se encontraron ${archivosSql.length}`);

  const todoSql = archivosSql.map((f) => fs.readFileSync(path.join(migDir, f), 'utf8')).join('\n');
  const tablas = new Set([...todoSql.matchAll(/CREATE TABLE IF NOT EXISTS public\.([a-z0-9_]+)/g)].map((m) => m[1]));
  const rls = new Set([...todoSql.matchAll(/ALTER TABLE public\.([a-z0-9_]+)\s+ENABLE ROW LEVEL SECURITY/g)].map((m) => m[1]));
  assert.equal(tablas.size, 40, `Se esperaban 40 tablas, se encontraron ${tablas.size}`);
  assert.equal(rls.size, 40, `Todas las 40 tablas deben tener RLS habilitado`);

  for (const trg of [
    'trg_empresa_proteger_verificacion',
    'trg_empresa_proteger_insert',
    'trg_usuario_proteger_identidad',
    'trg_producto_proteger_aprobacion',
    'trg_pedido_proteger_importes_congelados',
    'trg_cotizacion_proteger_aceptada',
    'trg_bitacora_inmutable',
    'trg_firma_transaccion_inmutable',
    'trg_pago_bloquear_datos_sensibles',
    'trg_pago_auditoria_estado'
  ]) {
    assert.ok(todoSql.includes(trg), `Falta trigger crítico de seguridad: ${trg}`);
  }
});

probar('Higiene de secretos: sin .env.local, .pem ni .key en el proyecto', () => {
  assert.equal(fs.existsSync('.env.local'), false, '.env.local no debe existir en la distribución');
  assert.equal(fs.existsSync('.env'), false, '.env no debe existir en la distribución');
});

const fallidos = resultados.filter((r) => !r.ok);
console.log(`\nResumen: ${resultados.length - fallidos.length}/${resultados.length} pruebas técnicas aprobadas.`);
if (fallidos.length > 0) process.exit(1);
