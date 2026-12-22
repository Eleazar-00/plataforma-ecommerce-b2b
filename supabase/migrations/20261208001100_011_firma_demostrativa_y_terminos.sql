-- ============================================================================
-- MIGRACIÓN 011: FIRMA ELECTRÓNICA DEMOSTRATIVA, CONTRATOS PDF INMUTABLES
--                Y SISTEMA VERSIONADO DE TÉRMINOS Y CONDICIONES B2B
-- ============================================================================
-- NOTA ACADÉMICA:
--   - La firma electrónica es una SIMULACIÓN ACADÉMICA DEMOSTRATIVA mediante
--     ECDSA P-256 + SHA-256. No está conectada al SAT ni valida e.firma real.
--   - Conserva el principio de inmutabilidad documental (bytes PDF + SHA-256),
--     separación estricta entre aceptación general, aceptación comercial y pago,
--     y políticas RLS de mínimo privilegio.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. POLÍTICA CONTRACTUAL Y DATOS LEGALES CONFIGURABLES DE LA PLATAFORMA
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.politica_contractual_plataforma (
  id_politica                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  monto_minimo_contrato        NUMERIC(14,2) NOT NULL DEFAULT 50000.00 CHECK (monto_minimo_contrato >= 0),
  requiere_doble_firma         BOOLEAN       NOT NULL DEFAULT TRUE,
  moneda                       VARCHAR(3)    NOT NULL DEFAULT 'MXN' CHECK (moneda IN ('MXN', 'USD')),
  vigencia_dias_contrato       INTEGER       NOT NULL DEFAULT 30 CHECK (vigencia_dias_contrato > 0),
  nombre_comercial_plataforma  VARCHAR(160)  NOT NULL DEFAULT 'Trimexi.com',
  razon_social_plataforma      VARCHAR(200),
  rfc_plataforma               VARCHAR(13),
  domicilio_plataforma         TEXT,
  correo_soporte               VARCHAR(120)  NOT NULL DEFAULT 'soporte@trimexi.com',
  telefono_soporte             VARCHAR(20),
  jurisdiccion                 TEXT          NOT NULL DEFAULT 'Leyes mercantiles federales de los Estados Unidos Mexicanos (ciudad específica pendiente de configuración administrativa)',
  updated_by                   UUID REFERENCES public.usuario(id_usuario) ON DELETE SET NULL,
  updated_at                   TIMESTAMPTZ   NOT NULL DEFAULT NOW()
);

INSERT INTO public.politica_contractual_plataforma (
  id_politica, monto_minimo_contrato, requiere_doble_firma, moneda, vigencia_dias_contrato,
  nombre_comercial_plataforma, correo_soporte
)
VALUES (
  '11111111-1111-4111-8111-111111111111',
  50000.00,
  TRUE,
  'MXN',
  30,
  'Trimexi.com',
  'soporte@trimexi.com'
)
ON CONFLICT (id_politica) DO NOTHING;

ALTER TABLE public.politica_contractual_plataforma ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "politica_contractual_select_todos" ON public.politica_contractual_plataforma;
CREATE POLICY "politica_contractual_select_todos" ON public.politica_contractual_plataforma
  FOR SELECT TO anon, authenticated
  USING (TRUE);

DROP POLICY IF EXISTS "politica_contractual_update_admin" ON public.politica_contractual_plataforma;
CREATE POLICY "politica_contractual_update_admin" ON public.politica_contractual_plataforma
  FOR UPDATE TO authenticated
  USING (public.fn_is_admin())
  WITH CHECK (public.fn_is_admin());

-- ----------------------------------------------------------------------------
-- 2. TÉRMINOS Y CONDICIONES VERSIONADOS
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.terminos_condiciones (
  id_termino           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  titulo               VARCHAR(200) NOT NULL,
  version              VARCHAR(30)  NOT NULL,
  tipo_documento       VARCHAR(40)  NOT NULL DEFAULT 'terminos_generales',
  contenido            TEXT         NOT NULL,
  descripcion_cambios  TEXT,
  hash_documento       VARCHAR(64)  NOT NULL,
  fecha_publicacion    TIMESTAMPTZ,
  fecha_vigencia       TIMESTAMPTZ,
  estado               VARCHAR(20)  NOT NULL DEFAULT 'borrador',
  creado_por           UUID REFERENCES public.usuario(id_usuario) ON DELETE SET NULL,
  created_at           TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  updated_at           TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_terminos_tipo_version UNIQUE (tipo_documento, version),
  CONSTRAINT chk_terminos_tipo CHECK (tipo_documento IN ('terminos_generales', 'condiciones_comerciales')),
  CONSTRAINT chk_terminos_estado CHECK (estado IN ('borrador', 'publicado', 'vigente', 'sustituido'))
);

CREATE INDEX IF NOT EXISTS idx_terminos_tipo_estado ON public.terminos_condiciones (tipo_documento, estado);

-- Impedir editar términos que ya fueron publicados o sustituidos
CREATE OR REPLACE FUNCTION public.fn_terminos_proteger_publicados()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD.estado IN ('publicado', 'vigente', 'sustituido') THEN
    IF NEW.estado = 'sustituido' AND OLD.estado IN ('vigente', 'publicado')
       AND NEW.titulo IS NOT DISTINCT FROM OLD.titulo
       AND NEW.version IS NOT DISTINCT FROM OLD.version
       AND NEW.contenido IS NOT DISTINCT FROM OLD.contenido
       AND NEW.hash_documento IS NOT DISTINCT FROM OLD.hash_documento THEN
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'No se permite editar una versión de términos ya publicada o vigente. Crea una nueva versión.';
  END IF;
  NEW.updated_at := NOW();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_terminos_proteger_publicados ON public.terminos_condiciones;
CREATE TRIGGER trg_terminos_proteger_publicados
  BEFORE UPDATE ON public.terminos_condiciones
  FOR EACH ROW EXECUTE FUNCTION public.fn_terminos_proteger_publicados();

ALTER TABLE public.terminos_condiciones ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "terminos_select_publico_o_admin" ON public.terminos_condiciones;
CREATE POLICY "terminos_select_publico_o_admin" ON public.terminos_condiciones
  FOR SELECT TO anon, authenticated
  USING (estado IN ('vigente', 'publicado', 'sustituido') OR public.fn_is_admin());

DROP POLICY IF EXISTS "terminos_manage_admin" ON public.terminos_condiciones;
CREATE POLICY "terminos_manage_admin" ON public.terminos_condiciones
  FOR ALL TO authenticated
  USING (public.fn_is_admin())
  WITH CHECK (public.fn_is_admin());

-- ----------------------------------------------------------------------------
-- 3. EVIDENCIA DE ACEPTACIONES DE TÉRMINOS (REGISTRO, ACTUALIZACIÓN Y COMERCIAL)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.aceptaciones_terminos (
  id_aceptacion          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  id_usuario             UUID         NOT NULL REFERENCES public.usuario(id_usuario) ON DELETE RESTRICT,
  id_empresa             UUID         REFERENCES public.empresa(id_empresa) ON DELETE RESTRICT,
  rol_usuario            VARCHAR(40)  NOT NULL,
  id_termino             UUID         REFERENCES public.terminos_condiciones(id_termino) ON DELETE RESTRICT,
  id_pedido              UUID         REFERENCES public.pedido(id_pedido) ON DELETE RESTRICT,
  tipo_aceptacion        VARCHAR(40)  NOT NULL,
  version_aceptada       VARCHAR(30)  NOT NULL,
  hash_aceptado          VARCHAR(64)  NOT NULL,
  hash_operacion_pedido  VARCHAR(64),
  texto_declaracion      TEXT         NOT NULL,
  app_version            VARCHAR(30)  NOT NULL DEFAULT 'trimexi-b2b-v1.0',
  evento_id              VARCHAR(80)  NOT NULL,
  estado_aceptacion      VARCHAR(20)  NOT NULL DEFAULT 'aceptado',
  fecha_aceptacion       TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_aceptacion_tipo CHECK (tipo_aceptacion IN ('registro', 'actualizacion_terminos', 'comercial_pedido')),
  CONSTRAINT chk_aceptacion_estado CHECK (estado_aceptacion IN ('aceptado', 'invalidado'))
);

CREATE INDEX IF NOT EXISTS idx_aceptaciones_usuario ON public.aceptaciones_terminos (id_usuario, tipo_aceptacion, fecha_aceptacion DESC);
CREATE INDEX IF NOT EXISTS idx_aceptaciones_pedido ON public.aceptaciones_terminos (id_pedido, estado_aceptacion);

-- Conservar evidencia inmutable (solo se permite marcar como invalidado si cambia un pedido)
CREATE OR REPLACE FUNCTION public.fn_aceptacion_inmutable()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'La evidencia de aceptación de términos es inmutable y no puede eliminarse.';
  END IF;
  IF OLD.estado_aceptacion = 'aceptado' AND NEW.estado_aceptacion = 'invalidado'
     AND NEW.id_usuario = OLD.id_usuario
     AND NEW.version_aceptada = OLD.version_aceptada
     AND NEW.hash_aceptado = OLD.hash_aceptado THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'No se permite alterar retroactivamente la evidencia histórica de aceptación.';
END;
$$;

DROP TRIGGER IF EXISTS trg_aceptacion_inmutable ON public.aceptaciones_terminos;
CREATE TRIGGER trg_aceptacion_inmutable
  BEFORE UPDATE OR DELETE ON public.aceptaciones_terminos
  FOR EACH ROW EXECUTE FUNCTION public.fn_aceptacion_inmutable();

ALTER TABLE public.aceptaciones_terminos ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "aceptaciones_select_propia_o_admin" ON public.aceptaciones_terminos;
CREATE POLICY "aceptaciones_select_propia_o_admin" ON public.aceptaciones_terminos
  FOR SELECT TO authenticated
  USING (
    id_usuario = public.fn_current_usuario_id()
    OR id_empresa = public.fn_current_empresa_id()
    OR public.fn_is_admin()
  );

DROP POLICY IF EXISTS "aceptaciones_insert_autenticado" ON public.aceptaciones_terminos;
CREATE POLICY "aceptaciones_insert_autenticado" ON public.aceptaciones_terminos
  FOR INSERT TO authenticated
  WITH CHECK (id_usuario = public.fn_current_usuario_id() OR public.fn_is_admin());

DROP POLICY IF EXISTS "aceptaciones_update_invalidar_propia" ON public.aceptaciones_terminos;
CREATE POLICY "aceptaciones_update_invalidar_propia" ON public.aceptaciones_terminos
  FOR UPDATE TO authenticated
  USING (id_usuario = public.fn_current_usuario_id() OR id_empresa = public.fn_current_empresa_id() OR public.fn_is_admin())
  WITH CHECK (estado_aceptacion = 'invalidado');

-- ----------------------------------------------------------------------------
-- 4. CONTRATOS DE COMPRAVENTA CONGELADOS POR VERSIÓN
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.contratos (
  id_contrato               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  id_pedido                 UUID         NOT NULL REFERENCES public.pedido(id_pedido) ON DELETE RESTRICT,
  folio_contrato            VARCHAR(50)  NOT NULL UNIQUE,
  version                   INTEGER      NOT NULL DEFAULT 1 CHECK (version >= 1),
  contrato_anterior_id      UUID         REFERENCES public.contratos(id_contrato) ON DELETE RESTRICT,
  ruta_documento            TEXT,
  pdf_base64                TEXT         NOT NULL,
  snapshot_datos            JSONB        NOT NULL,
  hash_documento            VARCHAR(64)  NOT NULL,
  requiere_firma_comprador  BOOLEAN      NOT NULL DEFAULT TRUE,
  requiere_firma_vendedor   BOOLEAN      NOT NULL DEFAULT TRUE,
  estado                    VARCHAR(40)  NOT NULL DEFAULT 'pendiente_firma_comprador',
  motivo_cierre             TEXT,
  fecha_generacion          TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  updated_at                TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_contrato_pedido_version UNIQUE (id_pedido, version),
  CONSTRAINT chk_contrato_estado CHECK (
    estado IN (
      'pendiente_generacion',
      'pendiente_firma_comprador',
      'firmado_comprador',
      'pendiente_firma_vendedor',
      'firmado_ambas_partes',
      'firma_en_verificacion',
      'firma_validada_demostrativo',
      'firma_no_valida',
      'contrato_rechazado',
      'contrato_cancelado',
      'sustituido_nueva_version'
    )
  )
);

CREATE INDEX IF NOT EXISTS idx_contratos_pedido ON public.contratos (id_pedido, version DESC);

CREATE OR REPLACE FUNCTION public.fn_contrato_proteger_bytes_congelados()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Los contratos generados son registros históricos y no pueden eliminarse.';
  END IF;
  IF NEW.pdf_base64 IS DISTINCT FROM OLD.pdf_base64
     OR NEW.hash_documento IS DISTINCT FROM OLD.hash_documento
     OR NEW.snapshot_datos IS DISTINCT FROM OLD.snapshot_datos
     OR NEW.version IS DISTINCT FROM OLD.version
     OR NEW.id_pedido IS DISTINCT FROM OLD.id_pedido
     OR NEW.folio_contrato IS DISTINCT FROM OLD.folio_contrato THEN
    RAISE EXCEPTION 'Los bytes, huella SHA-256 y condiciones del contrato están congelados. Genere una nueva versión si hubo cambios.';
  END IF;
  IF OLD.estado IN ('contrato_cancelado', 'contrato_rechazado', 'sustituido_nueva_version')
     AND NEW.estado IS DISTINCT FROM OLD.estado THEN
    RAISE EXCEPTION 'Un contrato en estado terminal (%) no puede cambiar de estado.', OLD.estado;
  END IF;
  NEW.updated_at := NOW();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_contrato_proteger_bytes_congelados ON public.contratos;
CREATE TRIGGER trg_contrato_proteger_bytes_congelados
  BEFORE UPDATE OR DELETE ON public.contratos
  FOR EACH ROW EXECUTE FUNCTION public.fn_contrato_proteger_bytes_congelados();

ALTER TABLE public.contratos ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "contratos_select_partes_o_admin" ON public.contratos;
CREATE POLICY "contratos_select_partes_o_admin" ON public.contratos
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.pedido p
      WHERE p.id_pedido = contratos.id_pedido
        AND (p.id_empresa_compradora = public.fn_current_empresa_id() OR p.id_empresa_proveedora = public.fn_current_empresa_id())
    )
    OR public.fn_is_admin()
  );

DROP POLICY IF EXISTS "contratos_insert_partes_o_admin" ON public.contratos;
CREATE POLICY "contratos_insert_partes_o_admin" ON public.contratos
  FOR INSERT TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.pedido p
      WHERE p.id_pedido = contratos.id_pedido
        AND (p.id_empresa_compradora = public.fn_current_empresa_id() OR p.id_empresa_proveedora = public.fn_current_empresa_id())
    )
    OR public.fn_is_admin()
  );

DROP POLICY IF EXISTS "contratos_update_partes_o_admin" ON public.contratos;
CREATE POLICY "contratos_update_partes_o_admin" ON public.contratos
  FOR UPDATE TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.pedido p
      WHERE p.id_pedido = contratos.id_pedido
        AND (p.id_empresa_compradora = public.fn_current_empresa_id() OR p.id_empresa_proveedora = public.fn_current_empresa_id())
    )
    OR public.fn_is_admin()
  );

-- ----------------------------------------------------------------------------
-- 5. FIRMAS DEMOSTRATIVAS DETACHED (ECDSA P-256 + SHA-256)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.firmas_demostrativas (
  id_firma               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  id_contrato            UUID         NOT NULL REFERENCES public.contratos(id_contrato) ON DELETE RESTRICT,
  id_pedido              UUID         NOT NULL REFERENCES public.pedido(id_pedido) ON DELETE RESTRICT,
  version_contrato       INTEGER      NOT NULL,
  id_usuario             UUID         NOT NULL REFERENCES public.usuario(id_usuario) ON DELETE RESTRICT,
  id_empresa             UUID         NOT NULL REFERENCES public.empresa(id_empresa) ON DELETE RESTRICT,
  tipo_firmante          VARCHAR(20)  NOT NULL CHECK (tipo_firmante IN ('comprador', 'vendedor')),
  nombre_firmante        VARCHAR(160) NOT NULL,
  rfc_firmante           VARCHAR(13)  NOT NULL,
  certificado_demo_id    VARCHAR(80)  NOT NULL,
  hash_documento         VARCHAR(64)  NOT NULL,
  algoritmo              VARCHAR(40)  NOT NULL DEFAULT 'ECDSA-P256-SHA256-DEMO',
  firma_digital          TEXT         NOT NULL,
  llave_publica          TEXT         NOT NULL,
  resultado_verificacion BOOLEAN      NOT NULL,
  evento_id              VARCHAR(80)  NOT NULL,
  modo_demostrativo      BOOLEAN      NOT NULL DEFAULT TRUE CHECK (modo_demostrativo = TRUE),
  fecha_firma            TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_firma_contrato_parte UNIQUE (id_contrato, tipo_firmante)
);

CREATE INDEX IF NOT EXISTS idx_firmas_demo_contrato ON public.firmas_demostrativas (id_contrato, fecha_firma DESC);

CREATE OR REPLACE FUNCTION public.fn_firma_demo_inmutable()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'Las evidencias de firma demostrativa son inmutables y no admiten UPDATE ni DELETE.';
END;
$$;

DROP TRIGGER IF EXISTS trg_firma_demo_inmutable ON public.firmas_demostrativas;
CREATE TRIGGER trg_firma_demo_inmutable
  BEFORE UPDATE OR DELETE ON public.firmas_demostrativas
  FOR EACH ROW EXECUTE FUNCTION public.fn_firma_demo_inmutable();

ALTER TABLE public.firmas_demostrativas ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "firmas_demo_select_partes_o_admin" ON public.firmas_demostrativas;
CREATE POLICY "firmas_demo_select_partes_o_admin" ON public.firmas_demostrativas
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.pedido p
      WHERE p.id_pedido = firmas_demostrativas.id_pedido
        AND (p.id_empresa_compradora = public.fn_current_empresa_id() OR p.id_empresa_proveedora = public.fn_current_empresa_id())
    )
    OR public.fn_is_admin()
  );

DROP POLICY IF EXISTS "firmas_demo_insert_parte_verificada" ON public.firmas_demostrativas;
CREATE POLICY "firmas_demo_insert_parte_verificada" ON public.firmas_demostrativas
  FOR INSERT TO authenticated
  WITH CHECK (
    id_usuario = public.fn_current_usuario_id()
    AND id_empresa = public.fn_current_empresa_id()
    AND EXISTS (
      SELECT 1 FROM public.contratos c
      JOIN public.pedido p ON p.id_pedido = c.id_pedido
      WHERE c.id_contrato = firmas_demostrativas.id_contrato
        AND c.hash_documento = firmas_demostrativas.hash_documento
        AND c.estado NOT IN ('sustituido_nueva_version', 'contrato_cancelado', 'contrato_rechazado')
        AND (
          (firmas_demostrativas.tipo_firmante = 'comprador' AND p.id_empresa_compradora = public.fn_current_empresa_id())
          OR (firmas_demostrativas.tipo_firmante = 'vendedor' AND p.id_empresa_proveedora = public.fn_current_empresa_id())
        )
    )
  );

-- ----------------------------------------------------------------------------
-- 6. HISTORIAL INMUTABLE DE EVENTOS CONTRACTUALES
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.historial_contratos (
  id_evento            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  id_contrato          UUID        NOT NULL REFERENCES public.contratos(id_contrato) ON DELETE RESTRICT,
  usuario_responsable  UUID        REFERENCES public.usuario(id_usuario) ON DELETE RESTRICT,
  estado_anterior      VARCHAR(40),
  estado_nuevo         VARCHAR(40) NOT NULL,
  descripcion          TEXT        NOT NULL,
  fecha_evento         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_historial_contratos_id ON public.historial_contratos (id_contrato, fecha_evento ASC);

DROP TRIGGER IF EXISTS trg_historial_contrato_inmutable ON public.historial_contratos;
CREATE TRIGGER trg_historial_contrato_inmutable
  BEFORE UPDATE OR DELETE ON public.historial_contratos
  FOR EACH ROW EXECUTE FUNCTION public.fn_firma_demo_inmutable();

ALTER TABLE public.historial_contratos ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "historial_contratos_select_partes_o_admin" ON public.historial_contratos;
CREATE POLICY "historial_contratos_select_partes_o_admin" ON public.historial_contratos
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.contratos c
      JOIN public.pedido p ON p.id_pedido = c.id_pedido
      WHERE c.id_contrato = historial_contratos.id_contrato
        AND (p.id_empresa_compradora = public.fn_current_empresa_id() OR p.id_empresa_proveedora = public.fn_current_empresa_id())
    )
    OR public.fn_is_admin()
  );

DROP POLICY IF EXISTS "historial_contratos_insert_partes" ON public.historial_contratos;
CREATE POLICY "historial_contratos_insert_partes" ON public.historial_contratos
  FOR INSERT TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.contratos c
      JOIN public.pedido p ON p.id_pedido = c.id_pedido
      WHERE c.id_contrato = historial_contratos.id_contrato
        AND (p.id_empresa_compradora = public.fn_current_empresa_id() OR p.id_empresa_proveedora = public.fn_current_empresa_id())
    )
    OR public.fn_is_admin()
  );

-- ----------------------------------------------------------------------------
-- 7. RPCs DE EVALUACIÓN DE POLÍTICA CONTRACTUAL, TÉRMINOS Y NOTIFICACIÓN ENVÍO
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_evaluar_requisito_contrato(p_id_pedido UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_pedido   RECORD;
  v_politica RECORD;
  v_contrato RECORD;
  v_req      BOOLEAN := FALSE;
  v_f_comp   BOOLEAN := FALSE;
  v_f_vend   BOOLEAN := FALSE;
  v_acep     BOOLEAN := FALSE;
BEGIN
  SELECT * INTO v_pedido FROM public.pedido WHERE id_pedido = p_id_pedido;
  IF v_pedido IS NULL THEN
    RAISE EXCEPTION 'Pedido no encontrado.';
  END IF;

  IF NOT public.fn_is_admin()
     AND v_pedido.id_empresa_compradora <> public.fn_current_empresa_id()
     AND v_pedido.id_empresa_proveedora <> public.fn_current_empresa_id() THEN
    RAISE EXCEPTION 'No autorizado para consultar la política contractual de este pedido.';
  END IF;

  SELECT * INTO v_politica FROM public.politica_contractual_plataforma ORDER BY updated_at DESC LIMIT 1;
  v_req := v_pedido.total >= COALESCE(v_politica.monto_minimo_contrato, 50000.00);

  SELECT * INTO v_contrato
  FROM public.contratos
  WHERE id_pedido = p_id_pedido
    AND estado <> 'sustituido_nueva_version'
  ORDER BY version DESC
  LIMIT 1;

  IF v_contrato IS NOT NULL THEN
    SELECT EXISTS (
      SELECT 1 FROM public.firmas_demostrativas
      WHERE id_contrato = v_contrato.id_contrato AND tipo_firmante = 'comprador' AND resultado_verificacion = TRUE
    ) INTO v_f_comp;

    SELECT EXISTS (
      SELECT 1 FROM public.firmas_demostrativas
      WHERE id_contrato = v_contrato.id_contrato AND tipo_firmante = 'vendedor' AND resultado_verificacion = TRUE
    ) INTO v_f_vend;
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.aceptaciones_terminos
    WHERE id_pedido = p_id_pedido
      AND tipo_aceptacion = 'comercial_pedido'
      AND estado_aceptacion = 'aceptado'
  ) INTO v_acep;

  RETURN jsonb_build_object(
    'id_pedido', v_pedido.id_pedido,
    'total_pedido', v_pedido.total,
    'monto_minimo_contrato', COALESCE(v_politica.monto_minimo_contrato, 50000.00),
    'requiere_contrato', v_req,
    'requiere_doble_firma', COALESCE(v_politica.requiere_doble_firma, TRUE),
    'aceptacion_comercial_vigente', v_acep,
    'contrato_id', v_contrato.id_contrato,
    'contrato_estado', v_contrato.estado,
    'firmado_comprador', v_f_comp,
    'firmado_vendedor', v_f_vend,
    'habilitado_para_pago', (
      v_acep AND (
        NOT v_req OR (
          v_contrato.id_contrato IS NOT NULL
          AND v_f_comp
          AND (NOT COALESCE(v_politica.requiere_doble_firma, TRUE) OR v_f_vend)
          AND v_contrato.estado IN ('firmado_ambas_partes', 'firma_validada_demostrativo', 'firmado_comprador')
        )
      )
    )
  );
END;
$$;

REVOKE ALL ON FUNCTION public.fn_evaluar_requisito_contrato(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_evaluar_requisito_contrato(UUID) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.fn_publicar_version_terminos(p_id_termino UUID)
RETURNS public.terminos_condiciones
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_target public.terminos_condiciones%ROWTYPE;
BEGIN
  IF NOT public.fn_is_admin() THEN
    RAISE EXCEPTION 'Solo un administrador puede publicar versiones de términos.';
  END IF;

  SELECT * INTO v_target FROM public.terminos_condiciones WHERE id_termino = p_id_termino FOR UPDATE;
  IF v_target IS NULL THEN
    RAISE EXCEPTION 'Versión de términos no encontrada.';
  END IF;
  IF v_target.estado <> 'borrador' THEN
    RAISE EXCEPTION 'Solo pueden publicarse versiones en estado borrador.';
  END IF;

  UPDATE public.terminos_condiciones
  SET estado = 'sustituido'
  WHERE tipo_documento = v_target.tipo_documento
    AND estado IN ('vigente', 'publicado')
    AND id_termino <> p_id_termino;

  UPDATE public.terminos_condiciones
  SET estado = 'vigente',
      fecha_publicacion = NOW(),
      fecha_vigencia = COALESCE(fecha_vigencia, NOW()),
      updated_at = NOW()
  WHERE id_termino = p_id_termino
  RETURNING * INTO v_target;

  RETURN v_target;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_publicar_version_terminos(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_publicar_version_terminos(UUID) TO authenticated, service_role;

-- Trigger de notificación al comprador al registrar/actualizar envío (usando nombre de producto, no folio)
CREATE OR REPLACE FUNCTION public.fn_envio_notificar_comprador()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_pedido RECORD;
  v_productos TEXT;
BEGIN
  SELECT * INTO v_pedido FROM public.pedido WHERE id_pedido = NEW.id_pedido;
  IF v_pedido IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT COALESCE(string_agg(DISTINCT dp.nombre_producto_snapshot, ', '), 'tu pedido')
  INTO v_productos
  FROM public.detalle_pedido dp
  WHERE dp.id_pedido = NEW.id_pedido;

  INSERT INTO public.notificacion (id_usuario, tipo_evento, titulo, contenido, referencia_tipo, referencia_id)
  SELECT u.id_usuario,
         'envio_actualizado',
         'Envío de ' || v_productos || ' (' || NEW.estado || ')',
         'Paquetería: ' || COALESCE(NEW.transportista, 'Por asignar') || ' · Guía: ' || COALESCE(NEW.numero_guia, 'Pendiente') ||
         CASE WHEN NEW.fecha_estimada IS NOT NULL THEN ' · Entrega estimada: ' || to_char(NEW.fecha_estimada, 'DD/MM/YYYY') ELSE '' END,
         'pedido',
         v_pedido.id_pedido
  FROM public.usuario u
  WHERE u.id_empresa = v_pedido.id_empresa_compradora AND u.estado = 'activo';

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_envio_notificar_comprador ON public.envio;
CREATE TRIGGER trg_envio_notificar_comprador
  AFTER INSERT OR UPDATE OF estado, numero_guia, transportista, fecha_estimada ON public.envio
  FOR EACH ROW EXECUTE FUNCTION public.fn_envio_notificar_comprador();

-- Semilla inicial idempotente de Términos Generales v1.0 y Condiciones Comerciales v1.0
INSERT INTO public.terminos_condiciones (
  id_termino, titulo, version, tipo_documento, contenido, descripcion_cambios, hash_documento,
  fecha_publicacion, fecha_vigencia, estado
)
VALUES (
  '22222222-2222-4222-8222-222222222201',
  'Términos y Condiciones Generales de Uso — Trimexi.com',
  'v1.0',
  'terminos_generales',
  '1. Identificación de la plataforma: Trimexi.com | Correo de soporte: soporte@trimexi.com | Razón social, RFC, domicilio comercial y teléfono oficial sujetos a configuración administrativa vigente. 2. Registro y cuentas: verificación empresarial, roles comprador/proveedor/dual y protección de credenciales. 3. Comercio B2B entre empresas verificadas. 4. Precios por volumen, MOQ, descuentos e IVA (16%) en MXN. 5. Pedidos, confirmación comercial y firma demostrativa cuando aplique umbral. 6. Pagos tokenizados/SPEI y facturación entre partes. 7. Entregas y guías de paquetería. 8. Cancelaciones, devoluciones e incidencias (5 días hábiles). 9. Protección de datos personales conforme al Aviso de Privacidad independiente. 10. Propiedad intelectual y uso autorizado. 11. Atención y resolución de controversias. 12. Modificaciones por versiones publicadas sin retroactividad.',
  'Publicación inicial v1.0 de los Términos y Condiciones Generales de la plataforma.',
  encode(sha256('trimexi-terminos-generales-v1.0'::bytea), 'hex'),
  NOW(),
  NOW(),
  'vigente'
),
(
  '22222222-2222-4222-8222-222222222202',
  'Condiciones Comerciales Base para Contratos de Compraventa B2B',
  'v1.0',
  'condiciones_comerciales',
  'Condiciones comerciales particulares por operación: los productos, cantidades, precios unitarios, descuentos, impuestos (IVA 16%), gastos de envío, forma de pago, dirección de entrega y plazos aplicables quedan congelados en cada pedido confirmado y se formalizan en el contrato PDF específico cuando el importe iguale o supere el umbral configurado por la plataforma.',
  'Publicación inicial v1.0 de Condiciones Comerciales Base.',
  encode(sha256('trimexi-condiciones-comerciales-v1.0'::bytea), 'hex'),
  NOW(),
  NOW(),
  'vigente'
)
ON CONFLICT (tipo_documento, version) DO NOTHING;
