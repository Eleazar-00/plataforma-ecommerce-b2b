import { getSupabaseClient, isSupabaseConfigured } from '../lib/supabaseClient.js';
import { registrarAceptacionTerminos } from './terminosCondicionesService.js';

const CLAVE_REGISTRO_PENDIENTE = 'trimexi_registro_pendiente_empresa';

/**
 * M1 — Servicio de registro, autenticación, perfiles y verificación (Supabase Auth + PostgreSQL)
 * Incluye retoma automática de `fn_completar_registro_empresa` cuando se requiere confirmación de correo.
 */
export async function obtenerContextoUsuario() {
  if (!isSupabaseConfigured) return null;
  const supabase = getSupabaseClient();

  const { data: { user }, error: authErr } = await supabase.auth.getUser();
  if (authErr || !user) return null;

  const { data: usuario, error: usrErr } = await supabase
    .from('usuario')
    .select(`
      id_usuario, auth_user_id, id_empresa, nombre, correo, estado, telefono, acepta_promociones, fecha_registro,
      empresa:id_empresa (
        id_empresa, razon_social, nombre_comercial, rfc, telefono, direccion, ciudad, estado,
        estado_verificacion, descripcion, es_comprador, es_proveedor, motivo_rechazo
      ),
      usuario_rol (
        rol:id_rol ( nombre_rol )
      )
    `)
    .eq('auth_user_id', user.id)
    .maybeSingle();

  // Retomar registro empresarial pendiente tras confirmar correo electrónico (Hallazgo 5)
  if (!usrErr && !usuario) {
    const pendienteRaw = sessionStorage.getItem(CLAVE_REGISTRO_PENDIENTE);
    if (pendienteRaw) {
      try {
        const datos = JSON.parse(pendienteRaw);
        if (datos.correo?.toLowerCase() === user.email?.toLowerCase()) {
          const regComp = await supabase.rpc('fn_completar_registro_empresa', {
            p_nombre: datos.nombre,
            p_correo: datos.correo,
            p_tipo_cuenta: datos.tipo_cuenta,
            p_razon_social: datos.razon_social,
            p_nombre_comercial: datos.nombre_comercial,
            p_rfc: datos.rfc,
            p_telefono: datos.telefono,
            p_direccion: datos.direccion,
            p_ciudad: datos.ciudad,
            p_estado: datos.estado
          });
          if (regComp.data?.id_usuario) {
            try {
              await registrarAceptacionTerminos(
                {
                  perfil: { id_usuario: regComp.data.id_usuario },
                  empresa: { id_empresa: regComp.data.id_empresa },
                  roles: [datos.tipo_cuenta === 'ambos' ? 'comprador,proveedor' : datos.tipo_cuenta]
                },
                { tipo_aceptacion: 'registro', termino: datos.termino_vigente || null }
              );
            } catch {}
          }
          sessionStorage.removeItem(CLAVE_REGISTRO_PENDIENTE);
          return obtenerContextoUsuario();
        }
      } catch (e) {
        console.warn('[Trimexi] No se pudo completar registro diferido:', e.message);
      }
    }
    return { authUser: user, perfil: null, empresa: null, roles: [] };
  }

  if (usrErr || !usuario) return { authUser: user, perfil: null, empresa: null, roles: [] };

  const roles = (usuario.usuario_rol || [])
    .map((item) => item.rol?.nombre_rol)
    .filter(Boolean);

  return {
    authUser: user,
    perfil: usuario,
    empresa: usuario.empresa || null,
    roles,
    esAdmin: roles.includes('admin'),
    esComprador: roles.includes('comprador'),
    esProveedor: roles.includes('proveedor'),
    proveedorVerificado: usuario.empresa?.estado_verificacion === 'verificado'
  };
}

export async function iniciarSesion(correo, password) {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase.auth.signInWithPassword({
    email: correo.trim(),
    password
  });
  if (error) throw error;

  if (data?.user?.id) {
    await supabase
      .from('usuario')
      .update({ ultimo_acceso: new Date().toISOString() })
      .eq('auth_user_id', data.user.id);
  }
  return obtenerContextoUsuario();
}

export async function cerrarSesion() {
  const supabase = getSupabaseClient();
  const { error } = await supabase.auth.signOut();
  if (error) throw error;
}

export async function solicitarRecuperacionPassword(correo) {
  const supabase = getSupabaseClient();
  const redirectTo = `${window.location.origin}/paginas/autenticacion/iniciar-sesion.html`;
  const { error } = await supabase.auth.resetPasswordForEmail(correo.trim(), { redirectTo });
  if (error) throw error;
}

export async function registrarEmpresaYUsuario(datos, archivosVerificacion = []) {
  if (!datos?.acepta_terminos) {
    throw new Error('Debes leer y aceptar los Términos y Condiciones generales vigentes para completar el registro.');
  }
  const supabase = getSupabaseClient();

  const { data: signUpData, error: signUpErr } = await supabase.auth.signUp({
    email: datos.correo.trim(),
    password: datos.password,
    options: {
      data: { nombre: datos.nombre.trim(), tipo_cuenta: datos.tipo_cuenta }
    }
  });
  if (signUpErr) throw signUpErr;

  if (!signUpData.session) {
    // Guardar solo datos no sensibles en sessionStorage para retomar tras confirmar correo
    const { password, password_confirm, ...sinClave } = datos;
    sessionStorage.setItem(CLAVE_REGISTRO_PENDIENTE, JSON.stringify(sinClave));
    throw new Error(
      'Cuenta creada en Supabase Auth. Confirma tu correo e inicia sesión: tu perfil empresarial se completará automáticamente.'
    );
  }

  const { data: regData, error: rpcErr } = await supabase.rpc('fn_completar_registro_empresa', {
    p_nombre: datos.nombre,
    p_correo: datos.correo,
    p_tipo_cuenta: datos.tipo_cuenta,
    p_razon_social: datos.razon_social,
    p_nombre_comercial: datos.nombre_comercial,
    p_rfc: datos.rfc,
    p_telefono: datos.telefono,
    p_direccion: datos.direccion,
    p_ciudad: datos.ciudad,
    p_estado: datos.estado
  });
  if (rpcErr) throw rpcErr;

  try {
    await registrarAceptacionTerminos(
      {
        perfil: { id_usuario: regData.id_usuario },
        empresa: { id_empresa: regData.id_empresa },
        roles: [datos.tipo_cuenta === 'ambos' ? 'comprador,proveedor' : datos.tipo_cuenta]
      },
      { tipo_aceptacion: 'registro', termino: datos.termino_vigente || null }
    );
  } catch (errAcep) {
    console.warn('[Trimexi] Evidencia de términos en registro:', errAcep.message);
  }

  if ((datos.tipo_cuenta === 'proveedor' || datos.tipo_cuenta === 'ambos') && archivosVerificacion.length > 0) {
    const idEmpresa = regData.id_empresa;
    const idUsuario = regData.id_usuario;

    for (const archivo of archivosVerificacion) {
      const ruta = `${idEmpresa}/${Date.now()}_${archivo.name.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
      const { error: upErr } = await supabase.storage
        .from('documentos-verificacion')
        .upload(ruta, archivo, { upsert: false });
      if (upErr) throw upErr;

      await supabase.from('documento_comercial').insert({
        id_empresa: idEmpresa,
        id_usuario_subio: idUsuario,
        tipo_documento: 'verificacion_proveedor',
        bucket_storage: 'documentos-verificacion',
        ruta_storage: ruta,
        nombre_archivo: archivo.name,
        mime_type: archivo.type || 'application/pdf',
        tamano_bytes: archivo.size
      });
    }
  }

  return regData;
}

export async function actualizarPerfilCuenta(ctx, datosUsuario, datosEmpresa) {
  const supabase = getSupabaseClient();

  if (datosUsuario && ctx?.perfil?.id_usuario) {
    const { error: errU } = await supabase
      .from('usuario')
      .update({
        nombre: datosUsuario.nombre.trim(),
        telefono: datosUsuario.telefono.trim(),
        acepta_promociones: Boolean(datosUsuario.acepta_promociones)
      })
      .eq('id_usuario', ctx.perfil.id_usuario);
    if (errU) throw errU;
  }

  if (ctx?.empresa?.id_empresa && datosEmpresa) {
    const payloadEmpresa = {
      razon_social: datosEmpresa.razon_social.trim(),
      nombre_comercial: datosEmpresa.nombre_comercial.trim(),
      telefono: datosEmpresa.telefono.trim(),
      direccion: datosEmpresa.direccion.trim(),
      ciudad: datosEmpresa.ciudad.trim(),
      estado: datosEmpresa.estado.trim()
    };
    if (datosEmpresa.descripcion !== undefined) {
      payloadEmpresa.descripcion = datosEmpresa.descripcion ? datosEmpresa.descripcion.trim() : null;
    }
    const { error: errE } = await supabase
      .from('empresa')
      .update(payloadEmpresa)
      .eq('id_empresa', ctx.empresa.id_empresa);
    if (errE) throw errE;
  }
}
