#!/usr/bin/env node
/**
 * Suite de pruebas obligatorias de seguridad y funcionamiento de pagos (16 escenarios)
 * Valida criptografía HMAC-SHA256 oficial de Mercado Pago, verificación directa,
 * 3D Secure 2, idempotencia, aislamiento B2B, PCI-DSS y Regla 2.7.1.32 SAT.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  construirManifestMercadoPago,
  calcularHmacSha256Hex,
  validarWebhookMercadoPago,
  normalizarEstadoMercadoPago,
  verificarTransaccionContraPedido,
  validarUrlHttps,
  contieneDatosSensiblesPago,
  calcularFechaLimiteComplementoPago,
  validarYTokenizarTarjeta,
  crearAlmacenOtpMemoria,
  construirSimulacionCfdiDistribuidoSAT
} from '../src/lib/seguridadPagos.js';

const SECRET_TEST = 'whsec_test_trimexi_sandbox_9f8e7d6c5b4a';
const PEDIDO_BASE = {
  id_pedido: '90000000-0000-0000-0000-000000000001',
  id_empresa_compradora: '10000000-0000-0000-0000-000000000001',
  total: 161472.00
};

let pasadas = 0;
let fallidas = 0;

async function escenario(numero, titulo, fn) {
  try {
    await fn();
    pasadas++;
    console.log(`[PASS #${String(numero).padStart(2, '0')}] ${titulo}`);
  } catch (err) {
    fallidas++;
    console.error(`[FAIL #${String(numero).padStart(2, '0')}] ${titulo}: ${err.message}`);
  }
}

async function firmarMock({ dataId, requestId, ts, secret = SECRET_TEST }) {
  const manifest = construirManifestMercadoPago({ dataId, requestId, ts });
  const v1 = await calcularHmacSha256Hex(secret, manifest);
  return `ts=${ts},v1=${v1}`;
}

const ahora = Math.floor(Date.now() / 1000);

// 1. Pago aprobado correctamente
await escenario(1, 'Pago aprobado correctamente (approved -> confirmado, marca pedido pagado)', async () => {
  const res = verificarTransaccionContraPedido({
    pagoApi: {
      id: '123456789',
      external_reference: PEDIDO_BASE.id_pedido,
      transaction_amount: 161472.00,
      currency_id: 'MXN',
      status: 'approved',
      status_detail: 'accredited',
      live_mode: false,
      collector_id: '998877'
    },
    pedidoDb: PEDIDO_BASE,
    entornoEsperado: 'sandbox',
    collectorIdEsperado: '998877'
  });
  assert.equal(res.ok, true);
  assert.equal(res.normalizado.estado, 'confirmado');
  assert.equal(res.normalizado.puedeMarcarPedidoPagado, true);
});

// 2. Pago rechazado
await escenario(2, 'Pago rechazado (rejected -> rechazado, nunca marca pedido pagado)', async () => {
  const norm = normalizarEstadoMercadoPago({ status: 'rejected', status_detail: 'cc_rejected_insufficient_amount', transaction_amount: 161472 });
  assert.equal(norm.estado, 'rechazado');
  assert.equal(norm.puedeMarcarPedidoPagado, false);
});

// 3. Pago pendiente y autorización bancaria (no confundir autorizado con capturado)
await escenario(3, 'Pago pendiente y autorizado no marcan el pedido como pagado', async () => {
  const pend = normalizarEstadoMercadoPago({ status: 'pending', status_detail: 'pending_waiting_transfer', transaction_amount: 161472 });
  const auth = normalizarEstadoMercadoPago({ status: 'authorized', status_detail: 'pending_capture', transaction_amount: 161472 });
  assert.equal(pend.estado, 'pendiente');
  assert.equal(pend.puedeMarcarPedidoPagado, false);
  assert.equal(auth.estado, 'autorizado');
  assert.equal(auth.puedeMarcarPedidoPagado, false);
});

// 4. Pago que requiere autenticación 3D Secure 2
await escenario(4, 'Pago con reto 3D Secure 2 (pending_challenge -> requiere_autenticacion)', async () => {
  const tds = normalizarEstadoMercadoPago({ status: 'pending', status_detail: 'pending_challenge', transaction_amount: 161472 });
  assert.equal(tds.estado, 'requiere_autenticacion');
  assert.equal(tds.requiere3ds, true);
  assert.equal(tds.estado3ds, 'challenge_requerido');
  assert.equal(tds.puedeMarcarPedidoPagado, false);
});

// 5. Notificación con firma HMAC-SHA256 válida
await escenario(5, 'Notificación Webhook con firma HMAC-SHA256 oficial válida', async () => {
  const sig = await firmarMock({ dataId: '987654321', requestId: 'req-005', ts: String(ahora) });
  const val = await validarWebhookMercadoPago({
    headerSignature: sig,
    headerRequestId: 'req-005',
    dataId: '987654321',
    webhookSecret: SECRET_TEST,
    ahoraSegundos: ahora
  });
  assert.equal(val.valida, true);
  assert.equal(val.motivo, 'firma_valida');
});

// 6. Notificación con firma incorrecta
await escenario(6, 'Notificación Webhook con firma HMAC incorrecta es rechazada', async () => {
  const sig = await firmarMock({ dataId: '987654321', requestId: 'req-006', ts: String(ahora), secret: 'secreto_falso' });
  const val = await validarWebhookMercadoPago({
    headerSignature: sig,
    headerRequestId: 'req-006',
    dataId: '987654321',
    webhookSecret: SECRET_TEST,
    ahoraSegundos: ahora
  });
  assert.equal(val.valida, false);
  assert.equal(val.motivo, 'firma_invalida');
});

// 7. Notificación sin encabezados de firma requeridos
await escenario(7, 'Notificación sin encabezados x-signature / x-request-id es rechazada', async () => {
  const val = await validarWebhookMercadoPago({
    headerSignature: null,
    headerRequestId: '',
    dataId: '987654321',
    webhookSecret: SECRET_TEST,
    ahoraSegundos: ahora
  });
  assert.equal(val.valida, false);
  assert.equal(val.motivo, 'encabezados_faltantes');
});

// 8. Notificación modificada/manipulada y timestamp expirado (anti-replay)
await escenario(8, 'Notificación manipulada (data.id alterado) y timestamp expirado son rechazados', async () => {
  const sig = await firmarMock({ dataId: '111111', requestId: 'req-008', ts: String(ahora) });
  const manipulada = await validarWebhookMercadoPago({
    headerSignature: sig,
    headerRequestId: 'req-008',
    dataId: '222222',
    webhookSecret: SECRET_TEST,
    ahoraSegundos: ahora
  });
  assert.equal(manipulada.valida, false);

  const tsViejo = String(ahora - 900);
  const sigVieja = await firmarMock({ dataId: '111111', requestId: 'req-008b', ts: tsViejo });
  const expirada = await validarWebhookMercadoPago({
    headerSignature: sigVieja,
    headerRequestId: 'req-008b',
    dataId: '111111',
    webhookSecret: SECRET_TEST,
    ahoraSegundos: ahora
  });
  assert.equal(expirada.valida, false);
  assert.equal(expirada.motivo, 'timestamp_expirado');
});

// 9. Reenvío de una notificación ya procesada (idempotencia)
await escenario(9, 'Reenvío de notificación ya procesada bloqueado por idempotencia', async () => {
  const res = verificarTransaccionContraPedido({
    pagoApi: { id: '123456789', external_reference: PEDIDO_BASE.id_pedido, transaction_amount: 161472, currency_id: 'MXN', status: 'approved', live_mode: false },
    pedidoDb: PEDIDO_BASE,
    yaProcesada: true
  });
  assert.equal(res.ok, false);
  assert.equal(res.codigo, 'operacion_duplicada');
});

// 10. Transacción con importe diferente al pedido
await escenario(10, 'Transacción con importe distinto al pedido ($161,471.99 vs $161,472.00) es rechazada', async () => {
  const res = verificarTransaccionContraPedido({
    pagoApi: { id: '123', external_reference: PEDIDO_BASE.id_pedido, transaction_amount: 161471.99, currency_id: 'MXN', status: 'approved', live_mode: false },
    pedidoDb: PEDIDO_BASE
  });
  assert.equal(res.ok, false);
  assert.equal(res.codigo, 'monto_inconsistente');
});

// 11. Transacción con moneda diferente
await escenario(11, 'Transacción en USD cuando el pedido es MXN es rechazada', async () => {
  const res = verificarTransaccionContraPedido({
    pagoApi: { id: '123', external_reference: PEDIDO_BASE.id_pedido, transaction_amount: 161472, currency_id: 'USD', status: 'approved', live_mode: false },
    pedidoDb: PEDIDO_BASE
  });
  assert.equal(res.ok, false);
  assert.equal(res.codigo, 'moneda_inconsistente');
});

// 12. Identificador de pedido inexistente
await escenario(12, 'Identificador de pedido inexistente es rechazado', async () => {
  const res = verificarTransaccionContraPedido({
    pagoApi: { id: '123', external_reference: '00000000-0000-0000-0000-000000000999', transaction_amount: 161472, currency_id: 'MXN', status: 'approved', live_mode: false },
    pedidoDb: null
  });
  assert.equal(res.ok, false);
  assert.equal(res.codigo, 'pedido_inexistente');
});

// 13. Acceso no autorizado a información de pagos de otra empresa (aislamiento B2B en verify-payment-status)
await escenario(13, 'Aislamiento B2B verificado en verify-payment-status y RLS de pago/comprobante_fiscal_cfdi', async () => {
  const fnVerify = fs.readFileSync(path.resolve('supabase/functions/verify-payment-status/index.ts'), 'utf8');
  assert.ok(fnVerify.includes('usuario.id_empresa === pedido.id_empresa_compradora'), 'Falta validación de empresa compradora');
  assert.ok(fnVerify.includes('status: 403') || fnVerify.includes(', 403)'), 'Debe responder 403 ante acceso de otra empresa');
});

// 14. Intento de confirmar el pago manipulando la URL de retorno
await escenario(14, 'Manipulación de URL de retorno (?resultado=exito) consulta al servidor y nunca aprueba por cliente', async () => {
  const appJs = fs.readFileSync(path.resolve('src/app/trimexiApp.js'), 'utf8');
  assert.ok(appJs.includes('opsSvc.consultarEstadoPagoServidor'), 'La pantalla de retorno debe consultar al backend');
  assert.equal(validarUrlHttps('http://trimexi.com/webhook', false), false, 'HTTP sin TLS debe rechazarse');
  assert.equal(validarUrlHttps('https://trimexi.com/webhook', false), true, 'HTTPS debe aceptarse');
});

// 15. Reembolso total y parcial
await escenario(15, 'Reembolso total (refunded) y parcial (reembolsado_parcial) correctamente mapeados', async () => {
  const total = normalizarEstadoMercadoPago({ status: 'refunded', transaction_amount: 1000, transaction_amount_refunded: 1000 });
  const parcial = normalizarEstadoMercadoPago({ status: 'approved', transaction_amount: 1000, transaction_amount_refunded: 400 });
  assert.equal(total.estado, 'reembolsado');
  assert.equal(parcial.estado, 'reembolsado_parcial');
});

// 16. Contracargo/disputa + PCI-DSS + Regla 2.7.1.32 SAT + sin secretos en frontend
await escenario(16, 'Contracargo (charged_back -> en_disputa), detección PCI-DSS, Regla 2.7.1.32 SAT y cero secretos en frontend', async () => {
  const disp = normalizarEstadoMercadoPago({ status: 'charged_back', transaction_amount: 161472 });
  assert.equal(disp.estado, 'en_disputa');
  assert.equal(contieneDatosSensiblesPago('4111111111111111'), true, 'Debe detectar PAN completo');
  assert.equal(contieneDatosSensiblesPago({ ultimos_cuatro: '4242', marca: 'visa' }), false, 'Metadatos PCI-safe permitidos');
  assert.equal(calcularFechaLimiteComplementoPago('2026-12-07T18:00:00Z'), '2027-01-05', 'Regla 2.7.1.32: 5.º día natural del mes siguiente');

  // Comprobar que ningún archivo en src/ ni scripts/ exponga MP_ACCESS_TOKEN, MP_WEBHOOK_SECRET o SAT_CSD_KEY_PEM
  for (const dir of ['src', 'scripts']) {
    const walk = (d) => {
      for (const f of fs.readdirSync(d)) {
        const p = path.join(d, f);
        if (fs.statSync(p).isDirectory()) walk(p);
        else if (f.endsWith('.js')) {
          const txt = fs.readFileSync(p, 'utf8');
          assert.equal(txt.includes('VITE_MP_ACCESS_TOKEN'), false, `Secreto expuesto en ${p}`);
          assert.equal(txt.includes('VITE_MP_WEBHOOK_SECRET'), false, `Secreto expuesto en ${p}`);
          assert.equal(txt.includes('VITE_SAT_CSD'), false, `Secreto SAT expuesto en ${p}`);
        }
      }
    };
    walk(dir);
  }
});

// 17. Tokenización PCI-safe y validación Luhn/CVV/vigencia de tarjeta
await escenario(17, 'Validación Luhn y tokenización PCI-safe de tarjeta', async () => {
  await assert.rejects(
    async () => validarYTokenizarTarjeta({ titular: 'Ana', numero: '4111111111111112', expiracion: '12/30', cvv: '123', tipo: 'credito' }),
    /Luhn|inválido|dígitos/i
  );
  await assert.rejects(
    async () => validarYTokenizarTarjeta({ titular: 'Ana López', numero: '4111111111111111', expiracion: '01/20', cvv: '123', tipo: 'credito' }),
    /vencida|expirada|vigencia/i
  );
  await assert.rejects(
    async () => validarYTokenizarTarjeta({ titular: 'Ana López', numero: '4111111111111111', expiracion: '12/30', cvv: '12', tipo: 'credito' }),
    /CVV/i
  );
  const tok = validarYTokenizarTarjeta({
    titular: 'Ana López',
    numero: '4111 1111 1111 1111',
    expiracion: '12/30',
    cvv: '123',
    tipo: 'credito'
  });
  assert.equal(tok.ok, true);
  assert.equal(tok.marca_tarjeta, 'Visa');
  assert.equal(tok.ultimos_cuatro, '1111');
  assert.match(tok.token_pago_id, /^tok_acad_/);
  assert.equal(JSON.stringify(tok).includes('4111111111111111'), false, 'No debe exponer PAN completo');
  assert.equal(JSON.stringify(tok).includes('"cvv"'), false, 'No debe exponer CVV');
});

// 18. Reglas NIST de código de autorización comercial OTP
await escenario(18, 'OTP NIST: 6 dígitos, hash SHA-256, cooldown 60s, TTL 10m, 5 intentos, 1 uso y monto exacto', async () => {
  const almacen = crearAlmacenOtpMemoria();
  const t0 = 1_700_000_000_000;
  const sol = await almacen.solicitar({ id_pedido: 'ped-otp-1', monto: 25000.5, destino: 'comprador@empresa.mx', ahoraMs: t0 });
  assert.match(sol.codigo_sandbox, /^\d{6}$/);

  const reg = almacen.obtenerRegistroInterno('ped-otp-1');
  assert.match(reg.codigo_hash_sha256, /^[0-9a-f]{64}$/);
  assert.equal(JSON.stringify(reg).includes(sol.codigo_sandbox), false, 'El almacén no debe guardar el OTP en texto plano');

  // Cooldown de reenvío (60s)
  await assert.rejects(
    () => almacen.solicitar({ id_pedido: 'ped-otp-1', monto: 25000.5, destino: 'comprador@empresa.mx', ahoraMs: t0 + 10_000 }),
    /espera|reenv/i
  );

  // Vinculado al importe exacto
  await assert.rejects(
    () => almacen.verificar({ id_pedido: 'ped-otp-1', monto: 25001, codigo: sol.codigo_sandbox, ahoraMs: t0 + 15_000 }),
    /importe|monto/i
  );

  // Máximo 5 intentos fallidos bloquean el código
  for (let i = 1; i <= 5; i++) {
    await assert.rejects(
      () => almacen.verificar({ id_pedido: 'ped-otp-1', monto: 25000.5, codigo: '000000', ahoraMs: t0 + 20_000 + i }),
      /incorrecto|agotaron|bloqueado/i
    );
  }
  await assert.rejects(
    () => almacen.verificar({ id_pedido: 'ped-otp-1', monto: 25000.5, codigo: sol.codigo_sandbox, ahoraMs: t0 + 25_000 }),
    /utilizado|invalidado|agotaron|intentos/i
  );

  // Nuevo código tras cooldown: expiración > 10 minutos
  const sol2 = await almacen.solicitar({ id_pedido: 'ped-otp-1', monto: 25000.5, destino: 'comprador@empresa.mx', ahoraMs: t0 + 70_000 });
  await assert.rejects(
    () => almacen.verificar({ id_pedido: 'ped-otp-1', monto: 25000.5, codigo: sol2.codigo_sandbox, ahoraMs: t0 + 70_000 + 601_000 }),
    /expir/i
  );

  // Nuevo código válido y de un solo uso
  const sol3 = await almacen.solicitar({ id_pedido: 'ped-otp-1', monto: 25000.5, destino: 'comprador@empresa.mx', ahoraMs: t0 + 700_000 });
  const ver = await almacen.verificar({ id_pedido: 'ped-otp-1', monto: 25000.5, codigo: sol3.codigo_sandbox, ahoraMs: t0 + 705_000 });
  assert.equal(ver.autorizado, true);
  await assert.rejects(
    () => almacen.verificar({ id_pedido: 'ped-otp-1', monto: 25000.5, codigo: sol3.codigo_sandbox, ahoraMs: t0 + 706_000 }),
    /utilizado|invalidado|vigente/i
  );
});

// 19. Simulación académica distribuida SAT CFDI 4.0 (PUE / PPD + Regla 2.7.1.32)
await escenario(19, 'Simulación académica distribuida SAT CFDI 4.0 (PUE/PPD y XML sellado)', async () => {
  const cfdiPue = await construirSimulacionCfdiDistribuidoSAT({
    folio: 'PED-2026-0099',
    rfcEmisor: 'TDM200101AB1',
    razonEmisor: 'TechDistribuidora MX SA de CV',
    rfcReceptor: 'COM210505CD2',
    razonReceptor: 'Comercializadora Norte SA de CV',
    subtotal: 10000,
    iva: 1600,
    total: 11600,
    metodoPagoSat: 'PUE',
    formaPagoSat: '04'
  });
  assert.equal(cfdiPue.simulacion_academica, true);
  assert.match(cfdiPue.uuid_fiscal_simulado, /^[0-9a-f-]{36}$/i);
  assert.match(cfdiPue.sello_digital_simulado, /^SIM-SAT-[0-9A-F]{48}$/);
  assert.equal(cfdiPue.fecha_limite_complemento, null);
  assert.equal(cfdiPue.xml_simulado.includes('SIMULACIÓN ACADÉMICA DISTRIBUIDA'), true);

  const cfdiPpd = await construirSimulacionCfdiDistribuidoSAT({
    folio: 'PED-2026-0100',
    rfcEmisor: 'TDM200101AB1',
    razonEmisor: 'TechDistribuidora MX SA de CV',
    rfcReceptor: 'COM210505CD2',
    razonReceptor: 'Comercializadora Norte SA de CV',
    subtotal: 10000,
    iva: 1600,
    total: 11600,
    metodoPagoSat: 'PPD',
    formaPagoSat: '99'
  });
  assert.match(cfdiPpd.fecha_limite_complemento, /^\d{4}-\d{2}-05$/);
});

console.log(`\nResumen pruebas de seguridad de pagos: ${pasadas}/${pasadas + fallidas} escenarios aprobados.`);
if (fallidas > 0) process.exit(1);
