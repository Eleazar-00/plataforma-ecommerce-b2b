-- ============================================================================
-- MIGRACIÓN 009: CORRECCIÓN DE HALLAZGOS CRÍTICOS DE AUDITORÍA DE SEGURIDAD
-- ============================================================================
-- Corrige:
--   1A. Suplantación de empresa y auto-verificación en INSERT:
--       Cierra INSERT directo en `empresa`, `usuario` y `usuario_rol` para
--       usuarios no administradores. Todo registro empresarial debe pasar
--       exclusivamente por `public.fn_completar_registro_empresa(...)`.
--       Además añade trigger BEFORE INSERT en `empresa` bloqueando `verificado`.
--   1B. Exposición de pedidos en `fn_obtener_payload_canonico_pedido`:
--       Revoca ejecución de PUBLIC/anon y exige pertenencia al pedido o admin.
-- ============================================================================

-- 1A. Cerrar INSERT directo en empresa, usuario y usuario_rol (solo admin o RPC SECURITY DEFINER)
DROP POLICY IF EXISTS "empresa_insert_autenticado" ON public.empresa;
CREATE POLICY "empresa_insert_solo_admin" ON public.empresa
  FOR INSERT TO authenticated
  WITH CHECK (public.fn_is_admin());

DROP POLICY IF EXISTS "usuario_insert_propio" ON public.usuario;
CREATE POLICY "usuario_insert_solo_admin" ON public.usuario
  FOR INSERT TO authenticated
  WITH CHECK (public.fn_is_admin());

DROP POLICY IF EXISTS "usuario_rol_insert_admin_o_registro_no_admin" ON public.usuario_rol;
CREATE POLICY "usuario_rol_insert_solo_admin" ON public.usuario_rol
  FOR INSERT TO authenticated
  WITH CHECK (public.fn_is_admin());

-- Bloquear auto-verificación también en INSERT sobre public.empresa
CREATE OR REPLACE FUNCTION public.fn_proteger_insert_empresa()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.role() NOT IN ('service_role')
     AND current_user NOT IN ('postgres', 'supabase_admin')
     AND NOT public.fn_is_admin() THEN
    IF NEW.estado_verificacion = 'verificado' THEN
      RAISE EXCEPTION 'Una empresa no puede registrarse directamente como verificada.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_empresa_proteger_insert ON public.empresa;
CREATE TRIGGER trg_empresa_proteger_insert
  BEFORE INSERT ON public.empresa
  FOR EACH ROW EXECUTE FUNCTION public.fn_proteger_insert_empresa();

-- 1B. Restringir fn_obtener_payload_canonico_pedido a partes del pedido, admin o service_role
CREATE OR REPLACE FUNCTION public.fn_obtener_payload_canonico_pedido(p_id_pedido UUID)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_pedido      RECORD;
  v_comp        RECORD;
  v_prov        RECORD;
  v_detalles    JSONB;
  v_id_empresa  UUID;
BEGIN
  SELECT * INTO v_pedido FROM public.pedido WHERE id_pedido = p_id_pedido;
  IF v_pedido IS NULL THEN
    RAISE EXCEPTION 'Pedido % no encontrado para construir payload canónico.', p_id_pedido;
  END IF;

  IF auth.role() NOT IN ('service_role')
     AND current_user NOT IN ('postgres', 'supabase_admin')
     AND NOT public.fn_is_admin() THEN
    v_id_empresa := public.fn_current_empresa_id();
    IF v_id_empresa IS NULL
       OR (v_id_empresa <> v_pedido.id_empresa_compradora AND v_id_empresa <> v_pedido.id_empresa_proveedora) THEN
      RAISE EXCEPTION 'No autorizado para consultar el contenido canónico de este pedido.';
    END IF;
  END IF;

  SELECT id_empresa, razon_social, nombre_comercial, rfc
  INTO v_comp FROM public.empresa WHERE id_empresa = v_pedido.id_empresa_compradora;

  SELECT id_empresa, razon_social, nombre_comercial, rfc
  INTO v_prov FROM public.empresa WHERE id_empresa = v_pedido.id_empresa_proveedora;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id_producto', d.id_producto,
        'nombre', d.nombre_producto_snapshot,
        'variante', COALESCE(d.variante, ''),
        'cantidad', d.cantidad,
        'precio_unitario', d.precio_unitario,
        'subtotal', d.subtotal
      )
      ORDER BY d.id_detalle ASC
    ),
    '[]'::jsonb
  )
  INTO v_detalles
  FROM public.detalle_pedido d
  WHERE d.id_pedido = p_id_pedido;

  RETURN jsonb_build_object(
    'version', '1.0',
    'plataforma', 'Trimexi.com',
    'tipo_alcance', 'integridad_interna_no_sat',
    'id_pedido', v_pedido.id_pedido,
    'folio', v_pedido.folio,
    'origen_pedido', v_pedido.origen_pedido,
    'id_cotizacion', v_pedido.id_cotizacion,
    'fecha_pedido', to_char(v_pedido.fecha_pedido AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
    'comprador', jsonb_build_object(
      'id_empresa', v_comp.id_empresa,
      'razon_social', v_comp.razon_social,
      'rfc', v_comp.rfc
    ),
    'proveedor', jsonb_build_object(
      'id_empresa', v_prov.id_empresa,
      'razon_social', v_prov.razon_social,
      'rfc', v_prov.rfc
    ),
    'productos', v_detalles,
    'totales', jsonb_build_object(
      'subtotal', v_pedido.subtotal,
      'descuento', v_pedido.descuento,
      'envio', v_pedido.envio,
      'tasa_iva', v_pedido.tasa_iva_aplicada,
      'iva', v_pedido.iva,
      'total', v_pedido.total,
      'moneda', 'MXN'
    ),
    'condiciones_acordadas', COALESCE(v_pedido.condiciones_acordadas, '')
  );
END;
$$;

REVOKE ALL ON FUNCTION public.fn_obtener_payload_canonico_pedido(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_obtener_payload_canonico_pedido(UUID) TO authenticated, service_role;
