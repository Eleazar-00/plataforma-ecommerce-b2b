-- ============================================================================
-- MIGRACIÓN 006: ESTRUCTURA DE FIRMA CRIPTOGRÁFICA Y VERIFICACIÓN DE INTEGRIDAD
-- ============================================================================
-- Sección 9 del documento de análisis:
--   - Construye la representación estructurada y determinista (canónica) de un pedido
--     para generar su hash SHA-256 y firma ECDSA P-256 desde la Edge Function
--     `sign-transaction` (donde reside la clave privada como secreto).
--   - Registra verificaciones históricas en `firma_verificacion_log`.
--   - Aclaración obligatoria: mecanismo interno de integridad académica/comercial,
--     NO equivale a e.firma del SAT ni a timbrado CFDI.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.firma_verificacion_log (
  id_verificacion        UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  id_firma               UUID        NOT NULL REFERENCES public.firma_transaccion(id_firma) ON DELETE RESTRICT,
  id_usuario_verificador UUID        REFERENCES public.usuario(id_usuario) ON DELETE SET NULL,
  hash_recalculado       VARCHAR(64) NOT NULL,
  hash_coincide          BOOLEAN     NOT NULL,
  firma_valida           BOOLEAN     NOT NULL,
  integridad_ok          BOOLEAN     NOT NULL,
  detalle                TEXT,
  verificado_en          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE public.firma_verificacion_log IS 'Bitácora de verificaciones criptográficas realizadas sobre evidencias en firma_transaccion.';

ALTER TABLE public.firma_verificacion_log ENABLE ROW LEVEL SECURITY;

CREATE POLICY "firma_verificacion_select_partes_o_admin" ON public.firma_verificacion_log
  FOR SELECT TO authenticated
  USING (
    public.fn_is_admin()
    OR EXISTS (
      SELECT 1
      FROM public.firma_transaccion ft
      JOIN public.pedido p ON p.id_pedido = ft.id_pedido
      WHERE ft.id_firma = firma_verificacion_log.id_firma
        AND (p.id_empresa_compradora = public.fn_current_empresa_id() OR p.id_empresa_proveedora = public.fn_current_empresa_id())
    )
  );

-- Función determinista que recupera desde PostgreSQL las condiciones definitivas del pedido
CREATE OR REPLACE FUNCTION public.fn_obtener_payload_canonico_pedido(p_id_pedido UUID)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_pedido   RECORD;
  v_comp     RECORD;
  v_prov     RECORD;
  v_detalles JSONB;
BEGIN
  SELECT * INTO v_pedido FROM public.pedido WHERE id_pedido = p_id_pedido;
  IF v_pedido IS NULL THEN
    RAISE EXCEPTION 'Pedido % no encontrado para construir payload canónico.', p_id_pedido;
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
