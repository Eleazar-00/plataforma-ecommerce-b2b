/**
 * Generador determinista de documentos PDF 1.4 sin dependencias externas
 * (compatible con navegador y Node.js).
 *
 * IMPORTANTE:
 * - Genera bytes exactos (Uint8Array) para cálculo de SHA-256 y firma detached
 *   ECDSA P-256 sobre el documento original inmutable.
 * - La constancia de firma demostrativa se genera SIEMPRE como documento separado,
 *   sin alterar los bytes originales del contrato firmado.
 */

const WINANSI_MAP = new Map([
  ['á', 0xe1], ['é', 0xe9], ['í', 0xed], ['ó', 0xf3], ['ú', 0xfa], ['ü', 0xfc], ['ñ', 0xf1],
  ['Á', 0xc1], ['É', 0xc9], ['Í', 0xcd], ['Ó', 0xd3], ['Ú', 0xda], ['Ü', 0xdc], ['Ñ', 0xd1],
  ['¿', 0xbf], ['¡', 0xa1], ['°', 0xb0], ['·', 0xb7], ['—', 0x97], ['–', 0x96], ['€', 0x80],
  ['•', 0x95], ['“', 0x93], ['”', 0x94], ['‘', 0x91], ['’', 0x92]
]);

function encodePdfLiteral(texto) {
  const s = String(texto ?? '');
  let out = '';
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    const code = s.charCodeAt(i);
    if (ch === '(' || ch === ')' || ch === '\\') {
      out += '\\' + ch;
    } else if (code >= 32 && code <= 126) {
      out += ch;
    } else if (WINANSI_MAP.has(ch)) {
      const byte = WINANSI_MAP.get(ch);
      out += '\\' + byte.toString(8).padStart(3, '0');
    } else if (code >= 160 && code <= 255) {
      out += '\\' + code.toString(8).padStart(3, '0');
    } else {
      out += ' ';
    }
  }
  return out;
}

function envolverLinea(texto, maxChars = 88) {
  const limpio = String(texto ?? '').replace(/\r?\n/g, ' ').trim();
  if (!limpio) return [''];
  const palabras = limpio.split(/\s+/);
  const lineas = [];
  let actual = '';
  for (const pal of palabras) {
    if (!actual) {
      actual = pal.length > maxChars ? pal.slice(0, maxChars) : pal;
    } else if (actual.length + 1 + pal.length <= maxChars) {
      actual += ' ' + pal;
    } else {
      lineas.push(actual);
      actual = pal.length > maxChars ? pal.slice(0, maxChars) : pal;
    }
  }
  if (actual) lineas.push(actual);
  return lineas;
}

/**
 * Construye un archivo PDF 1.4 determinista a partir de bloques estructurados:
 * bloques: [{ tipo: 'banner' | 'h1' | 'h2' | 'p' | 'kv' | 'sep', texto?, clave?, valor? }]
 */
export function construirPdfDesdeBloques(bloques = [], piePagina = 'Trimexi.com') {
  const PAGE_W = 595;
  const PAGE_H = 842;
  const MARGIN_X = 48;
  const TOP_Y = 795;
  const BOTTOM_Y = 58;

  const paginas = [[]];
  let y = TOP_Y;

  const asegurarEspacio = (altura) => {
    if (y - altura < BOTTOM_Y) {
      paginas.push([]);
      y = TOP_Y;
    }
  };

  const pushCmd = (cmd) => {
    paginas[paginas.length - 1].push(cmd);
  };

  for (const b of bloques) {
    if (!b) continue;
    if (b.tipo === 'sep') {
      asegurarEspacio(12);
      pushCmd(`0.82 0.85 0.89 RG 0.7 w ${MARGIN_X} ${y - 4} m ${PAGE_W - MARGIN_X} ${y - 4} l S`);
      y -= 12;
    } else if (b.tipo === 'banner') {
      const lineas = envolverLinea(b.texto, 82);
      const alto = lineas.length * 13 + 12;
      asegurarEspacio(alto + 6);
      pushCmd(`0.98 0.94 0.86 rg ${MARGIN_X} ${y - alto} ${PAGE_W - 2 * MARGIN_X} ${alto} re f`);
      pushCmd(`0.75 0.45 0.12 RG 0.8 w ${MARGIN_X} ${y - alto} ${PAGE_W - 2 * MARGIN_X} ${alto} re S`);
      let ly = y - 14;
      for (const l of lineas) {
        pushCmd(`0.48 0.25 0.05 rg BT /F2 8.5 Tf ${MARGIN_X + 8} ${ly} Td (${encodePdfLiteral(l)}) Tj ET`);
        ly -= 12;
      }
      y -= alto + 10;
    } else if (b.tipo === 'h1') {
      const lineas = envolverLinea(b.texto, 60);
      asegurarEspacio(lineas.length * 18 + 10);
      for (const l of lineas) {
        pushCmd(`0.08 0.12 0.20 rg BT /F2 14 Tf ${MARGIN_X} ${y - 12} Td (${encodePdfLiteral(l)}) Tj ET`);
        y -= 18;
      }
      y -= 4;
    } else if (b.tipo === 'h2') {
      const lineas = envolverLinea(b.texto, 76);
      asegurarEspacio(lineas.length * 14 + 14);
      y -= 4;
      for (const l of lineas) {
        pushCmd(`0.08 0.30 0.58 rg BT /F2 10.5 Tf ${MARGIN_X} ${y - 10} Td (${encodePdfLiteral(l)}) Tj ET`);
        y -= 14;
      }
      pushCmd(`0.85 0.88 0.92 RG 0.5 w ${MARGIN_X} ${y + 2} m ${PAGE_W - MARGIN_X} ${y + 2} l S`);
      y -= 6;
    } else if (b.tipo === 'kv') {
      const txt = `${b.clave}: ${b.valor ?? '[Pendiente de configuración]'}`;
      const lineas = envolverLinea(txt, 88);
      asegurarEspacio(lineas.length * 12 + 4);
      for (let i = 0; i < lineas.length; i++) {
        const font = i === 0 ? '/F2' : '/F1';
        pushCmd(`0.14 0.17 0.22 rg BT ${font} 9 Tf ${MARGIN_X} ${y - 9} Td (${encodePdfLiteral(lineas[i])}) Tj ET`);
        y -= 12;
      }
      y -= 2;
    } else {
      const lineas = envolverLinea(b.texto, 90);
      for (const l of lineas) {
        asegurarEspacio(13);
        pushCmd(`0.15 0.18 0.23 rg BT /F1 9 Tf ${MARGIN_X} ${y - 9} Td (${encodePdfLiteral(l)}) Tj ET`);
        y -= 12.5;
      }
      y -= 3;
    }
  }

  // Construir objetos PDF deterministas
  const objects = [];
  // 1: Catalog, 2: Pages, 3: Font Helvetica, 4: Font Helvetica-Bold
  const pageObjNums = [];
  const totalPags = paginas.length;

  let nextObj = 5;
  for (let pIdx = 0; pIdx < totalPags; pIdx++) {
    const cmds = [...paginas[pIdx]];
    cmds.push(`0.75 0.78 0.82 RG 0.5 w ${MARGIN_X} 42 m ${PAGE_W - MARGIN_X} 42 l S`);
    cmds.push(
      `0.42 0.46 0.52 rg BT /F1 7.5 Tf ${MARGIN_X} 30 Td (${encodePdfLiteral(
        `${piePagina} | Página ${pIdx + 1} de ${totalPags}`
      )}) Tj ET`
    );
    const streamStr = cmds.join('\n');
    const contentObjNum = nextObj++;
    const pageObjNum = nextObj++;
    pageObjNums.push({ pageObjNum, contentObjNum, streamStr });
  }

  objects[1] = '<< /Type /Catalog /Pages 2 0 R >>';
  objects[2] = `<< /Type /Pages /Kids [${pageObjNums.map((p) => `${p.pageObjNum} 0 R`).join(' ')}] /Count ${totalPags} >>`;
  objects[3] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>';
  objects[4] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>';

  for (const p of pageObjNums) {
    objects[p.contentObjNum] = `<< /Length ${p.streamStr.length} >>\nstream\n${p.streamStr}\nendstream`;
    objects[p.pageObjNum] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${p.contentObjNum} 0 R >>`;
  }

  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  for (let i = 1; i < objects.length; i++) {
    offsets[i] = pdf.length;
    pdf += `${i} 0 obj\n${objects[i]}\nendobj\n`;
  }
  const xrefPos = pdf.length;
  pdf += `xref\n0 ${objects.length}\n0000000000 65535 f \n`;
  for (let i = 1; i < objects.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`;

  const bytes = new Uint8Array(pdf.length);
  for (let i = 0; i < pdf.length; i++) {
    bytes[i] = pdf.charCodeAt(i) & 0xff;
  }
  return bytes;
}

export function bytesToBase64(bytes) {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

export function base64ToBytes(b64) {
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(b64, 'base64'));
  }
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

const fmtMxn = (n) =>
  `$${Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const datoO = (v) => (v && String(v).trim() ? String(v).trim() : '[Pendiente de configuración]');

/**
 * Genera el PDF determinista del Contrato Digital de Compraventa B2B a partir de un snapshot congelado.
 */
export function generarPdfContratoCompraventaBytes(snapshot) {
  const s = snapshot || {};
  const comp = s.comprador || {};
  const vend = s.vendedor || {};
  const cond = s.condiciones_comerciales || {};
  const cont = s.datos_contractuales || {};
  const productos = Array.isArray(s.productos) ? s.productos : [];

  const bloques = [
    {
      tipo: 'banner',
      texto: 'SIMULACIÓN ACADÉMICA DE FIRMA ELECTRÓNICA — NO CONECTADA AL SAT. DOCUMENTO CONGELADO PARA VERIFICACIÓN CRIPTOGRÁFICA DETACHED.'
    },
    { tipo: 'h1', texto: 'CONTRATO DE COMPRAVENTA MERCANTIL B2B AL MAYOREO' },
    { tipo: 'kv', clave: 'Folio único del contrato', valor: datoO(s.folio_contrato) },
    { tipo: 'kv', clave: 'Número de pedido', valor: datoO(s.numero_pedido) },
    { tipo: 'kv', clave: 'Versión del documento', valor: `v${s.version || 1}` },
    { tipo: 'kv', clave: 'Fecha de generación', valor: datoO(cont.fecha_generacion) },

    { tipo: 'h2', texto: '1. IDENTIFICACIÓN DE LAS PARTES' },
    { tipo: 'kv', clave: 'Razón social del comprador', valor: datoO(comp.razon_social) },
    { tipo: 'kv', clave: 'RFC del comprador', valor: datoO(comp.rfc) },
    { tipo: 'kv', clave: 'Representante comprador', valor: datoO(comp.representante) },
    { tipo: 'kv', clave: 'Domicilio comercial del comprador', valor: datoO(comp.domicilio) },
    { tipo: 'sep' },
    { tipo: 'kv', clave: 'Razón social del vendedor', valor: datoO(vend.razon_social) },
    { tipo: 'kv', clave: 'RFC del vendedor', valor: datoO(vend.rfc) },
    { tipo: 'kv', clave: 'Representante vendedor', valor: datoO(vend.representante) },
    { tipo: 'kv', clave: 'Domicilio comercial del vendedor', valor: datoO(vend.domicilio) },

    { tipo: 'h2', texto: '2. INFORMACIÓN DE LOS PRODUCTOS Y MONTOS' }
  ];

  if (!productos.length) {
    bloques.push({ tipo: 'p', texto: '[Pendiente de configuración de líneas de producto]' });
  } else {
    productos.forEach((p, idx) => {
      bloques.push({
        tipo: 'kv',
        clave: `Producto ${idx + 1}`,
        valor: `${datoO(p.nombre)}${p.variante ? ` (${p.variante})` : ''} | Cant: ${p.cantidad} ${datoO(p.unidad_medida)} | P.U.: ${fmtMxn(p.precio_unitario)} | Subtotal: ${fmtMxn(p.subtotal)}`
      });
      bloques.push({
        tipo: 'p',
        texto: `Descripción: ${datoO(p.descripcion)}`
      });
    });
  }

  bloques.push({ tipo: 'sep' });
  bloques.push({ tipo: 'kv', clave: 'Subtotal', valor: `${fmtMxn(s.subtotal)} ${datoO(s.moneda || 'MXN')}` });
  bloques.push({ tipo: 'kv', clave: 'Descuentos aplicados', valor: `-${fmtMxn(s.descuento)} ${datoO(s.moneda || 'MXN')}` });
  bloques.push({ tipo: 'kv', clave: 'Costo de envío', valor: `${fmtMxn(s.envio)} ${datoO(s.moneda || 'MXN')}` });
  bloques.push({ tipo: 'kv', clave: 'Impuestos trasladados (IVA 16%)', valor: `${fmtMxn(s.iva)} ${datoO(s.moneda || 'MXN')}` });
  bloques.push({ tipo: 'kv', clave: 'TOTAL DE LA OPERACIÓN', valor: `${fmtMxn(s.total)} ${datoO(s.moneda || 'MXN')}` });

  bloques.push(
    { tipo: 'h2', texto: '3. CONDICIONES COMERCIALES' },
    { tipo: 'kv', clave: 'Forma de pago', valor: datoO(cond.forma_pago) },
    { tipo: 'kv', clave: 'Condiciones y plazos de pago', valor: datoO(cond.condiciones_pago) },
    { tipo: 'kv', clave: 'Condiciones de entrega', valor: datoO(cond.condiciones_entrega) },
    { tipo: 'kv', clave: 'Dirección de entrega', valor: datoO(cond.direccion_entrega) },
    { tipo: 'kv', clave: 'Plazo estimado de entrega', valor: datoO(cond.plazo_estimado_entrega) },
    { tipo: 'kv', clave: 'Condiciones de cancelación', valor: datoO(cond.condiciones_cancelacion) },
    { tipo: 'kv', clave: 'Condiciones de devolución', valor: datoO(cond.condiciones_devolucion) },
    { tipo: 'kv', clave: 'Garantías aplicables', valor: datoO(cond.garantias) },
    { tipo: 'kv', clave: 'Responsabilidades del comprador', valor: datoO(cond.responsabilidades_comprador) },
    { tipo: 'kv', clave: 'Responsabilidades del vendedor', valor: datoO(cond.responsabilidades_vendedor) },

    { tipo: 'h2', texto: '4. DATOS CONTRACTUALES Y FIRMAS DEMOSTRATIVAS' },
    { tipo: 'kv', clave: 'Vigencia del contrato', valor: datoO(cont.vigencia) },
    { tipo: 'kv', clave: 'Obligaciones de ambas partes', valor: datoO(cont.obligaciones) },
    { tipo: 'kv', clave: 'Procedimiento ante incumplimientos', valor: datoO(cont.incumplimientos) },
    { tipo: 'kv', clave: 'Modificaciones al contrato', valor: datoO(cont.modificaciones) },
    { tipo: 'kv', clave: 'Jurisdicción y controversias', valor: datoO(cont.jurisdiccion) },
    { tipo: 'sep' },
    {
      tipo: 'p',
      texto: `Espacio para firmante Comprador: ${datoO(comp.razon_social)} (${datoO(comp.representante)}) — Evidencia criptográfica registrada en firma detached separada.`
    },
    {
      tipo: 'p',
      texto: `Espacio para firmante Vendedor: ${datoO(vend.razon_social)} (${datoO(vend.representante)}) — Evidencia criptográfica registrada en firma detached separada.`
    }
  );

  return construirPdfDesdeBloques(
    bloques,
    `SIMULACIÓN ACADÉMICA · Contrato ${datoO(s.folio_contrato)} · v${s.version || 1}`
  );
}

/**
 * Genera el PDF separado de Constancia de Firma Demostrativa (sin alterar los bytes del contrato).
 */
export function generarPdfConstanciaFirmaBytes(constancia) {
  const c = constancia || {};
  const firmas = Array.isArray(c.firmas) ? c.firmas : [];
  const bloques = [
    {
      tipo: 'banner',
      texto: 'DOCUMENTO DE DEMOSTRACIÓN ACADÉMICA. LAS FIRMAS CRIPTOGRÁFICAS GENERADAS NO CORRESPONDEN A UNA e.firma DEL SAT NI HAN SIDO VALIDADAS POR AUTORIDAD CERTIFICADORA.'
    },
    { tipo: 'h1', texto: 'CONSTANCIA DE FIRMA DEMOSTRATIVA (DETACHED SIGNATURE)' },
    { tipo: 'kv', clave: 'Folio contractual', valor: datoO(c.folio_contrato) },
    { tipo: 'kv', clave: 'Número de pedido', valor: datoO(c.numero_pedido) },
    { tipo: 'kv', clave: 'Versión del contrato', valor: `v${c.version || 1}` },
    { tipo: 'kv', clave: 'Estado final del contrato', valor: datoO(c.estado_final) },
    { tipo: 'kv', clave: 'Huella digital SHA-256 del PDF original', valor: datoO(c.hash_documento) },
    { tipo: 'kv', clave: 'Algoritmo criptográfico utilizado', valor: datoO(c.algoritmo || 'ECDSA-P256-SHA256-DEMO') },
    { tipo: 'kv', clave: 'Empresa compradora', valor: datoO(c.empresa_compradora) },
    { tipo: 'kv', clave: 'Empresa vendedora', valor: datoO(c.empresa_vendedora) },
    { tipo: 'h2', texto: 'EVIDENCIA DE FIRMAS CRIPTOGRÁFICAS VERIFICADAS' }
  ];

  if (!firmas.length) {
    bloques.push({ tipo: 'p', texto: 'Aún no se han registrado firmas sobre este contrato.' });
  } else {
    firmas.forEach((f, idx) => {
      bloques.push(
        { tipo: 'kv', clave: `Firma #${idx + 1} (${f.tipo_firmante})`, valor: `${datoO(f.nombre_firmante)} | RFC: ${datoO(f.rfc_firmante)}` },
        { tipo: 'kv', clave: 'Identificador de firma / evento', valor: `${datoO(f.id_firma)} (${datoO(f.evento_id)})` },
        { tipo: 'kv', clave: 'Certificado demo', valor: datoO(f.certificado_demo_id) },
        { tipo: 'kv', clave: 'Fecha de firma (registro servidor/sistema)', valor: datoO(f.fecha_firma) },
        { tipo: 'kv', clave: 'Resultado de verificación Web Crypto', valor: f.resultado_verificacion ? 'VALIDADA EN MODO DEMOSTRATIVO' : 'NO VÁLIDA' },
        { tipo: 'kv', clave: 'Firma digital (extracto Base64)', valor: String(f.firma_digital || '').slice(0, 72) + '...' },
        { tipo: 'sep' }
      );
    });
  }

  bloques.push({
    tipo: 'banner',
    texto: 'AVISO: Esta constancia es un comprobante visual separado del contrato PDF original para mantener intactos los bytes firmados. No constituye documento PAdES ni sello de tiempo certificado por PSC/SAT.'
  });

  return construirPdfDesdeBloques(bloques, `CONSTANCIA ACADÉMICA · ${datoO(c.folio_contrato)}`);
}

/**
 * Genera PDF descargable de una versión de Términos y Condiciones o Condiciones Comerciales.
 */
export function generarPdfTerminosBytes(termino) {
  const t = termino || {};
  const parrafos = String(t.contenido || '')
    .split(/\n+/)
    .map((p) => p.trim())
    .filter(Boolean);

  const bloques = [
    { tipo: 'h1', texto: datoO(t.titulo || 'Términos y Condiciones — Trimexi.com') },
    { tipo: 'kv', clave: 'Tipo de documento', valor: datoO(t.tipo_documento) },
    { tipo: 'kv', clave: 'Versión', valor: datoO(t.version) },
    { tipo: 'kv', clave: 'Estado', valor: datoO(t.estado) },
    { tipo: 'kv', clave: 'Fecha de publicación', valor: datoO(t.fecha_publicacion) },
    { tipo: 'kv', clave: 'Fecha de entrada en vigor', valor: datoO(t.fecha_vigencia) },
    { tipo: 'kv', clave: 'Huella digital SHA-256', valor: datoO(t.hash_documento) },
    { tipo: 'kv', clave: 'Descripción de cambios', valor: datoO(t.descripcion_cambios) },
    { tipo: 'h2', texto: 'CONTENIDO ÍNTEGRO DEL DOCUMENTO' }
  ];
  for (const p of parrafos) {
    bloques.push({ tipo: 'p', texto: p });
  }
  return construirPdfDesdeBloques(bloques, `Trimexi.com · ${datoO(t.version)}`);
}
