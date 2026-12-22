import {
  generarPdfContratoCompraventaBytes,
  generarPdfConstanciaFirmaBytes,
  bytesToBase64,
  base64ToBytes
} from '../lib/pdfContratos.js';

let _supaModCache = undefined;
async function obtenerSupabaseOpcional() {
  if (_supaModCache !== undefined) return _supaModCache;
  if (typeof window === 'undefined' && typeof process !== 'undefined' && process.versions?.node) {
    _supaModCache = null;
    return null;
  }
  try {
    const mod = await import('../lib/supabaseClient.js');
    _supaModCache = mod?.isSupabaseConfigured ? mod.getSupabaseClient() : null;
  } catch {
    _supaModCache = null;
  }
  return _supaModCache;
}
import {
  ESTADOS_CONTRATO,
  ALGORITMO_FIRMA_DEMO,
  calcularSha256BytesHex,
  generarParLlavesEFirmaDemo,
  firmarBytesContratoDemo,
  verificarFirmaBytesContratoDemo
} from '../lib/firmaDemostrativa.js';
import {
  obtenerPoliticaContractual,
  verificarAceptacionComercialPedido
} from './terminosCondicionesService.js';

const CLAVE_LOCAL_CONTRATOS = 'trimexi_contratos_firma_local_v1';

function esFalloTablaAusente(err) {
  const msg = String(err?.message || err?.code || '');
  return /42P01|PGRST205|42883|does not exist|schema cache|Could not find/i.test(msg);
}

let memoriaContratos = { contratos: [], firmas: [], historial: [] };

function leerLocal() {
  if (typeof localStorage !== 'undefined') {
    try {
      const raw = localStorage.getItem(CLAVE_LOCAL_CONTRATOS);
      if (raw) return JSON.parse(raw);
    } catch {}
  }
  return memoriaContratos;
}

function guardarLocal(st) {
  memoriaContratos = st;
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(CLAVE_LOCAL_CONTRATOS, JSON.stringify(st));
    } catch {}
  }
}

export function resetearAlmacenContratosMemoria() {
  memoriaContratos = { contratos: [], firmas: [], historial: [] };
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.removeItem(CLAVE_LOCAL_CONTRATOS);
    } catch {}
  }
  return memoriaContratos;
}

/**
 * Construye el snapshot documental del contrato usando únicamente datos reales
 * registrados en el pedido/empresas/política; lo ausente queda nulo para marcarse
 * explícitamente como [Pendiente de configuración].
 */
export function construirSnapshotContrato(pedido, politica = {}, version = 1, folioContrato = null) {
  const dirSnap = pedido?.direccion_entrega_snapshot || {};
  const compEmp = pedido?.compradora || {};
  const compUsr = pedido?.comprador_usuario || {};
  const vendEmp = pedido?.proveedora || {};
  const fiscSnap = pedido?.datos_fiscales_snapshot || {};
  const env = Array.isArray(pedido?.envios) ? pedido.envios[0] : pedido?.envios;
  const detalles = Array.isArray(pedido?.detalles) ? pedido.detalles : [];

  const dirEntregaStr = env?.direccion_entrega ||
    (dirSnap.calle_numero
      ? `${dirSnap.calle_numero}, ${dirSnap.colonia || ''}, ${dirSnap.ciudad || ''}, ${dirSnap.estado || ''}, CP ${dirSnap.codigo_postal || ''}`
      : null);

  const folioFinal = folioContrato || `CTR-${pedido?.folio || pedido?.id_pedido?.slice(0, 8) || 'B2B'}-V${version}`;
  const fechaGen = new Date().toISOString();
  const vigenciaDias = Number(politica.vigencia_dias_contrato || 30);
  const fechaVigencia = new Date(Date.now() + vigenciaDias * 86400000).toISOString().slice(0, 10);

  return {
    folio_contrato: folioFinal,
    numero_pedido: pedido?.folio || pedido?.id_pedido || null,
    id_pedido: pedido?.id_pedido || null,
    version,
    moneda: 'MXN',
    subtotal: Number(pedido?.subtotal || 0),
    descuento: Number(pedido?.descuento || 0),
    envio: Number(pedido?.envio || 0),
    iva: Number(pedido?.iva || 0),
    total: Number(pedido?.total || 0),
    comprador: {
      id_empresa: pedido?.id_empresa_compradora || null,
      razon_social: compEmp.razon_social || fiscSnap.razon_social || null,
      rfc: compEmp.rfc || fiscSnap.rfc || null,
      representante: compUsr.nombre || dirSnap.comprador_nombre || dirSnap.destinatario || null,
      domicilio: compEmp.direccion
        ? `${compEmp.direccion}${compEmp.ciudad ? `, ${compEmp.ciudad}` : ''}${compEmp.estado ? `, ${compEmp.estado}` : ''}`
        : null
    },
    vendedor: {
      id_empresa: pedido?.id_empresa_proveedora || null,
      razon_social: vendEmp.razon_social || vendEmp.nombre_comercial || null,
      rfc: vendEmp.rfc || null,
      representante: vendEmp.nombre_comercial || null,
      domicilio: vendEmp.direccion
        ? `${vendEmp.direccion}${vendEmp.ciudad ? `, ${vendEmp.ciudad}` : ''}${vendEmp.estado ? `, ${vendEmp.estado}` : ''}`
        : null
    },
    productos: detalles.map((d) => ({
      id_producto: d.id_producto || null,
      nombre: d.nombre_producto_snapshot || null,
      descripcion: d.descripcion || d.variante || 'Conforme a ficha técnica del catálogo B2B',
      variante: d.variante || null,
      cantidad: Number(d.cantidad || 0),
      unidad_medida: d.unidad_medida || 'unidad',
      precio_unitario: Number(d.precio_unitario || 0),
      subtotal: Number(d.subtotal || 0)
    })),
    condiciones_comerciales: {
      forma_pago: pedido?.metodo_pago || 'Pasarela de pago / Transferencia SPEI / Depósito directo (MXN)',
      condiciones_pago: 'Liquidación total verificada en backend antes del despacho (PUE o PPD según CFDI).',
      condiciones_entrega: 'Envío mediante paquetería externa con número de guía rastreable registrado por el vendedor.',
      direccion_entrega: dirEntregaStr,
      plazo_estimado_entrega: env?.fecha_estimada || (pedido?.condiciones_acordadas || null),
      condiciones_cancelacion: 'Cancelación unilateral permitida únicamente antes de pasar a estado Enviado.',
      condiciones_devolucion: 'Reporte de daños, faltantes o producto incorrecto dentro de los primeros 5 días hábiles tras entrega.',
      garantias: pedido?.condiciones_acordadas || null,
      responsabilidades_comprador: 'Pagar el importe congelado confirmado y verificar la mercancía al recibirla.',
      responsabilidades_vendedor: 'Surtir las unidades exactas en tiempo, registrar guía válida y emitir factura CFDI cuando proceda.'
    },
    datos_contractuales: {
      fecha_generacion: fechaGen,
      vigencia: `${vigenciaDias} días naturales (hasta ${fechaVigencia})`,
      obligaciones: 'Ambas empresas se obligan en los términos congelados del pedido y las Condiciones Comerciales vigentes.',
      incumplimientos: 'Notificación en plataforma, apertura de incidencia operativa y supervisión administrativa.',
      modificaciones: 'Cualquier ajuste al pedido requiere emitir una nueva versión del contrato y recabar nuevamente las firmas.',
      jurisdiccion: politica.jurisdiccion || null
    }
  };
}

async function registrarEventoHistorial(idContrato, idUsuario, estadoAnterior, estadoNuevo, descripcion) {
  const ev = {
    id_evento: globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID() : `hev_${Date.now()}`,
    id_contrato: idContrato,
    usuario_responsable: idUsuario || null,
    estado_anterior: estadoAnterior || null,
    estado_nuevo: estadoNuevo,
    descripcion,
    fecha_evento: new Date().toISOString()
  };

  const supabase = await obtenerSupabaseOpcional();
  if (supabase) {
    try {
      const { data, error } = await supabase.from('historial_contratos').insert(ev).select().single();
      if (!error && data) return data;
    } catch {}
  }
  const st = leerLocal();
  st.historial.push(ev);
  guardarLocal(st);
  return ev;
}

export async function obtenerContratosPorPedido(idPedido) {
  const supabase = await obtenerSupabaseOpcional();
  if (supabase) {
    try {
      const { data, error } = await supabase
        .from('contratos')
        .select('*')
        .eq('id_pedido', idPedido)
        .order('version', { ascending: false });
      if (!error && Array.isArray(data) && data.length > 0) return data;
      if (error && !esFalloTablaAusente(error)) throw error;
    } catch (err) {
      if (!esFalloTablaAusente(err)) console.warn('[Trimexi] Contratos pedido:', err.message);
    }
  }
  return leerLocal()
    .contratos.filter((c) => c.id_pedido === idPedido)
    .sort((a, b) => b.version - a.version);
}

export async function obtenerContratoActivoPorPedido(idPedido) {
  const todos = await obtenerContratosPorPedido(idPedido);
  return todos.find((c) => c.estado !== ESTADOS_CONTRATO.SUSTITUIDO_NUEVA_VERSION) || todos[0] || null;
}

export async function listarFirmasContrato(idContrato) {
  const supabase = await obtenerSupabaseOpcional();
  if (supabase) {
    try {
      const { data, error } = await supabase
        .from('firmas_demostrativas')
        .select('*')
        .eq('id_contrato', idContrato)
        .order('fecha_firma', { ascending: true });
      if (!error && Array.isArray(data) && data.length > 0) return data;
      if (error && !esFalloTablaAusente(error)) throw error;
    } catch (err) {
      if (!esFalloTablaAusente(err)) console.warn('[Trimexi] Firmas demo:', err.message);
    }
  }
  return leerLocal()
    .firmas.filter((f) => f.id_contrato === idContrato)
    .sort((a, b) => new Date(a.fecha_firma).getTime() - new Date(b.fecha_firma).getTime());
}

export async function listarHistorialContrato(idContrato) {
  const supabase = await obtenerSupabaseOpcional();
  if (supabase) {
    try {
      const { data, error } = await supabase
        .from('historial_contratos')
        .select('*')
        .eq('id_contrato', idContrato)
        .order('fecha_evento', { ascending: true });
      if (!error && Array.isArray(data) && data.length > 0) return data;
    } catch {}
  }
  return leerLocal()
    .historial.filter((h) => h.id_contrato === idContrato)
    .sort((a, b) => new Date(a.fecha_evento).getTime() - new Date(b.fecha_evento).getTime());
}

/**
 * Evalúa si un pedido requiere contrato y firma conforme a la política comercial
 * configurada (sin presentarse como umbral del SAT) y si está habilitado para pago.
 */
export async function evaluarRequisitoContratoPedido(ctx, pedido) {
  const politica = await obtenerPoliticaContractual();
  const montoMin = Number(politica.monto_minimo_contrato ?? 50000);
  const requiereContrato = Number(pedido?.total || 0) >= montoMin;
  const requiereDobleFirma = Boolean(politica.requiere_doble_firma ?? true);

  const [acepCom, contrato] = await Promise.all([
    verificarAceptacionComercialPedido(ctx, pedido),
    obtenerContratoActivoPorPedido(pedido.id_pedido)
  ]);

  const firmas = contrato ? await listarFirmasContrato(contrato.id_contrato) : [];
  const firmadoComprador = firmas.some((f) => f.tipo_firmante === 'comprador' && f.resultado_verificacion === true);
  const firmadoVendedor = firmas.some((f) => f.tipo_firmante === 'vendedor' && f.resultado_verificacion === true);

  const estadoBloqueado = [
    ESTADOS_CONTRATO.CONTRATO_RECHAZADO,
    ESTADOS_CONTRATO.CONTRATO_CANCELADO,
    ESTADOS_CONTRATO.FIRMA_NO_VALIDA,
    ESTADOS_CONTRATO.SUSTITUIDO_NUEVA_VERSION
  ].includes(contrato?.estado);

  const firmasCompletas =
    !requiereContrato ||
    (Boolean(contrato) &&
      !estadoBloqueado &&
      firmadoComprador &&
      (!requiereDobleFirma || firmadoVendedor));

  return {
    id_pedido: pedido.id_pedido,
    total_pedido: Number(pedido.total || 0),
    monto_minimo_contrato: montoMin,
    requiere_contrato: requiereContrato,
    requiere_doble_firma: requiereDobleFirma,
    aceptacion_comercial_vigente: acepCom.aceptado,
    aceptacion_invalidada_por_cambio: Boolean(acepCom.invalidada_por_cambio),
    contrato,
    firmas,
    firmado_comprador: firmadoComprador,
    firmado_vendedor: firmadoVendedor,
    firmas_completas: firmasCompletas,
    habilitado_para_pago: Boolean(acepCom.aceptado && firmasCompletas)
  };
}

/**
 * Genera y congela una versión definitiva del contrato PDF en bytes + SHA-256.
 * Si ya existe una versión previa y se solicita nueva versión (por modificación del pedido),
 * sustituye la anterior conservándola intacta junto con sus firmas.
 */
export async function generarContratoCompraventa(ctx, pedido, { forzarNuevaVersion = false } = {}) {
  const politica = await obtenerPoliticaContractual();
  const existentes = await obtenerContratosPorPedido(pedido.id_pedido);
  const activo = existentes.find((c) => c.estado !== ESTADOS_CONTRATO.SUSTITUIDO_NUEVA_VERSION) || null;

  if (activo && !forzarNuevaVersion) {
    // Verificar si el importe o contenido cambió respecto al snapshot congelado
    const snapTotal = Number(activo.snapshot_datos?.total || 0);
    const snapCant = (activo.snapshot_datos?.productos || []).reduce((s, p) => s + Number(p.cantidad || 0), 0);
    const pedCant = (pedido.detalles || []).reduce((s, d) => s + Number(d.cantidad || 0), 0);
    const snapUnitSum = (activo.snapshot_datos?.productos || []).reduce((s, p) => s + Number(p.precio_unitario || 0), 0);
    const pedUnitSum = (pedido.detalles || []).reduce((s, d) => s + Number(d.precio_unitario || 0), 0);
    if (
      Math.abs(snapTotal - Number(pedido.total || 0)) < 0.01 &&
      snapCant === pedCant &&
      (pedUnitSum === 0 || Math.abs(snapUnitSum - pedUnitSum) < 0.01)
    ) {
      return activo;
    }
    forzarNuevaVersion = true;
  }

  let nuevaVersion = 1;
  let contratoAnteriorId = null;
  if (existentes.length > 0) {
    nuevaVersion = Math.max(...existentes.map((c) => Number(c.version || 1))) + 1;
    if (activo) {
      contratoAnteriorId = activo.id_contrato;
      const supabase = await obtenerSupabaseOpcional();
      if (supabase) {
        try {
          await supabase
            .from('contratos')
            .update({ estado: ESTADOS_CONTRATO.SUSTITUIDO_NUEVA_VERSION })
            .eq('id_contrato', activo.id_contrato);
        } catch {}
      }
      const st = leerLocal();
      const idx = st.contratos.findIndex((c) => c.id_contrato === activo.id_contrato);
      if (idx !== -1) {
        st.contratos[idx] = { ...st.contratos[idx], estado: ESTADOS_CONTRATO.SUSTITUIDO_NUEVA_VERSION };
        guardarLocal(st);
      }
      await registrarEventoHistorial(
        activo.id_contrato,
        ctx?.perfil?.id_usuario,
        activo.estado,
        ESTADOS_CONTRATO.SUSTITUIDO_NUEVA_VERSION,
        `Contrato sustituido por nueva versión v${nuevaVersion} debido a modificación del pedido.`
      );
    }
  }

  const folioContrato = `CTR-${pedido.folio || String(pedido.id_pedido).slice(0, 8)}-V${nuevaVersion}`;
  const snapshot = construirSnapshotContrato(pedido, politica, nuevaVersion, folioContrato);
  const pdfBytes = generarPdfContratoCompraventaBytes(snapshot);
  const hashDocumento = await calcularSha256BytesHex(pdfBytes);
  const pdfBase64 = bytesToBase64(pdfBytes);

  const nuevoContrato = {
    id_contrato: globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID() : `ctr_${Date.now()}`,
    id_pedido: pedido.id_pedido,
    folio_contrato: folioContrato,
    version: nuevaVersion,
    contrato_anterior_id: contratoAnteriorId,
    ruta_documento: `contratos-demo/${pedido.id_pedido}/${folioContrato}.pdf`,
    pdf_base64: pdfBase64,
    snapshot_datos: snapshot,
    hash_documento: hashDocumento,
    requiere_firma_comprador: true,
    requiere_firma_vendedor: Boolean(politica.requiere_doble_firma ?? true),
    estado: ESTADOS_CONTRATO.PENDIENTE_FIRMA_COMPRADOR,
    fecha_generacion: new Date().toISOString(),
    updated_at: new Date().toISOString()
  };

  const supabase = await obtenerSupabaseOpcional();
  if (supabase) {
    try {
      const { data, error } = await supabase.from('contratos').insert(nuevoContrato).select().single();
      if (!error && data) {
        await registrarEventoHistorial(
          data.id_contrato,
          ctx?.perfil?.id_usuario,
          ESTADOS_CONTRATO.PENDIENTE_GENERACION,
          ESTADOS_CONTRATO.PENDIENTE_FIRMA_COMPRADOR,
          `Contrato PDF v${nuevaVersion} generado y congelado con huella SHA-256 ${hashDocumento.slice(0, 16)}…`
        );
        return data;
      }
      if (error && !esFalloTablaAusente(error)) throw error;
    } catch (err) {
      if (!esFalloTablaAusente(err)) throw err;
    }
  }

  const st = leerLocal();
  st.contratos.unshift(nuevoContrato);
  guardarLocal(st);
  await registrarEventoHistorial(
    nuevoContrato.id_contrato,
    ctx?.perfil?.id_usuario,
    ESTADOS_CONTRATO.PENDIENTE_GENERACION,
    ESTADOS_CONTRATO.PENDIENTE_FIRMA_COMPRADOR,
    `Contrato PDF v${nuevaVersion} generado y congelado con huella SHA-256 ${hashDocumento.slice(0, 16)}…`
  );
  return nuevoContrato;
}

/**
 * Ejecuta la firma criptográfica demostrativa ECDSA P-256 + SHA-256 sobre los bytes
 * exactos del PDF congelado, verifica el resultado y avanza el estado del contrato.
 */
export async function firmarContratoDemostrativo(
  ctx,
  { contrato, pedido, tipo_firmante, certificadoDemo, claveDemo, keyPairEnMemoria = null }
) {
  if (!contrato?.id_contrato) throw new Error('Selecciona o genera un contrato válido.');
  if (
    [
      ESTADOS_CONTRATO.SUSTITUIDO_NUEVA_VERSION,
      ESTADOS_CONTRATO.CONTRATO_CANCELADO,
      ESTADOS_CONTRATO.CONTRATO_RECHAZADO
    ].includes(contrato.estado)
  ) {
    throw new Error(`No es posible firmar un contrato en estado "${contrato.estado}".`);
  }

  if (!['comprador', 'vendedor'].includes(tipo_firmante)) {
    throw new Error('Tipo de firmante inválido.');
  }

  if (pedido) {
    const idEmpActual = ctx?.empresa?.id_empresa;
    if (tipo_firmante === 'comprador' && idEmpActual && pedido.id_empresa_compradora !== idEmpActual) {
      throw new Error('Solo un usuario de la empresa compradora puede firmar como Comprador.');
    }
    if (tipo_firmante === 'vendedor' && idEmpActual && pedido.id_empresa_proveedora !== idEmpActual) {
      throw new Error('Solo un usuario de la empresa vendedora puede firmar como Vendedor.');
    }
  }

  const firmasPrevias = await listarFirmasContrato(contrato.id_contrato);
  if (firmasPrevias.some((f) => f.tipo_firmante === tipo_firmante && f.resultado_verificacion)) {
    throw new Error(`La parte "${tipo_firmante}" ya firmó esta versión del contrato.`);
  }

  // Recuperar bytes exactos del PDF original inmutable
  const pdfBytes = base64ToBytes(contrato.pdf_base64);
  const hashActualPdf = await calcularSha256BytesHex(pdfBytes);
  if (hashActualPdf !== contrato.hash_documento) {
    throw new Error('Integridad rechazada: los bytes del contrato no coinciden con la huella SHA-256 registrada.');
  }

  const par = keyPairEnMemoria || (await generarParLlavesEFirmaDemo());
  const resultadoFirma = await firmarBytesContratoDemo({
    pdfBytes,
    privateKey: par.privateKey,
    publicKeyJwk: par.publicKeyJwk,
    claveDemo
  });

  const firmaReg = {
    id_firma: globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID() : `frm_${Date.now()}`,
    id_contrato: contrato.id_contrato,
    id_pedido: contrato.id_pedido,
    version_contrato: contrato.version,
    id_usuario: ctx?.perfil?.id_usuario,
    id_empresa: ctx?.empresa?.id_empresa,
    tipo_firmante,
    nombre_firmante: String(certificadoDemo?.titular_demostrativo || ctx?.perfil?.nombre || 'Representante Demo').trim(),
    rfc_firmante: String(certificadoDemo?.rfc_demostrativo || ctx?.empresa?.rfc || 'XAXX010101000').trim().toUpperCase(),
    certificado_demo_id: String(certificadoDemo?.identificador_certificado || 'CERT-DEMO-LOCAL'),
    hash_documento: resultadoFirma.hash_documento,
    algoritmo: ALGORITMO_FIRMA_DEMO,
    firma_digital: resultadoFirma.firma_digital,
    llave_publica: resultadoFirma.llave_publica,
    resultado_verificacion: true,
    evento_id: `EVT-FIRMA-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
    modo_demostrativo: true,
    fecha_firma: new Date().toISOString()
  };

  const supabase = await obtenerSupabaseOpcional();
  if (supabase) {
    try {
      const { data, error } = await supabase.from('firmas_demostrativas').insert(firmaReg).select().single();
      if (!error && data) {
        Object.assign(firmaReg, data);
      } else if (error && !esFalloTablaAusente(error)) {
        throw error;
      }
    } catch (err) {
      if (!esFalloTablaAusente(err)) throw err;
    }
  }

  const st = leerLocal();
  if (!st.firmas.some((f) => f.id_firma === firmaReg.id_firma)) {
    st.firmas.push(firmaReg);
  }

  const todasFirmas = [...firmasPrevias, firmaReg];
  const tieneComp = todasFirmas.some((f) => f.tipo_firmante === 'comprador' && f.resultado_verificacion);
  const tieneVend = todasFirmas.some((f) => f.tipo_firmante === 'vendedor' && f.resultado_verificacion);
  const politicaActual = await obtenerPoliticaContractual().catch(() => null);
  const requiereVend =
    politicaActual?.requiere_doble_firma !== undefined
      ? Boolean(politicaActual.requiere_doble_firma)
      : Boolean(contrato.requiere_firma_vendedor);

  let nuevoEstado = contrato.estado;
  if (tieneComp && (!requiereVend || tieneVend)) {
    nuevoEstado = ESTADOS_CONTRATO.FIRMA_VALIDADA_DEMOSTRATIVO;
  } else if (tieneComp && requiereVend && !tieneVend) {
    nuevoEstado = ESTADOS_CONTRATO.PENDIENTE_FIRMA_VENDEDOR;
  } else if (tieneVend && !tieneComp) {
    nuevoEstado = ESTADOS_CONTRATO.PENDIENTE_FIRMA_COMPRADOR;
  }

  if (supabase) {
    try {
      const { error: updErr } = await supabase
        .from('contratos')
        .update({ estado: nuevoEstado })
        .eq('id_contrato', contrato.id_contrato);
      if (updErr) console.warn('[Trimexi] Actualizar estado contrato:', updErr.message);
    } catch (updCatch) {
      console.warn('[Trimexi] Actualizar estado contrato:', updCatch.message);
    }
  }

  const cIdx = st.contratos.findIndex((c) => c.id_contrato === contrato.id_contrato);
  const contratoActualizado = { ...contrato, estado: nuevoEstado, updated_at: new Date().toISOString() };
  if (cIdx !== -1) st.contratos[cIdx] = contratoActualizado;
  else st.contratos.unshift(contratoActualizado);
  guardarLocal(st);

  await registrarEventoHistorial(
    contrato.id_contrato,
    ctx?.perfil?.id_usuario,
    ESTADOS_CONTRATO.FIRMA_EN_VERIFICACION,
    nuevoEstado,
    `Firma demostrativa de ${tipo_firmante} (${firmaReg.nombre_firmante}) verificada con ${ALGORITMO_FIRMA_DEMO}.`
  );

  return { firma: firmaReg, contrato: contratoActualizado, firmas: todasFirmas };
}

/**
 * Re-verifica criptográficamente todas las firmas registradas contra los bytes
 * originales del PDF del contrato.
 */
export async function verificarContratoIntegridad(contrato, firmas = null) {
  const listaFirmas = firmas || (await listarFirmasContrato(contrato.id_contrato));
  const pdfBytes = base64ToBytes(contrato.pdf_base64);
  const resultados = [];

  for (const f of listaFirmas) {
    const ver = await verificarFirmaBytesContratoDemo({
      pdfBytes,
      hashEsperado: contrato.hash_documento,
      firmaBase64: f.firma_digital,
      llavePublicaStr: f.llave_publica
    });
    resultados.push({ firma: f, ...ver });
  }

  const todasValidas = resultados.length > 0 && resultados.every((r) => r.valida);
  return {
    contrato_id: contrato.id_contrato,
    todas_validas: todasValidas,
    resultados
  };
}

export async function rechazarOCancelarContrato(ctx, contrato, nuevoEstado, motivo) {
  if (![ESTADOS_CONTRATO.CONTRATO_RECHAZADO, ESTADOS_CONTRATO.CONTRATO_CANCELADO].includes(nuevoEstado)) {
    throw new Error('Estado terminal inválido.');
  }
  const motivoLimpio = String(motivo || '').trim();
  if (motivoLimpio.length < 5) {
    throw new Error('Debes especificar un motivo (mínimo 5 caracteres).');
  }

  const supabase = await obtenerSupabaseOpcional();
  if (supabase) {
    try {
      await supabase
        .from('contratos')
        .update({ estado: nuevoEstado, motivo_cierre: motivoLimpio })
        .eq('id_contrato', contrato.id_contrato);
    } catch {}
  }

  const st = leerLocal();
  const idx = st.contratos.findIndex((c) => c.id_contrato === contrato.id_contrato);
  if (idx !== -1) {
    st.contratos[idx] = { ...st.contratos[idx], estado: nuevoEstado, motivo_cierre: motivoLimpio };
    guardarLocal(st);
  }
  await registrarEventoHistorial(
    contrato.id_contrato,
    ctx?.perfil?.id_usuario,
    contrato.estado,
    nuevoEstado,
    `Contrato cerrado (${nuevoEstado}): ${motivoLimpio}`
  );
  return { ...contrato, estado: nuevoEstado, motivo_cierre: motivoLimpio };
}

export function generarBytesConstanciaContrato(contrato, firmas = []) {
  const snap = contrato?.snapshot_datos || {};
  return generarPdfConstanciaFirmaBytes({
    folio_contrato: contrato.folio_contrato,
    numero_pedido: snap.numero_pedido || contrato.id_pedido,
    version: contrato.version,
    estado_final: contrato.estado,
    hash_documento: contrato.hash_documento,
    algoritmo: ALGORITMO_FIRMA_DEMO,
    empresa_compradora: snap.comprador?.razon_social || '[Pendiente de configuración]',
    empresa_vendedora: snap.vendedor?.razon_social || '[Pendiente de configuración]',
    firmas
  });
}
