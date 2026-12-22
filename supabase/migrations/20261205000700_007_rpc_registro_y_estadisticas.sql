-- ============================================================================
-- MIGRACIÓN 007: RPCs ATÓMICAS DE REGISTRO EMPRESARIAL (M1) Y RECEPCIÓN (M8)
-- ============================================================================

-- Registro atómico de Empresa + Usuario + Usuario_Rol tras supabase.auth.signUp()
CREATE OR REPLACE FUNCTION public.fn_completar_registro_empresa(
  p_nombre           VARCHAR(160),
  p_correo           VARCHAR(255),
  p_tipo_cuenta      VARCHAR(20),
  p_razon_social     VARCHAR(200),
  p_nombre_comercial VARCHAR(160),
  p_rfc              VARCHAR(13),
  p_telefono         VARCHAR(30),
  p_direccion        TEXT,
  p_ciudad           VARCHAR(100),
  p_estado           VARCHAR(100)
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_auth_uid      UUID := auth.uid();
  v_id_empresa    UUID;
  v_id_usuario    UUID;
  v_es_comprador  BOOLEAN;
  v_es_proveedor  BOOLEAN;
  v_estado_verif  VARCHAR(30);
  v_rol_comp      UUID;
  v_rol_prov      UUID;
BEGIN
  IF v_auth_uid IS NULL THEN
    RAISE EXCEPTION 'Se requiere una sesión autenticada de Supabase Auth para completar el registro.';
  END IF;

  IF p_tipo_cuenta NOT IN ('comprador', 'proveedor', 'ambos') THEN
    RAISE EXCEPTION 'Tipo de cuenta inválido. Seleccione comprador, proveedor o ambos.';
  END IF;

  IF EXISTS (SELECT 1 FROM public.usuario WHERE auth_user_id = v_auth_uid) THEN
    RAISE EXCEPTION 'Esta cuenta de usuario ya completó su registro empresarial.';
  END IF;

  v_es_comprador := p_tipo_cuenta IN ('comprador', 'ambos');
  v_es_proveedor := p_tipo_cuenta IN ('proveedor', 'ambos');
  v_estado_verif := CASE WHEN v_es_proveedor THEN 'pendiente' ELSE 'no_aplica' END;

  INSERT INTO public.empresa (
    razon_social, nombre_comercial, rfc, telefono, direccion, ciudad, estado,
    estado_verificacion, es_comprador, es_proveedor
  ) VALUES (
    trim(p_razon_social), trim(p_nombre_comercial), upper(trim(p_rfc)), trim(p_telefono),
    trim(p_direccion), trim(p_ciudad), trim(p_estado),
    v_estado_verif, v_es_comprador, v_es_proveedor
  ) RETURNING id_empresa INTO v_id_empresa;

  INSERT INTO public.usuario (
    auth_user_id, id_empresa, nombre, correo, estado, telefono
  ) VALUES (
    v_auth_uid, v_id_empresa, trim(p_nombre), lower(trim(p_correo)), 'activo', trim(p_telefono)
  ) RETURNING id_usuario INTO v_id_usuario;

  IF v_es_comprador THEN
    SELECT id_rol INTO v_rol_comp FROM public.rol WHERE nombre_rol = 'comprador';
    INSERT INTO public.usuario_rol (id_usuario, id_rol) VALUES (v_id_usuario, v_rol_comp);
  END IF;

  IF v_es_proveedor THEN
    SELECT id_rol INTO v_rol_prov FROM public.rol WHERE nombre_rol = 'proveedor';
    INSERT INTO public.usuario_rol (id_usuario, id_rol) VALUES (v_id_usuario, v_rol_prov);

    -- Notificar a los administradores que existe un proveedor pendiente de verificación
    INSERT INTO public.notificacion (id_usuario, tipo_evento, titulo, contenido, referencia_tipo, referencia_id)
    SELECT u.id_usuario, 'proveedor_pendiente',
           'Nueva verificación de proveedor: ' || trim(p_nombre_comercial),
           'La empresa ' || trim(p_razon_social) || ' solicitó verificación para operar como proveedora.',
           'empresa', v_id_empresa
    FROM public.usuario u
    JOIN public.usuario_rol ur ON ur.id_usuario = u.id_usuario
    JOIN public.rol r ON r.id_rol = ur.id_rol
    WHERE r.nombre_rol = 'admin' AND u.estado = 'activo';
  END IF;

  RETURN jsonb_build_object(
    'id_empresa', v_id_empresa,
    'id_usuario', v_id_usuario,
    'estado_verificacion', v_estado_verif
  );
END;
$$;

-- Confirmación de recepción conforme por la empresa compradora (M8 / 2.1.12)
CREATE OR REPLACE FUNCTION public.fn_confirmar_recepcion_pedido(p_id_pedido UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_id_empresa UUID := public.fn_current_empresa_id();
  v_pedido     RECORD;
BEGIN
  SELECT * INTO v_pedido FROM public.pedido WHERE id_pedido = p_id_pedido FOR UPDATE;
  IF v_pedido IS NULL THEN
    RAISE EXCEPTION 'Pedido no encontrado.';
  END IF;

  IF v_pedido.id_empresa_compradora <> v_id_empresa AND NOT public.fn_is_admin() THEN
    RAISE EXCEPTION 'Solo la empresa compradora titular puede confirmar la recepción.';
  END IF;

  IF v_pedido.estado <> 'entregado' THEN
    RAISE EXCEPTION 'El pedido debe encontrarse en estado Entregado para confirmar recepción (estado actual: %).', v_pedido.estado;
  END IF;

  UPDATE public.pedido
  SET estado = 'cerrado',
      confirmado_recepcion_en = NOW()
  WHERE id_pedido = p_id_pedido;

  INSERT INTO public.notificacion (id_usuario, tipo_evento, titulo, contenido, referencia_tipo, referencia_id)
  SELECT u.id_usuario, 'pedido_cerrado', 'Recepción confirmada (' || v_pedido.folio || ')',
         'El comprador confirmó la recepción conforme del pedido ' || v_pedido.folio || '.',
         'pedido', v_pedido.id_pedido
  FROM public.usuario u
  WHERE u.id_empresa = v_pedido.id_empresa_proveedora AND u.estado = 'activo';
END;
$$;
