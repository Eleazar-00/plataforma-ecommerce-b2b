import { calcularSha256Hex } from '../lib/seguridadPagos.js';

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
  APP_VERSION_ACTUAL,
  TEXTO_DECLARACION_REGISTRO,
  TEXTO_DECLARACION_COMERCIAL,
  construirContenidoTerminosGenerales,
  construirContenidoCondicionesComercialesBase,
  construirHashOperacionPedido
} from '../lib/terminosContenido.js';

const CLAVE_LOCAL_TERMINOS = 'trimexi_terminos_local_v1';

function esFalloTablaAusente(err) {
  const msg = String(err?.message || err?.code || '');
  return /42P01|PGRST205|42883|does not exist|schema cache|Could not find/i.test(msg);
}

function crearEstadoInicialLocal() {
  const politica = {
    id_politica: '11111111-1111-4111-8111-111111111111',
    monto_minimo_contrato: 50000.0,
    requiere_doble_firma: true,
    moneda: 'MXN',
    vigencia_dias_contrato: 30,
    nombre_comercial_plataforma: 'Trimexi.com',
    razon_social_plataforma: null,
    rfc_plataforma: null,
    domicilio_plataforma: null,
    correo_soporte: 'soporte@trimexi.com',
    telefono_soporte: null,
    jurisdiccion: 'Leyes mercantiles federales de los Estados Unidos Mexicanos (ciudad específica pendiente de configuración administrativa)',
    updated_at: new Date().toISOString()
  };

  return {
    politica,
    terminos: [
      {
        id_termino: '22222222-2222-4222-8222-222222222201',
        titulo: 'Términos y Condiciones Generales de Uso — Trimexi.com',
        version: 'v1.0',
        tipo_documento: 'terminos_generales',
        contenido: construirContenidoTerminosGenerales(politica),
        descripcion_cambios: 'Publicación inicial v1.0 de los Términos y Condiciones Generales de la plataforma.',
        hash_documento: null,
        fecha_publicacion: '2026-12-01T12:00:00.000Z',
        fecha_vigencia: '2026-12-01T12:00:00.000Z',
        estado: 'vigente'
      },
      {
        id_termino: '22222222-2222-4222-8222-222222222202',
        titulo: 'Condiciones Comerciales Base para Contratos de Compraventa B2B',
        version: 'v1.0',
        tipo_documento: 'condiciones_comerciales',
        contenido: construirContenidoCondicionesComercialesBase(politica),
        descripcion_cambios: 'Publicación inicial v1.0 de Condiciones Comerciales Base.',
        hash_documento: null,
        fecha_publicacion: '2026-12-01T12:00:00.000Z',
        fecha_vigencia: '2026-12-01T12:00:00.000Z',
        estado: 'vigente'
      }
    ],
    aceptaciones: []
  };
}

let memoriaFallback = null;

function leerLocal() {
  if (typeof localStorage !== 'undefined') {
    try {
      const raw = localStorage.getItem(CLAVE_LOCAL_TERMINOS);
      if (raw) return JSON.parse(raw);
    } catch {}
  }
  if (!memoriaFallback) memoriaFallback = crearEstadoInicialLocal();
  return memoriaFallback;
}

function guardarLocal(estado) {
  memoriaFallback = estado;
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(CLAVE_LOCAL_TERMINOS, JSON.stringify(estado));
    } catch {}
  }
}

async function asegurarHashesSemilla(estado) {
  let cambio = false;
  for (const t of estado.terminos) {
    if (!t.hash_documento || t.hash_documento.length !== 64) {
      t.hash_documento = await calcularSha256Hex(`${t.tipo_documento}|${t.version}|${t.contenido}`);
      cambio = true;
    }
  }
  if (cambio) guardarLocal(estado);
  return estado;
}

/**
 * Permite aislar almacenamiento en pruebas automatizadas Node/DOM.
 */
export function resetearAlmacenTerminosMemoria() {
  memoriaFallback = crearEstadoInicialLocal();
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.removeItem(CLAVE_LOCAL_TERMINOS);
    } catch {}
  }
  return memoriaFallback;
}

export async function obtenerPoliticaContractual() {
  const supabase = await obtenerSupabaseOpcional();
  if (supabase) {
    try {
      const { data, error } = await supabase
        .from('politica_contractual_plataforma')
        .select('*')
        .order('updated_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      if (!error && data) return data;
    } catch (err) {
      console.warn('[Trimexi] Política contractual (usando respaldo local):', err.message);
    }
  }
  return leerLocal().politica;
}

export async function guardarPoliticaContractualAdmin(ctx, datos) {
  if (!ctx?.esAdmin) throw new Error('Solo el administrador puede modificar la política contractual.');
  const montoMin = Number(datos.monto_minimo_contrato ?? 0);
  if (!Number.isFinite(montoMin) || montoMin < 0) {
    throw new Error('El monto mínimo para requerir contrato/firma debe ser mayor o igual a 0.');
  }
  const vigenciaDias = Number(datos.vigencia_dias_contrato ?? 30);
  if (!Number.isInteger(vigenciaDias) || vigenciaDias < 1) {
    throw new Error('La vigencia del contrato en días debe ser un entero positivo.');
  }

  const payload = {
    monto_minimo_contrato: montoMin,
    requiere_doble_firma: Boolean(datos.requiere_doble_firma),
    moneda: 'MXN',
    vigencia_dias_contrato: vigenciaDias,
    nombre_comercial_plataforma: String(datos.nombre_comercial_plataforma || 'Trimexi.com').trim(),
    razon_social_plataforma: datos.razon_social_plataforma ? String(datos.razon_social_plataforma).trim() : null,
    rfc_plataforma: datos.rfc_plataforma ? String(datos.rfc_plataforma).trim().toUpperCase() : null,
    domicilio_plataforma: datos.domicilio_plataforma ? String(datos.domicilio_plataforma).trim() : null,
    correo_soporte: String(datos.correo_soporte || 'soporte@trimexi.com').trim(),
    telefono_soporte: datos.telefono_soporte ? String(datos.telefono_soporte).trim() : null,
    jurisdiccion: String(
      datos.jurisdiccion ||
        'Leyes mercantiles federales de los Estados Unidos Mexicanos (ciudad específica pendiente de configuración administrativa)'
    ).trim(),
    updated_by: ctx?.perfil?.id_usuario || null,
    updated_at: new Date().toISOString()
  };

  const supabase = await obtenerSupabaseOpcional();
  if (supabase) {
    try {
      const { data: actual } = await supabase
        .from('politica_contractual_plataforma')
        .select('id_politica')
        .limit(1)
        .maybeSingle();
      if (actual?.id_politica) {
        const { data, error } = await supabase
          .from('politica_contractual_plataforma')
          .update(payload)
          .eq('id_politica', actual.id_politica)
          .select()
          .single();
        if (!error && data) return data;
        if (error && !esFalloTablaAusente(error)) throw error;
      }
    } catch (err) {
      if (!esFalloTablaAusente(err)) throw err;
    }
  }

  const st = leerLocal();
  st.politica = { ...st.politica, ...payload };
  guardarLocal(st);
  return st.politica;
}

export async function listarVersionesTerminos(tipo = null) {
  const supabase = await obtenerSupabaseOpcional();
  if (supabase) {
    try {
      let q = supabase.from('terminos_condiciones').select('*').order('created_at', { ascending: false });
      if (tipo) q = q.eq('tipo_documento', tipo);
      const { data, error } = await q;
      if (!error && Array.isArray(data) && data.length > 0) {
        const pol = await obtenerPoliticaContractual();
        return data.map((t) => ({
          ...t,
          contenido:
            t.version === 'v1.0' && t.tipo_documento === 'terminos_generales' && String(t.contenido || '').length < 900
              ? construirContenidoTerminosGenerales(pol)
              : t.contenido
        }));
      }
    } catch (err) {
      console.warn('[Trimexi] Términos (usando versión local vigente):', err.message);
    }
  }
  const st = await asegurarHashesSemilla(leerLocal());
  const lista = tipo ? st.terminos.filter((t) => t.tipo_documento === tipo) : [...st.terminos];
  return lista.sort((a, b) => new Date(b.fecha_publicacion || 0).getTime() - new Date(a.fecha_publicacion || 0).getTime());
}

export async function obtenerTerminoVigente(tipo = 'terminos_generales') {
  const lista = await listarVersionesTerminos(tipo);
  return lista.find((t) => t.estado === 'vigente') || lista[0] || null;
}

export async function obtenerTerminoPorId(idTermino) {
  const lista = await listarVersionesTerminos();
  return lista.find((t) => t.id_termino === idTermino) || null;
}

export async function crearBorradorTerminos(ctx, datos) {
  if (!ctx?.esAdmin) throw new Error('Solo el administrador puede crear versiones de términos.');
  const titulo = String(datos.titulo || '').trim();
  const version = String(datos.version || '').trim();
  const tipo_documento = datos.tipo_documento === 'condiciones_comerciales' ? 'condiciones_comerciales' : 'terminos_generales';
  const contenido = String(datos.contenido || '').trim();
  const descripcion_cambios = String(datos.descripcion_cambios || '').trim();

  if (titulo.length < 5) throw new Error('El título del documento debe tener al menos 5 caracteres.');
  if (!/^v?\d+\.\d+(\.\d+)?$/i.test(version)) throw new Error('La versión debe tener formato válido (ej. v1.1 o v2.0).');
  if (contenido.length < 40) throw new Error('El contenido debe tener al menos 40 caracteres.');

  const hash_documento = await calcularSha256Hex(`${tipo_documento}|${version}|${contenido}`);
  const registro = {
    id_termino: globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID() : `term_${Date.now()}`,
    titulo,
    version,
    tipo_documento,
    contenido,
    descripcion_cambios: descripcion_cambios || 'Nueva versión en borrador.',
    hash_documento,
    fecha_publicacion: null,
    fecha_vigencia: datos.fecha_vigencia || null,
    estado: 'borrador',
    creado_por: ctx?.perfil?.id_usuario || null,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString()
  };

  const supabase = await obtenerSupabaseOpcional();
  if (supabase) {
    try {
      const { data, error } = await supabase.from('terminos_condiciones').insert(registro).select().single();
      if (!error && data) return data;
      if (error && !esFalloTablaAusente(error)) throw error;
    } catch (err) {
      if (!esFalloTablaAusente(err)) throw err;
    }
  }

  const st = leerLocal();
  if (st.terminos.some((t) => t.tipo_documento === tipo_documento && t.version.toLowerCase() === version.toLowerCase())) {
    throw new Error(`Ya existe una versión ${version} para ${tipo_documento}.`);
  }
  st.terminos.unshift(registro);
  guardarLocal(st);
  return registro;
}

export async function actualizarBorradorTerminos(ctx, idTermino, datos) {
  if (!ctx?.esAdmin) throw new Error('Solo el administrador puede editar borradores de términos.');
  const actual = await obtenerTerminoPorId(idTermino);
  if (!actual) throw new Error('Versión de términos no encontrada.');
  if (actual.estado !== 'borrador') {
    throw new Error('No se permite editar una versión que ya fue publicada, vigente o sustituida. Crea una nueva versión.');
  }

  const titulo = String(datos.titulo ?? actual.titulo).trim();
  const contenido = String(datos.contenido ?? actual.contenido).trim();
  const descripcion_cambios = String(datos.descripcion_cambios ?? actual.descripcion_cambios ?? '').trim();
  if (contenido.length < 40) throw new Error('El contenido debe tener al menos 40 caracteres.');

  const hash_documento = await calcularSha256Hex(`${actual.tipo_documento}|${actual.version}|${contenido}`);
  const cambios = {
    titulo,
    contenido,
    descripcion_cambios,
    fecha_vigencia: datos.fecha_vigencia ?? actual.fecha_vigencia,
    hash_documento,
    updated_at: new Date().toISOString()
  };

  const supabase = await obtenerSupabaseOpcional();
  if (supabase) {
    try {
      const { data, error } = await supabase
        .from('terminos_condiciones')
        .update(cambios)
        .eq('id_termino', idTermino)
        .select()
        .single();
      if (!error && data) return data;
      if (error && !esFalloTablaAusente(error)) throw error;
    } catch (err) {
      if (!esFalloTablaAusente(err)) throw err;
    }
  }

  const st = leerLocal();
  const idx = st.terminos.findIndex((t) => t.id_termino === idTermino);
  st.terminos[idx] = { ...st.terminos[idx], ...cambios };
  guardarLocal(st);
  return st.terminos[idx];
}

export async function publicarVersionTerminos(ctx, idTermino) {
  if (!ctx?.esAdmin) throw new Error('Solo el administrador puede publicar una nueva versión de términos.');

  const supabase = await obtenerSupabaseOpcional();
  if (supabase) {
    try {
      const { data, error } = await supabase.rpc('fn_publicar_version_terminos', { p_id_termino: idTermino });
      if (!error && data) return data;
      if (error && !esFalloTablaAusente(error)) throw error;
    } catch (err) {
      if (!esFalloTablaAusente(err)) throw err;
    }
  }

  const st = await asegurarHashesSemilla(leerLocal());
  const idx = st.terminos.findIndex((t) => t.id_termino === idTermino);
  if (idx === -1) throw new Error('Versión de términos no encontrada.');
  const target = st.terminos[idx];
  if (target.estado !== 'borrador') {
    throw new Error('Solo pueden publicarse versiones en estado borrador.');
  }

  const ahora = new Date().toISOString();
  st.terminos = st.terminos.map((t) =>
    t.tipo_documento === target.tipo_documento && (t.estado === 'vigente' || t.estado === 'publicado')
      ? { ...t, estado: 'sustituido' }
      : t
  );
  st.terminos[idx] = {
    ...target,
    estado: 'vigente',
    fecha_publicacion: ahora,
    fecha_vigencia: target.fecha_vigencia || ahora,
    updated_at: ahora
  };
  guardarLocal(st);
  return st.terminos[idx];
}

export async function registrarAceptacionTerminos(
  ctx,
  {
    tipo_aceptacion,
    termino = null,
    id_pedido = null,
    hash_operacion_pedido = null,
    texto_declaracion = null
  }
) {
  if (!ctx?.perfil?.id_usuario) {
    throw new Error('Se requiere una sesión de usuario válida para registrar evidencia de aceptación.');
  }
  const docTermino =
    termino ||
    (await obtenerTerminoVigente(
      tipo_aceptacion === 'comercial_pedido' ? 'condiciones_comerciales' : 'terminos_generales'
    ));
  if (!docTermino) throw new Error('No se encontró una versión vigente de términos para aceptar.');

  const declaracion =
    texto_declaracion ||
    (tipo_aceptacion === 'comercial_pedido' ? TEXTO_DECLARACION_COMERCIAL : TEXTO_DECLARACION_REGISTRO);

  const hashDoc =
    docTermino.hash_documento ||
    (await calcularSha256Hex(`${docTermino.tipo_documento}|${docTermino.version}|${docTermino.contenido}`));

  const evidencia = {
    id_aceptacion: globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID() : `acep_${Date.now()}`,
    id_usuario: ctx.perfil.id_usuario,
    id_empresa: ctx.empresa?.id_empresa || null,
    rol_usuario: (ctx.roles && ctx.roles.length ? ctx.roles.join(',') : 'comprador'),
    id_termino: docTermino.id_termino,
    id_pedido,
    tipo_aceptacion,
    version_aceptada: docTermino.version,
    hash_aceptado: hashDoc,
    hash_operacion_pedido,
    texto_declaracion: declaracion,
    app_version: APP_VERSION_ACTUAL,
    evento_id: `EVT-ACEP-${Date.now()}-${Math.random().toString(36).slice(2, 7).toUpperCase()}`,
    estado_aceptacion: 'aceptado',
    fecha_aceptacion: new Date().toISOString()
  };

  const supabase = await obtenerSupabaseOpcional();
  if (supabase) {
    try {
      const { data, error } = await supabase.from('aceptaciones_terminos').insert(evidencia).select().single();
      if (!error && data) return data;
      if (error && !esFalloTablaAusente(error)) throw error;
    } catch (err) {
      if (!esFalloTablaAusente(err)) throw err;
    }
  }

  const st = leerLocal();
  st.aceptaciones.unshift(evidencia);
  guardarLocal(st);
  return evidencia;
}

export async function listarAceptacionesUsuario(idUsuario) {
  const supabase = await obtenerSupabaseOpcional();
  if (supabase) {
    try {
      const { data, error } = await supabase
        .from('aceptaciones_terminos')
        .select('*')
        .eq('id_usuario', idUsuario)
        .order('fecha_aceptacion', { ascending: false });
      if (!error && Array.isArray(data)) return data;
      if (error && !esFalloTablaAusente(error)) throw error;
    } catch (err) {
      if (!esFalloTablaAusente(err)) console.warn('[Trimexi] Aceptaciones usuario:', err.message);
    }
  }
  return leerLocal().aceptaciones.filter((a) => a.id_usuario === idUsuario);
}

export async function verificarAceptacionVigenteUsuario(ctx) {
  if (!ctx?.perfil?.id_usuario) return { requiere_aceptacion: false, version_vigente: null };
  const vigente = await obtenerTerminoVigente('terminos_generales');
  if (!vigente) return { requiere_aceptacion: false, version_vigente: null };

  const aceptaciones = await listarAceptacionesUsuario(ctx.perfil.id_usuario);
  const generales = aceptaciones.filter(
    (a) =>
      (a.tipo_aceptacion === 'registro' || a.tipo_aceptacion === 'actualizacion_terminos') &&
      a.estado_aceptacion === 'aceptado'
  );
  const coincide = generales.find(
    (a) => a.version_aceptada === vigente.version && a.hash_aceptado === vigente.hash_documento
  );

  return {
    requiere_aceptacion: !coincide,
    version_vigente: vigente,
    aceptacion_actual: coincide || generales[0] || null
  };
}

export async function verificarAceptacionComercialPedido(ctx, pedido) {
  if (!pedido?.id_pedido) return { aceptado: false, invalidada_por_cambio: false };
  const hashActual = await construirHashOperacionPedido(pedido);
  let aceptacionesPedido = [];

  const supabase = await obtenerSupabaseOpcional();
  if (supabase) {
    try {
      const { data, error } = await supabase
        .from('aceptaciones_terminos')
        .select('*')
        .eq('id_pedido', pedido.id_pedido)
        .eq('tipo_aceptacion', 'comercial_pedido')
        .order('fecha_aceptacion', { ascending: false });
      if (!error && Array.isArray(data)) {
        aceptacionesPedido = data;
      }
    } catch {}
  }

  if (!aceptacionesPedido.length) {
    aceptacionesPedido = leerLocal().aceptaciones.filter(
      (a) => a.id_pedido === pedido.id_pedido && a.tipo_aceptacion === 'comercial_pedido'
    );
  }

  const activa = aceptacionesPedido.find((a) => a.estado_aceptacion === 'aceptado');
  if (!activa) return { aceptado: false, invalidada_por_cambio: false, hash_actual: hashActual };

  if (activa.hash_operacion_pedido && activa.hash_operacion_pedido !== hashActual) {
    // El pedido cambió (importe, cantidades o entrega): invalidar aceptación previa
    if (supabase) {
      try {
        await supabase
          .from('aceptaciones_terminos')
          .update({ estado_aceptacion: 'invalidado' })
          .eq('id_aceptacion', activa.id_aceptacion);
      } catch {}
    }
    const st = leerLocal();
    const idx = st.aceptaciones.findIndex((a) => a.id_aceptacion === activa.id_aceptacion);
    if (idx !== -1) {
      st.aceptaciones[idx] = { ...st.aceptaciones[idx], estado_aceptacion: 'invalidado' };
      guardarLocal(st);
    }
    return {
      aceptado: false,
      invalidada_por_cambio: true,
      hash_actual: hashActual,
      motivo: 'Las condiciones, productos o importe del pedido cambiaron después de la aceptación previa. Se requiere una nueva aceptación comercial.'
    };
  }

  return { aceptado: true, invalidada_por_cambio: false, aceptacion: activa, hash_actual: hashActual };
}

export async function listarAceptacionesAdmin() {
  const supabase = await obtenerSupabaseOpcional();
  if (supabase) {
    try {
      const { data, error } = await supabase
        .from('aceptaciones_terminos')
        .select('*, usuario:id_usuario(nombre, correo), empresa:id_empresa(nombre_comercial)')
        .order('fecha_aceptacion', { ascending: false })
        .limit(100);
      if (!error && Array.isArray(data)) return data;
      if (error && !esFalloTablaAusente(error)) throw error;
    } catch (err) {
      if (!esFalloTablaAusente(err)) console.warn('[Trimexi] Auditoría aceptaciones:', err.message);
    }
  }
  return leerLocal().aceptaciones;
}
