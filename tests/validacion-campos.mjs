#!/usr/bin/env node
/**
 * Suite de pruebas unitarias para validaciones de campos y formularios (Trimexi.com)
 * Verifica:
 *   - Teléfono estricto de 10 dígitos (sin exceder 10 caracteres ni aceptar texto)
 *   - Campos obligatorios NOT NULL (rechaza null, undefined, '' y solo espacios)
 *   - Longitudes máximas/mínimas alineadas con PostgreSQL VARCHAR(N)
 *   - Reglas de negocio (tramos de volumen sin traslapes, promociones, envíos, pagos, RFC, CP)
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  normalizarTelefono10,
  validarTextoObligatorio,
  validarTelefono10,
  validarCorreo,
  validarPassword,
  validarRFCObligatorio,
  validarCodigoPostalObligatorio,
  validarEntero,
  validarDecimal,
  validarFecha,
  validarFechaHora,
  validarUUID,
  validarRegistroEmpresaCampos,
  validarPerfilCuentaCampos,
  validarDatosFiscalesCampos,
  validarTramosVolumen,
  validarProductoCampos,
  validarPromocionCampos,
  validarSolicitudCotizacionCampos,
  validarPropuestaCotizacionCampos,
  validarPagoManualCampos,
  validarEnvioCampos
} from '../src/lib/validacionCampos.js';

let pasadas = 0;
let fallidas = 0;

function probar(nombre, fn) {
  try {
    fn();
    pasadas++;
    console.log(`[PASS] ${nombre}`);
  } catch (err) {
    fallidas++;
    console.error(`[FAIL] ${nombre}: ${err.message}`);
  }
}

probar('Teléfono estricto de 10 dígitos (rechaza >10, <10, letras y vacíos)', () => {
  assert.equal(validarTelefono10('8180001001'), '8180001001');
  assert.equal(validarTelefono10('81-8000-1001'), '8180001001');
  assert.equal(normalizarTelefono10('81800010019999'), '8180001001');
  assert.throws(() => validarTelefono10('81800010012'));
  assert.throws(() => validarTelefono10('818000100'));
  assert.throws(() => validarTelefono10('81800010ab'));
  assert.throws(() => validarTelefono10('   '));
  assert.throws(() => validarTelefono10(null));
});

probar('Campos obligatorios rechazan null, vacío y solo espacios', () => {
  assert.equal(validarTextoObligatorio('  Empresa Norte  ', 'Nombre', { min: 3, max: 160 }), 'Empresa Norte');
  assert.throws(() => validarTextoObligatorio(null, 'Nombre'));
  assert.throws(() => validarTextoObligatorio('', 'Nombre'));
  assert.throws(() => validarTextoObligatorio('    ', 'Nombre'));
  assert.throws(() => validarTextoObligatorio('ab', 'Nombre', { min: 3 }));
  assert.throws(() => validarTextoObligatorio('a'.repeat(11), 'Nombre', { max: 10 }));
});

probar('Correo/usuario (máx 50), contraseña registro (máx 12) y login (máx 72), RFC y CP', () => {
  assert.equal(validarCorreo(' Ventas@Empresa.MX '), 'ventas@empresa.mx');
  assert.throws(() => validarCorreo('sin-arroba'));
  assert.throws(() => validarCorreo(''));
  assert.throws(() => validarCorreo(`${'a'.repeat(45)}@empresa.mx`)); // > 50 caracteres
  assert.throws(() => validarPassword('12345', { min: 6, max: 72 })); // login < 6
  assert.throws(() => validarPassword('1234567')); // registro < 8
  assert.throws(() => validarPassword('Clave12345678')); // registro > 12 caracteres
  assert.equal(validarPassword('TrimexiQA2026!', { min: 6, max: 72 }), 'TrimexiQA2026!'); // 14 chars existentes en BD
  assert.equal(validarPassword('Clave1234567'), 'Clave1234567');
  assert.equal(validarRFCObligatorio(' dcn200101a01 '), 'DCN200101A01');
  assert.throws(() => validarRFCObligatorio(''));
  assert.throws(() => validarRFCObligatorio('RFCINVALIDO'));
  assert.equal(validarCodigoPostalObligatorio('64000'), '64000');
  assert.throws(() => validarCodigoPostalObligatorio('6400'));
  assert.throws(() => validarCodigoPostalObligatorio('640001'));
});

probar('Login HTML permite contraseñas existentes (máx 72) y usuario máx 50', () => {
  const loginHtml = fs.readFileSync(path.resolve('paginas/autenticacion/iniciar-sesion.html'), 'utf8');
  assert.ok(loginHtml.includes('maxlength="50"'), 'login-correo debe tener maxlength="50"');
  assert.ok(loginHtml.includes('maxlength="72"'), 'login-password debe tener maxlength="72"');
  assert.throws(() => validarEntero(2147483648, 'Cantidad', { min: 1 }));
  assert.throws(() => validarDecimal(1000000000000, 'Monto', { min: 0 }));
});

probar('Registro completo de empresa valida todos los campos obligatorios y teléfono 10 dígitos', () => {
  const valido = validarRegistroEmpresaCampos({
    tipo_cuenta: 'ambos',
    nombre: 'Juan Pérez',
    correo: 'juan@empresa.mx',
    password: 'Password123',
    password_confirm: 'Password123',
    razon_social: 'Empresa Norte SA de CV',
    nombre_comercial: 'Norte B2B',
    rfc: 'DCN200101A01',
    telefono: '8180001001',
    direccion: 'Av. Constitución 1450',
    ciudad: 'Monterrey',
    estado: 'Nuevo León'
  });
  assert.equal(valido.telefono, '8180001001');
  assert.equal(valido.rfc, 'DCN200101A01');

  assert.throws(() =>
    validarRegistroEmpresaCampos({
      tipo_cuenta: 'comprador',
      nombre: 'Juan Pérez',
      correo: 'juan@empresa.mx',
      password: 'Password123',
      password_confirm: 'Password123',
      razon_social: 'Empresa Norte SA de CV',
      nombre_comercial: 'Norte B2B',
      rfc: 'DCN200101A01',
      telefono: '818000100199', // > 10 dígitos
      direccion: 'Av. Constitución 1450',
      ciudad: 'Monterrey',
      estado: 'Nuevo León'
    })
  );
});

probar('Perfil cuenta y datos fiscales validan campos NOT NULL', () => {
  const perfil = validarPerfilCuentaCampos(
    { nombre: 'Juan Pérez', telefono: '8180001001', acepta_promociones: true },
    {
      razon_social: 'Distribuidora SA de CV',
      nombre_comercial: 'Distribuidora',
      telefono: '8180001001',
      direccion: 'Av. Constitución 1450',
      ciudad: 'Monterrey',
      estado: 'Nuevo León'
    }
  );
  assert.equal(perfil.empresa.ciudad, 'Monterrey');
  assert.throws(() =>
    validarPerfilCuentaCampos(
      { nombre: 'Juan Pérez', telefono: '8180001001' },
      { razon_social: 'X', nombre_comercial: 'Y', telefono: '8180001001', direccion: 'Dir 123', ciudad: '', estado: 'NL' }
    )
  );

  const fiscal = validarDatosFiscalesCampos({
    rfc: 'DCN200101A01',
    razon_social: 'Distribuidora Norte SA de CV',
    regimen_fiscal: '601 - General de Ley',
    codigo_postal: '64000',
    uso_cfdi: 'G01 - Adquisición de mercancías',
    correo_facturacion: ''
  });
  assert.equal(fiscal.correo_facturacion, null);
});

probar('Tramos de precio por volumen detectan MOQ inválido y traslapes', () => {
  const tramosOk = validarTramosVolumen(
    [
      { cantidad_minima: 10, cantidad_maxima: 49, precio_unitario: 100 },
      { cantidad_minima: 50, cantidad_maxima: null, precio_unitario: 90 }
    ],
    10
  );
  assert.equal(tramosOk.length, 2);

  // Traslape [10-50] y [50-100]
  assert.throws(() =>
    validarTramosVolumen(
      [
        { cantidad_minima: 10, cantidad_maxima: 50, precio_unitario: 100 },
        { cantidad_minima: 50, cantidad_maxima: 100, precio_unitario: 90 }
      ],
      10
    )
  );

  // Menor al MOQ
  assert.throws(() => validarTramosVolumen([{ cantidad_minima: 5, cantidad_maxima: 20, precio_unitario: 100 }], 10));
});

probar('Promociones, cotizaciones, pagos manuales y envíos validan reglas de negocio y PCI-DSS', () => {
  assert.throws(() =>
    validarPromocionCampos({
      nombre: 'Promo inválida',
      tipo_descuento: 'porcentaje',
      valor_descuento: 100, // debe ser < 100
      fecha_inicio: '2026-12-01T10:00',
      fecha_fin: '2026-12-10T10:00'
    })
  );

  assert.throws(() =>
    validarPromocionCampos({
      nombre: 'Promo fechas invertidas',
      tipo_descuento: 'porcentaje',
      valor_descuento: 15,
      fecha_inicio: '2026-12-10T10:00',
      fecha_fin: '2026-12-01T10:00'
    })
  );

  // Pago manual rechaza número de tarjeta (PCI-DSS) o sin archivo
  assert.throws(() =>
    validarPagoManualCampos(
      {
        id_pedido: '90000000-0000-0000-0000-000000000001',
        metodo_pago: 'transferencia',
        monto: 1000,
        referencia: '4111111111111111'
      },
      { name: 'comp.pdf' }
    )
  );
  assert.throws(() =>
    validarPagoManualCampos(
      {
        id_pedido: '90000000-0000-0000-0000-000000000001',
        metodo_pago: 'transferencia',
        monto: 1000,
        referencia: 'SPEI-2026-001'
      },
      null
    )
  );

  // Envío en estado 'enviado' exige transportista (máx 50) y guía (5-30 chars alfanuméricos/guion)
  assert.throws(() =>
    validarEnvioCampos({
      id_pedido: '90000000-0000-0000-0000-000000000002',
      estado: 'enviado',
      transportista: '',
      numero_guia: 'PQX-123',
      costo_envio: 100,
      fecha_estimada: '2026-12-30'
    })
  );
  assert.throws(() =>
    validarEnvioCampos({
      id_pedido: '90000000-0000-0000-0000-000000000002',
      estado: 'enviado',
      transportista: 'A'.repeat(51),
      numero_guia: 'PQX-12345',
      costo_envio: 100,
      fecha_estimada: '2026-12-30'
    })
  );
  assert.throws(() =>
    validarEnvioCampos({
      id_pedido: '90000000-0000-0000-0000-000000000002',
      estado: 'enviado',
      transportista: 'Paquetexpress',
      numero_guia: 'PQX-123456789012345678901234567', // > 30
      costo_envio: 100,
      fecha_estimada: '2026-12-30'
    })
  );
});

probar('Botón de cambio de tema (modo oscuro / claro) presente en index.html y componentes.js', () => {
  const indexHtml = fs.readFileSync(path.resolve('index.html'), 'utf8');
  const componentesJs = fs.readFileSync(path.resolve('scripts/componentes.js'), 'utf8');
  const principalJs = fs.readFileSync(path.resolve('scripts/principal.js'), 'utf8');
  assert.ok(indexHtml.includes('id="boton-tema"'), 'index.html debe incluir el botón #boton-tema');
  assert.ok(componentesJs.includes('id="boton-tema"'), 'componentes.js debe incluir el botón #boton-tema');
  assert.ok(principalJs.includes('alternarTema'), 'principal.js debe exponer alternarTema');
});

console.log(`\nResumen validaciones de campos y tema: ${pasadas}/${pasadas + fallidas} pruebas aprobadas.`);
if (fallidas > 0) process.exit(1);
