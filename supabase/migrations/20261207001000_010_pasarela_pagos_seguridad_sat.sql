-- ============================================================================
-- MIGRACIÓN 010: PASARELA DE PAGOS SEGURA, WEBHOOKS HMAC, CFDI/COMPLEMENTO 2.0
--                Y RPC ATÓMICA DE VERIFICACIÓN DE PROVEEDORES
-- ============================================================================
-- Cumple con:
--   1. Integración de pasarela de pagos tokenizada (Mercado Pago México — MXN)
--      conservando los métodos existentes (transferencia SPEI y depósito).
--   2. Registro de notificaciones Webhook con idempotencia y auditoría.
--   3. Cumplimiento fiscal SAT: CFDI 4.0 y Complemento para Recepción de Pagos
--      2.0 (Regla 2.7.1.32 RMF), sin almacenar CSD/e.firma ni simular timbrado.
--   4. Corrección atómica de verificación de proveedores para administradores.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. EVOLUCIÓN DE public.pago (PASARELA TOKENIZADA + 3D SECURE + B2B)
-- ----------------------------------------------------------------------------
ALTER TABLE public.pago
  ADD COLUMN IF NOT EXISTS id_empresa_compradora   UUID REFERENCES public.empresa(id_empresa) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS proveedor_pasarela      VARCHAR(40)  NOT NULL DEFAULT 'manual',
  ADD COLUMN IF NOT EXISTS id_transaccion_externa  VARCHAR(120),
  ADD COLUMN IF NOT EXISTS id_preferencia_externa  VARCHAR(120),
  ADD COLUMN IF NOT EXISTS moneda                  VARCHAR(3)   NOT NULL DEFAULT 'MXN',
  ADD COLUMN IF NOT EXISTS estado_pasarela_raw     VARCHAR(60),
  ADD COLUMN IF NOT EXISTS detalle_estado_pasarela VARCHAR(120),
  ADD COLUMN IF NOT EXISTS marca_tarjeta           VARCHAR(30),
  ADD COLUMN IF NOT EXISTS ultimos_cuatro          VARCHAR(4),
  ADD COLUMN IF NOT EXISTS token_pago_id           VARCHAR(120),
  ADD COLUMN IF NOT EXISTS requiere_3ds            BOOLEAN      NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS estado_3ds              VARCHAR(40)  NOT NULL DEFAULT 'no_aplica',
  ADD COLUMN IF NOT EXISTS monto_reembolsado       NUMERIC(14,2) NOT NULL DEFAULT 0.00,
  ADD COLUMN IF NOT EXISTS entorno_pasarela        VARCHAR(20)  NOT NULL DEFAULT 'sandbox',
  ADD COLUMN IF NOT EXISTS verificado_en_api       BOOLEAN      NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS metodo_pago_sat         VARCHAR(3)   NOT NULL DEFAULT 'PUE',
  ADD COLUMN IF NOT EXISTS fecha_confirmacion      TIMESTAMPTZ;

-- Rellenar id_empresa_compradora en pagos previos a partir del pedido
UPDATE public.pago pg
SET id_empresa_compradora = p.id_empresa_compradora
FROM public.pedido p
WHERE pg.id_pedido = p.id_pedido
  AND pg.id_empresa_compradora IS NULL;

-- Actualizar restricciones CHECK de public.pago sin perder compatibilidad
ALTER TABLE public.pago DROP CONSTRAINT IF EXISTS chk_pago_metodo;
ALTER TABLE public.pago
  ADD CONSTRAINT chk_pago_metodo CHECK (
    metodo_pago IN (
      'transferencia',
      'deposito',
      'pasarela_externa',
      'tarjeta_credito',
      'tarjeta_debito',
      'oxxo',
      'spei_pasarela'
    )
  );

ALTER TABLE public.pago DROP CONSTRAINT IF EXISTS chk_pago_estado;
ALTER TABLE public.pago
  ADD CONSTRAINT chk_pago_estado CHECK (
    estado IN (
      'pendiente',
      'en_procesamiento',
      'requiere_autenticacion',
      'autorizado',
      'confirmado',
      'rechazado',
      'cancelado',
      'reembolsado',
      'reembolsado_parcial',
      'en_disputa'
    )
  );

ALTER TABLE public.pago DROP CONSTRAINT IF EXISTS chk_pago_moneda;
ALTER TABLE public.pago
  ADD CONSTRAINT chk_pago_moneda CHECK (moneda IN ('MXN', 'USD'));

ALTER TABLE public.pago DROP CONSTRAINT IF EXISTS chk_pago_ultimos_cuatro;
ALTER TABLE public.pago
  ADD CONSTRAINT chk_pago_ultimos_cuatro CHECK (
    ultimos_cuatro IS NULL OR ultimos_cuatro ~ '^[0-9]{4}$'
  );

ALTER TABLE public.pago DROP CONSTRAINT IF EXISTS chk_pago_estado_3ds;
ALTER TABLE public.pago
  ADD CONSTRAINT chk_pago_estado_3ds CHECK (
    estado_3ds IN ('no_aplica', 'frictionless', 'challenge_requerido', 'autenticado', 'rechazado', 'pendiente')
  );

ALTER TABLE public.pago DROP CONSTRAINT IF EXISTS chk_pago_entorno;
ALTER TABLE public.pago
  ADD CONSTRAINT chk_pago_entorno CHECK (entorno_pasarela IN ('sandbox', 'produccion'));

ALTER TABLE public.pago DROP CONSTRAINT IF EXISTS chk_pago_metodo_sat;
ALTER TABLE public.pago
  ADD CONSTRAINT chk_pago_metodo_sat CHECK (metodo_pago_sat IN ('PUE', 'PPD'));

ALTER TABLE public.pago DROP CONSTRAINT IF EXISTS chk_pago_reembolso_valido;
ALTER TABLE public.pago
  ADD CONSTRAINT chk_pago_reembolso_valido CHECK (monto_reembolsado >= 0 AND monto_reembolsado <= monto);

-- Índice único parcial para impedir transacciones externas duplicadas
CREATE UNIQUE INDEX IF NOT EXISTS uq_pago_proveedor_tx_externa
  ON public.pago (proveedor_pasarela, id_transaccion_externa)
  WHERE id_transaccion_externa IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_pago_empresa_compradora ON public.pago (id_empresa_compradora);
CREATE INDEX IF NOT EXISTS idx_pago_estado ON public.pago (estado);

-- Trigger PCI-DSS: impedir que se almacenen números completos de tarjeta (PAN) o CVV
CREATE OR REPLACE FUNCTION public.fn_pago_bloquear_datos_sensibles()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.referencia ~ '(^|[^0-9])[0-9]{13,19}([^0-9]|$)' THEN
    RAISE EXCEPTION 'Prohibido almacenar números completos de tarjeta bancaria (PCI-DSS).';
  END IF;
  IF COALESCE(NEW.motivo_rechazo, '') ~* '(cvv|cvc|nip|pin_bancario)[[:space:]:=]*[0-9]{3,4}' THEN
    RAISE EXCEPTION 'Prohibido almacenar códigos de seguridad CVV/CVC o NIP bancario (PCI-DSS).';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_pago_bloquear_datos_sensibles ON public.pago;
CREATE TRIGGER trg_pago_bloquear_datos_sensibles
  BEFORE INSERT OR UPDATE ON public.pago
  FOR EACH ROW EXECUTE FUNCTION public.fn_pago_bloquear_datos_sensibles();

-- Trigger de auditoría automática de cambios de estado de pago
CREATE OR REPLACE FUNCTION public.fn_auditar_cambio_estado_pago()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO public.historial_estado_pago (
      id_pago, estado_anterior, estado_nuevo, id_usuario_cambio, motivo
    ) VALUES (
      NEW.id_pago, NULL, NEW.estado, COALESCE(NEW.id_usuario_registra, public.fn_current_usuario_id()),
      'Registro inicial de operación de pago (' || NEW.proveedor_pasarela || ').'
    );
  ELSIF NEW.estado IS DISTINCT FROM OLD.estado THEN
    INSERT INTO public.historial_estado_pago (
      id_pago, estado_anterior, estado_nuevo, id_usuario_cambio, motivo
    ) VALUES (
      NEW.id_pago, OLD.estado, NEW.estado, COALESCE(NEW.id_usuario_concilia, public.fn_current_usuario_id()),
      COALESCE(NEW.motivo_rechazo, 'Actualización de estado: ' || COALESCE(NEW.estado_pasarela_raw, NEW.estado))
    );
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_pago_auditoria_estado ON public.pago;
CREATE TRIGGER trg_pago_auditoria_estado
  AFTER INSERT OR UPDATE OF estado ON public.pago
  FOR EACH ROW EXECUTE FUNCTION public.fn_auditar_cambio_estado_pago();

-- ----------------------------------------------------------------------------
-- 2. TABLA DE NOTIFICACIONES WEBHOOK (IDEMPOTENCIA Y VALIDACIÓN DE FIRMA)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.webhook_notificacion_pago (
  id_webhook_log         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  id_evento_externo      VARCHAR(140) NOT NULL,
  clave_idempotencia     VARCHAR(220) NOT NULL UNIQUE,
  proveedor              VARCHAR(40)  NOT NULL DEFAULT 'mercado_pago',
  tipo_evento            VARCHAR(80)  NOT NULL,
  id_transaccion_externa VARCHAR(120),
  id_pago                UUID REFERENCES public.pago(id_pago) ON DELETE SET NULL,
  id_pedido              UUID REFERENCES public.pedido(id_pedido) ON DELETE SET NULL,
  firma_valida           BOOLEAN      NOT NULL DEFAULT FALSE,
  timestamp_header       BIGINT,
  resultado_validacion   VARCHAR(80)  NOT NULL,
  estado_procesamiento   VARCHAR(30)  NOT NULL DEFAULT 'recibido',
  detalle_resultado      TEXT,
  payload_resumen        JSONB,
  fecha_recepcion        TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  fecha_procesamiento    TIMESTAMPTZ,
  CONSTRAINT chk_webhook_estado_proc CHECK (
    estado_procesamiento IN ('recibido', 'procesado', 'ignorado', 'rechazado', 'error')
  )
);

COMMENT ON TABLE public.webhook_notificacion_pago IS 'Registro auditable e idempotente de notificaciones Webhook recibidas desde pasarelas de pago.';

CREATE INDEX IF NOT EXISTS idx_webhook_tx_externa ON public.webhook_notificacion_pago (id_transaccion_externa);
CREATE INDEX IF NOT EXISTS idx_webhook_fecha ON public.webhook_notificacion_pago (fecha_recepcion DESC);

ALTER TABLE public.webhook_notificacion_pago ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "webhook_select_admin" ON public.webhook_notificacion_pago;
CREATE POLICY "webhook_select_admin" ON public.webhook_notificacion_pago
  FOR SELECT TO authenticated
  USING (public.fn_is_admin());

-- ----------------------------------------------------------------------------
-- 3. TABLA FISCAL SAT: CFDI 4.0 Y COMPLEMENTO PARA RECEPCIÓN DE PAGOS 2.0
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.comprobante_fiscal_cfdi (
  id_cfdi                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  id_pedido                 UUID          NOT NULL REFERENCES public.pedido(id_pedido) ON DELETE RESTRICT,
  id_pago                   UUID          REFERENCES public.pago(id_pago) ON DELETE SET NULL,
  id_cfdi_relacionado       UUID          REFERENCES public.comprobante_fiscal_cfdi(id_cfdi) ON DELETE SET NULL,
  id_empresa_emisora        UUID          NOT NULL REFERENCES public.empresa(id_empresa) ON DELETE RESTRICT,
  id_empresa_receptora      UUID          NOT NULL REFERENCES public.empresa(id_empresa) ON DELETE RESTRICT,
  tipo_comprobante          VARCHAR(30)   NOT NULL,
  metodo_pago_sat           VARCHAR(3)    NOT NULL DEFAULT 'PUE',
  forma_pago_sat            VARCHAR(2)    NOT NULL DEFAULT '03',
  uso_cfdi                  VARCHAR(10)   NOT NULL DEFAULT 'G03',
  rfc_emisor                VARCHAR(13)   NOT NULL,
  rfc_receptor              VARCHAR(13)   NOT NULL,
  subtotal                  NUMERIC(14,2) NOT NULL,
  iva                       NUMERIC(14,2) NOT NULL DEFAULT 0.00,
  total                     NUMERIC(14,2) NOT NULL,
  moneda                    VARCHAR(3)    NOT NULL DEFAULT 'MXN',
  num_parcialidad           INTEGER,
  saldo_anterior            NUMERIC(14,2),
  importe_pagado            NUMERIC(14,2),
  saldo_insoluto            NUMERIC(14,2),
  uuid_fiscal               VARCHAR(36)   UNIQUE,
  estado_timbrado           VARCHAR(40)   NOT NULL DEFAULT 'pendiente_configuracion_pac',
  fecha_limite_complemento  DATE,
  pac_proveedor             VARCHAR(60),
  ruta_xml_storage          TEXT,
  ruta_pdf_storage          TEXT,
  observaciones             TEXT,
  created_at                TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
  updated_at                TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_cfdi_tipo CHECK (tipo_comprobante IN ('I_ingreso', 'P_complemento_pago_20', 'E_egreso')),
  CONSTRAINT chk_cfdi_metodo CHECK (metodo_pago_sat IN ('PUE', 'PPD')),
  CONSTRAINT chk_cfdi_estado CHECK (
    estado_timbrado IN ('pendiente_configuracion_pac', 'pendiente_timbrado', 'timbrado', 'cancelado', 'error_pac')
  ),
  CONSTRAINT chk_cfdi_parcialidad CHECK (
    tipo_comprobante <> 'P_complemento_pago_20' OR (num_parcialidad >= 1 AND importe_pagado > 0)
  )
);

COMMENT ON TABLE public.comprobante_fiscal_cfdi IS 'Control fiscal CFDI 4.0 y Complemento para Recepción de Pagos 2.0 (Regla 2.7.1.32 RMF). No almacena CSD ni e.firma.';

CREATE INDEX IF NOT EXISTS idx_cfdi_pedido ON public.comprobante_fiscal_cfdi (id_pedido);
CREATE INDEX IF NOT EXISTS idx_cfdi_pago ON public.comprobante_fiscal_cfdi (id_pago);

DROP TRIGGER IF EXISTS trg_cfdi_updated_at ON public.comprobante_fiscal_cfdi;
CREATE TRIGGER trg_cfdi_updated_at BEFORE UPDATE ON public.comprobante_fiscal_cfdi
  FOR EACH ROW EXECUTE FUNCTION public.fn_touch_updated_at();

ALTER TABLE public.comprobante_fiscal_cfdi ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "cfdi_select_partes_o_admin" ON public.comprobante_fiscal_cfdi;
CREATE POLICY "cfdi_select_partes_o_admin" ON public.comprobante_fiscal_cfdi
  FOR SELECT TO authenticated
  USING (
    id_empresa_emisora = public.fn_current_empresa_id()
    OR id_empresa_receptora = public.fn_current_empresa_id()
    OR public.fn_is_admin()
  );

-- ----------------------------------------------------------------------------
-- 4. RPC TRANSACCIONAL DE CONFIRMACIÓN DE PAGO DE PASARELA (SOLO SERVICE_ROLE)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_confirmar_pago_pasarela(
  p_id_pedido               UUID,
  p_proveedor_pasarela      VARCHAR(40),
  p_id_transaccion_externa  VARCHAR(120),
  p_estado_normalizado      VARCHAR(30),
  p_estado_pasarela_raw     VARCHAR(60),
  p_detalle_estado          VARCHAR(120),
  p_monto_verificado        NUMERIC(14,2),
  p_moneda_verificada       VARCHAR(3),
  p_metodo_pago             VARCHAR(40),
  p_marca_tarjeta           VARCHAR(30) DEFAULT NULL,
  p_ultimos_cuatro          VARCHAR(4)  DEFAULT NULL,
  p_requiere_3ds            BOOLEAN     DEFAULT FALSE,
  p_estado_3ds              VARCHAR(40) DEFAULT 'no_aplica',
  p_monto_reembolsado       NUMERIC(14,2) DEFAULT 0.00,
  p_entorno                 VARCHAR(20) DEFAULT 'sandbox'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_pedido      RECORD;
  v_pago        RECORD;
  v_id_pago     UUID;
  v_res         RECORD;
  v_emisor      RECORD;
  v_receptor    RECORD;
  v_forma_sat   VARCHAR(2);
  v_fecha_lim   DATE;
BEGIN
  IF auth.role() NOT IN ('service_role') AND current_user NOT IN ('postgres', 'supabase_admin') THEN
    RAISE EXCEPTION 'Operación reservada exclusivamente al backend verificado (service_role).';
  END IF;

  SELECT * INTO v_pedido FROM public.pedido WHERE id_pedido = p_id_pedido FOR UPDATE;
  IF v_pedido IS NULL THEN
    RAISE EXCEPTION 'Pedido % no encontrado.', p_id_pedido;
  END IF;

  IF upper(COALESCE(p_moneda_verificada, '')) <> 'MXN' THEN
    RAISE EXCEPTION 'Moneda inválida (%). El pedido requiere MXN.', p_moneda_verificada;
  END IF;

  IF round(p_monto_verificado, 2) <> round(v_pedido.total, 2) THEN
    RAISE EXCEPTION 'Importe inconsistente: pasarela reportó % pero el pedido requiere %.', p_monto_verificado, v_pedido.total;
  END IF;

  -- Buscar pago existente por id_transaccion_externa o pendiente del mismo pedido
  SELECT * INTO v_pago
  FROM public.pago
  WHERE (proveedor_pasarela = p_proveedor_pasarela AND id_transaccion_externa = p_id_transaccion_externa)
     OR (id_pedido = p_id_pedido AND proveedor_pasarela = p_proveedor_pasarela AND id_transaccion_externa IS NULL AND estado IN ('pendiente', 'en_procesamiento', 'requiere_autenticacion'))
  ORDER BY fecha_pago DESC
  LIMIT 1
  FOR UPDATE;

  IF v_pago IS NOT NULL THEN
    -- Evitar retroceder un pago ya confirmado a pendiente/en_procesamiento por webhooks desordenados
    IF v_pago.estado = 'confirmado' AND p_estado_normalizado IN ('pendiente', 'en_procesamiento', 'requiere_autenticacion', 'autorizado') THEN
      RETURN jsonb_build_object('ok', true, 'id_pago', v_pago.id_pago, 'estado', v_pago.estado, 'sin_cambios', true);
    END IF;

    UPDATE public.pago
    SET id_transaccion_externa  = p_id_transaccion_externa,
        metodo_pago             = p_metodo_pago,
        estado                  = p_estado_normalizado,
        estado_pasarela_raw     = p_estado_pasarela_raw,
        detalle_estado_pasarela = p_detalle_estado,
        marca_tarjeta           = COALESCE(p_marca_tarjeta, marca_tarjeta),
        ultimos_cuatro          = COALESCE(p_ultimos_cuatro, ultimos_cuatro),
        requiere_3ds            = p_requiere_3ds,
        estado_3ds              = COALESCE(p_estado_3ds, estado_3ds),
        monto_reembolsado       = GREATEST(COALESCE(p_monto_reembolsado, 0), monto_reembolsado),
        entorno_pasarela        = p_entorno,
        verificado_en_api       = TRUE,
        fecha_confirmacion      = CASE WHEN p_estado_normalizado = 'confirmado' THEN COALESCE(fecha_confirmacion, NOW()) ELSE fecha_confirmacion END,
        fecha_conciliacion      = CASE WHEN p_estado_normalizado = 'confirmado' THEN COALESCE(fecha_conciliacion, NOW()) ELSE fecha_conciliacion END
    WHERE id_pago = v_pago.id_pago
    RETURNING id_pago INTO v_id_pago;
  ELSE
    INSERT INTO public.pago (
      id_pedido, id_empresa_compradora, id_usuario_registra,
      metodo_pago, proveedor_pasarela, id_transaccion_externa,
      monto, moneda, referencia, estado,
      estado_pasarela_raw, detalle_estado_pasarela,
      marca_tarjeta, ultimos_cuatro, requiere_3ds, estado_3ds,
      monto_reembolsado, entorno_pasarela, verificado_en_api,
      fecha_confirmacion, fecha_conciliacion
    ) VALUES (
      v_pedido.id_pedido, v_pedido.id_empresa_compradora, v_pedido.id_usuario_comprador,
      p_metodo_pago, p_proveedor_pasarela, p_id_transaccion_externa,
      p_monto_verificado, 'MXN', 'MP-' || p_id_transaccion_externa, p_estado_normalizado,
      p_estado_pasarela_raw, p_detalle_estado,
      p_marca_tarjeta, p_ultimos_cuatro, p_requiere_3ds, COALESCE(p_estado_3ds, 'no_aplica'),
      COALESCE(p_monto_reembolsado, 0), p_entorno, TRUE,
      CASE WHEN p_estado_normalizado = 'confirmado' THEN NOW() ELSE NULL END,
      CASE WHEN p_estado_normalizado = 'confirmado' THEN NOW() ELSE NULL END
    ) RETURNING id_pago INTO v_id_pago;
  END IF;

  -- SOLO cuando el estado definitivo es 'confirmado' (capturado/liquidado) se marca el pedido como pagado
  IF p_estado_normalizado = 'confirmado' AND v_pedido.estado = 'pendiente_pago' THEN
    FOR v_res IN
      SELECT * FROM public.reserva_inventario
      WHERE id_pedido = v_pedido.id_pedido AND estado = 'activa'
      FOR UPDATE
    LOOP
      UPDATE public.inventario
      SET existencias_reservadas = GREATEST(0, existencias_reservadas - v_res.cantidad_reservada)
      WHERE id_producto = v_res.id_producto;

      UPDATE public.reserva_inventario
      SET estado = 'confirmada', updated_at = NOW()
      WHERE id_reserva = v_res.id_reserva;
    END LOOP;

    UPDATE public.pedido SET estado = 'pagado' WHERE id_pedido = v_pedido.id_pedido;

    -- Notificar a comprador y proveedor
    INSERT INTO public.notificacion (id_usuario, tipo_evento, titulo, contenido, referencia_tipo, referencia_id)
    SELECT u.id_usuario, 'pago_confirmado',
           'Pago verificado por pasarela (' || v_pedido.folio || ')',
           'El pago de $' || v_pedido.total || ' MXN fue verificado criptográficamente y confirmado vía API oficial.',
           'pedido', v_pedido.id_pedido
    FROM public.usuario u
    WHERE u.id_empresa IN (v_pedido.id_empresa_compradora, v_pedido.id_empresa_proveedora)
      AND u.estado = 'activo';

    -- Crear registro fiscal CFDI pendiente de timbrado PAC (sin simular UUID)
    IF NOT EXISTS (SELECT 1 FROM public.comprobante_fiscal_cfdi WHERE id_pago = v_id_pago) THEN
      SELECT rfc INTO v_emisor FROM public.empresa WHERE id_empresa = v_pedido.id_empresa_proveedora;
      SELECT rfc INTO v_receptor FROM public.empresa WHERE id_empresa = v_pedido.id_empresa_compradora;
      v_forma_sat := CASE p_metodo_pago
        WHEN 'tarjeta_credito' THEN '04'
        WHEN 'tarjeta_debito' THEN '28'
        ELSE '03'
      END;
      -- Regla 2.7.1.32 RMF: 5.º día natural del mes siguiente si fuera PPD
      v_fecha_lim := (date_trunc('month', NOW()) + INTERVAL '1 month' + INTERVAL '4 days')::DATE;

      INSERT INTO public.comprobante_fiscal_cfdi (
        id_pedido, id_pago, id_empresa_emisora, id_empresa_receptora,
        tipo_comprobante, metodo_pago_sat, forma_pago_sat, uso_cfdi,
        rfc_emisor, rfc_receptor, subtotal, iva, total, moneda,
        estado_timbrado, fecha_limite_complemento, observaciones
      ) VALUES (
        v_pedido.id_pedido, v_id_pago, v_pedido.id_empresa_proveedora, v_pedido.id_empresa_compradora,
        'I_ingreso', COALESCE(v_pago.metodo_pago_sat, 'PUE'), v_forma_sat,
        COALESCE(v_pedido.datos_fiscales_snapshot->>'uso_cfdi', 'G03'),
        v_emisor.rfc, v_receptor.rfc, v_pedido.subtotal, v_pedido.iva, v_pedido.total, 'MXN',
        'pendiente_configuracion_pac',
        CASE WHEN COALESCE(v_pago.metodo_pago_sat, 'PUE') = 'PPD' THEN v_fecha_lim ELSE NULL END,
        'Borrador fiscal listo para sellado con CSD del emisor y timbrado ante PAC autorizado del SAT.'
      );
    END IF;
  ELSIF p_estado_normalizado IN ('reembolsado') AND v_pedido.estado IN ('pagado', 'en_devolucion') THEN
    UPDATE public.pedido SET estado = 'reembolsado' WHERE id_pedido = v_pedido.id_pedido;
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'id_pago', v_id_pago,
    'id_pedido', v_pedido.id_pedido,
    'estado_pago', p_estado_normalizado,
    'pedido_pagado', (p_estado_normalizado = 'confirmado')
  );
END;
$$;

REVOKE ALL ON FUNCTION public.fn_confirmar_pago_pasarela(
  UUID, VARCHAR, VARCHAR, VARCHAR, VARCHAR, VARCHAR, NUMERIC, VARCHAR, VARCHAR, VARCHAR, VARCHAR, BOOLEAN, VARCHAR, NUMERIC, VARCHAR
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_confirmar_pago_pasarela(
  UUID, VARCHAR, VARCHAR, VARCHAR, VARCHAR, VARCHAR, NUMERIC, VARCHAR, VARCHAR, VARCHAR, VARCHAR, BOOLEAN, VARCHAR, NUMERIC, VARCHAR
) TO service_role;

-- ----------------------------------------------------------------------------
-- 5. RPC ATÓMICA DE VERIFICACIÓN DE PROVEEDORES (CORRECCIÓN BUG ADMIN M10)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_admin_resolver_verificacion_proveedor(
  p_id_empresa   UUID,
  p_nuevo_estado VARCHAR(30),
  p_motivo       TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_admin_id UUID := public.fn_current_usuario_id();
  v_emp      RECORD;
  v_motivo   TEXT;
BEGIN
  IF NOT public.fn_is_admin() THEN
    RAISE EXCEPTION 'Solo un administrador autorizado puede resolver la verificación de proveedores.';
  END IF;

  IF p_nuevo_estado NOT IN ('verificado', 'rechazado', 'pendiente') THEN
    RAISE EXCEPTION 'Estado de verificación inválido (%). Use verificado, rechazado o pendiente.', p_nuevo_estado;
  END IF;

  IF p_nuevo_estado = 'rechazado' AND (p_motivo IS NULL OR length(trim(p_motivo)) < 5) THEN
    RAISE EXCEPTION 'Es obligatorio proporcionar un motivo detallado al rechazar un proveedor.';
  END IF;

  SELECT * INTO v_emp FROM public.empresa WHERE id_empresa = p_id_empresa FOR UPDATE;
  IF v_emp IS NULL THEN
    RAISE EXCEPTION 'Empresa proveedora no encontrada.';
  END IF;

  v_motivo := COALESCE(NULLIF(trim(p_motivo), ''), 'Verificación administrativa completada.');

  UPDATE public.empresa
  SET estado_verificacion = p_nuevo_estado,
      motivo_rechazo      = CASE WHEN p_nuevo_estado = 'rechazado' THEN v_motivo ELSE NULL END,
      verificada_en       = CASE WHEN p_nuevo_estado = 'verificado' THEN NOW() ELSE NULL END,
      es_proveedor        = TRUE,
      updated_at          = NOW()
  WHERE id_empresa = p_id_empresa
  RETURNING * INTO v_emp;

  -- Actualizar estado de revisión de documentos de verificación adjuntos
  UPDATE public.documento_comercial
  SET estado_revision = CASE
        WHEN p_nuevo_estado = 'verificado' THEN 'aprobado'
        WHEN p_nuevo_estado = 'rechazado' THEN 'rechazado'
        ELSE 'pendiente'
      END
  WHERE id_empresa = p_id_empresa
    AND tipo_documento = 'verificacion_proveedor';

  -- Registrar en bitácora administrativa inmutable
  IF v_admin_id IS NOT NULL THEN
    INSERT INTO public.bitacora_admin (
      id_usuario_admin, accion, entidad_afectada, id_registro_afectado, motivo, detalles
    ) VALUES (
      v_admin_id,
      CASE p_nuevo_estado
        WHEN 'verificado' THEN 'aprobar_proveedor'
        WHEN 'rechazado' THEN 'rechazar_proveedor'
        ELSE 'reabrir_verificacion_proveedor'
      END,
      'empresa',
      p_id_empresa::TEXT,
      v_motivo,
      jsonb_build_object(
        'nombre_comercial', v_emp.nombre_comercial,
        'rfc', v_emp.rfc,
        'estado_verificacion', p_nuevo_estado
      )
    );
  END IF;

  -- Notificar a los usuarios de la empresa proveedora
  INSERT INTO public.notificacion (id_usuario, tipo_evento, titulo, contenido, referencia_tipo, referencia_id)
  SELECT u.id_usuario,
         CASE p_nuevo_estado WHEN 'verificado' THEN 'proveedor_verificado' ELSE 'proveedor_rechazado' END,
         CASE p_nuevo_estado
           WHEN 'verificado' THEN 'Empresa verificada como proveedor en Trimexi.com'
           WHEN 'rechazado' THEN 'Verificación de proveedor rechazada'
           ELSE 'Verificación de proveedor puesta nuevamente en revisión'
         END,
         CASE p_nuevo_estado
           WHEN 'verificado' THEN 'Tu empresa ' || v_emp.nombre_comercial || ' ya está verificada para publicar productos y responder cotizaciones.'
           WHEN 'rechazado' THEN 'Tu solicitud fue rechazada. Motivo: ' || v_motivo
           ELSE 'Tu expediente de verificación fue reabierto para revisión.'
         END,
         'empresa',
         p_id_empresa
  FROM public.usuario u
  WHERE u.id_empresa = p_id_empresa AND u.estado = 'activo';

  RETURN jsonb_build_object(
    'ok', true,
    'id_empresa', v_emp.id_empresa,
    'nombre_comercial', v_emp.nombre_comercial,
    'estado_verificacion', v_emp.estado_verificacion,
    'verificada_en', v_emp.verificada_en,
    'motivo_rechazo', v_emp.motivo_rechazo
  );
END;
$$;

REVOKE ALL ON FUNCTION public.fn_admin_resolver_verificacion_proveedor(UUID, VARCHAR, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_admin_resolver_verificacion_proveedor(UUID, VARCHAR, TEXT) TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 6. AUTORIZACIÓN COMERCIAL DE COMPRA MEDIANTE CÓDIGO OTP (UN SOLO USO)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.autorizacion_compra_otp (
  id_autorizacion        UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  id_pedido              UUID          NOT NULL REFERENCES public.pedido(id_pedido) ON DELETE CASCADE,
  id_usuario             UUID          NOT NULL REFERENCES public.usuario(id_usuario) ON DELETE CASCADE,
  id_empresa             UUID          NOT NULL REFERENCES public.empresa(id_empresa) ON DELETE CASCADE,
  monto_autorizado       NUMERIC(14,2) NOT NULL CHECK (monto_autorizado > 0),
  canal_envio            VARCHAR(20)   NOT NULL DEFAULT 'correo',
  destino_enmascarado    VARCHAR(120)  NOT NULL,
  codigo_hash_sha256     VARCHAR(64)   NOT NULL,
  salt_hex               VARCHAR(32)   NOT NULL,
  intentos               INTEGER       NOT NULL DEFAULT 0,
  max_intentos           INTEGER       NOT NULL DEFAULT 5,
  usado                  BOOLEAN       NOT NULL DEFAULT FALSE,
  autorizado_en          TIMESTAMPTZ,
  expira_en              TIMESTAMPTZ   NOT NULL,
  ultimo_reenvio_en      TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
  created_at             TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_otp_canal CHECK (canal_envio IN ('correo', 'telefono', 'app_autenticadora')),
  CONSTRAINT chk_otp_intentos CHECK (intentos >= 0 AND intentos <= max_intentos)
);

COMMENT ON TABLE public.autorizacion_compra_otp IS 'Códigos OTP de autorización comercial (hash SHA-256, vigencia 10 min, 1 solo uso, máx. 5 intentos, vinculado a pedido e importe).';

CREATE INDEX IF NOT EXISTS idx_otp_pedido_usuario ON public.autorizacion_compra_otp (id_pedido, id_usuario, created_at DESC);

ALTER TABLE public.autorizacion_compra_otp ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "otp_select_propio_o_admin" ON public.autorizacion_compra_otp;
CREATE POLICY "otp_select_propio_o_admin" ON public.autorizacion_compra_otp
  FOR SELECT TO authenticated
  USING (
    id_usuario = public.fn_current_usuario_id()
    OR public.fn_is_admin()
  );
