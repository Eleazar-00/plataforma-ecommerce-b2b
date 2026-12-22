-- ============================================================================
-- MIGRACIÓN 003: FUNCIONES, TRIGGERS Y OPERACIONES TRANSACCIONALES B2B
-- ============================================================================
-- Implementa:
--   - Funciones auxiliares RBAC para RLS (fn_current_usuario_id, fn_has_role, etc.)
--   - Validación de precios escalonados sin traslapes (M2)
--   - Cálculo servidor de precio por volumen (M2, M5)
--   - Ciclo de vida de pedidos y control de inventario (2.1.12 y 2.1.13)
--   - Inmutabilidad de Bitacora_Admin y Firma_Transaccion (M10 y Sec. 9)
--   - RPC transaccionales: compra directa por proveedor, aceptación de cotización,
--     conciliación de pago, cancelación y vencimiento de reservas/cotizaciones.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. FUNCIONES AUXILIARES DE IDENTIDAD Y RBAC (PARA RLS Y RPC)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.fn_current_usuario_id()
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT u.id_usuario
  FROM public.usuario u
  WHERE u.auth_user_id = auth.uid()
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.fn_current_empresa_id()
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT u.id_empresa
  FROM public.usuario u
  WHERE u.auth_user_id = auth.uid()
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.fn_has_role(p_rol TEXT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.usuario u
    JOIN public.usuario_rol ur ON ur.id_usuario = u.id_usuario
    JOIN public.rol r ON r.id_rol = ur.id_rol
    WHERE u.auth_user_id = auth.uid()
      AND u.estado = 'activo'
      AND r.nombre_rol = p_rol
  );
$$;

CREATE OR REPLACE FUNCTION public.fn_is_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.fn_has_role('admin');
$$;

CREATE OR REPLACE FUNCTION public.fn_is_verified_supplier(p_id_empresa UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.empresa e
    WHERE e.id_empresa = p_id_empresa
      AND e.es_proveedor = TRUE
      AND e.estado_verificacion = 'verificado'
  );
$$;

-- ----------------------------------------------------------------------------
-- 2. TRIGGERS DE AUDITORÍA, INTEGRIDAD Y REGLAS DE NEGOCIO
-- ----------------------------------------------------------------------------

-- Actualización automática de updated_at
CREATE OR REPLACE FUNCTION public.fn_touch_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := NOW();
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_empresa_updated_at BEFORE UPDATE ON public.empresa
  FOR EACH ROW EXECUTE FUNCTION public.fn_touch_updated_at();
CREATE TRIGGER trg_usuario_updated_at BEFORE UPDATE ON public.usuario
  FOR EACH ROW EXECUTE FUNCTION public.fn_touch_updated_at();
CREATE TRIGGER trg_categoria_updated_at BEFORE UPDATE ON public.categoria
  FOR EACH ROW EXECUTE FUNCTION public.fn_touch_updated_at();
CREATE TRIGGER trg_producto_updated_at BEFORE UPDATE ON public.producto
  FOR EACH ROW EXECUTE FUNCTION public.fn_touch_updated_at();
CREATE TRIGGER trg_promocion_updated_at BEFORE UPDATE ON public.promocion
  FOR EACH ROW EXECUTE FUNCTION public.fn_touch_updated_at();
CREATE TRIGGER trg_solicitud_updated_at BEFORE UPDATE ON public.solicitud_cotizacion
  FOR EACH ROW EXECUTE FUNCTION public.fn_touch_updated_at();
CREATE TRIGGER trg_cotizacion_updated_at BEFORE UPDATE ON public.cotizacion
  FOR EACH ROW EXECUTE FUNCTION public.fn_touch_updated_at();
CREATE TRIGGER trg_pedido_updated_at BEFORE UPDATE ON public.pedido
  FOR EACH ROW EXECUTE FUNCTION public.fn_touch_updated_at();
CREATE TRIGGER trg_pago_updated_at BEFORE UPDATE ON public.pago
  FOR EACH ROW EXECUTE FUNCTION public.fn_touch_updated_at();
CREATE TRIGGER trg_envio_updated_at BEFORE UPDATE ON public.envio
  FOR EACH ROW EXECUTE FUNCTION public.fn_touch_updated_at();
CREATE TRIGGER trg_datos_fiscales_updated_at BEFORE UPDATE ON public.datos_fiscales
  FOR EACH ROW EXECUTE FUNCTION public.fn_touch_updated_at();
CREATE TRIGGER trg_direccion_updated_at BEFORE UPDATE ON public.direccion_entrega
  FOR EACH ROW EXECUTE FUNCTION public.fn_touch_updated_at();
CREATE TRIGGER trg_carrito_updated_at BEFORE UPDATE ON public.carrito
  FOR EACH ROW EXECUTE FUNCTION public.fn_touch_updated_at();
CREATE TRIGGER trg_reserva_updated_at BEFORE UPDATE ON public.reserva_inventario
  FOR EACH ROW EXECUTE FUNCTION public.fn_touch_updated_at();

-- Inmutabilidad de Bitacora_Admin y Firma_Transaccion
CREATE OR REPLACE FUNCTION public.fn_bloquear_modificacion_inmutable()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'La tabla % es un registro histórico inmutable y no permite %.', TG_TABLE_NAME, TG_OP;
END;
$$;

CREATE TRIGGER trg_bitacora_inmutable
  BEFORE UPDATE OR DELETE ON public.bitacora_admin
  FOR EACH ROW EXECUTE FUNCTION public.fn_bloquear_modificacion_inmutable();

CREATE TRIGGER trg_firma_transaccion_inmutable
  BEFORE UPDATE OR DELETE ON public.firma_transaccion
  FOR EACH ROW EXECUTE FUNCTION public.fn_bloquear_modificacion_inmutable();

-- Validación de tramos de Precio_Volumen sin traslapes (M2)
CREATE OR REPLACE FUNCTION public.fn_validar_precio_volumen()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  v_moq INTEGER;
  v_traslape BOOLEAN;
BEGIN
  SELECT cantidad_minima INTO v_moq
  FROM public.producto
  WHERE id_producto = NEW.id_producto;

  IF v_moq IS NULL THEN
    RAISE EXCEPTION 'Producto no encontrado para asignar precio por volumen.';
  END IF;

  IF NEW.cantidad_minima < v_moq THEN
    RAISE EXCEPTION 'El tramo inicia en % piezas, menor a la cantidad mínima de compra del producto (%).',
      NEW.cantidad_minima, v_moq;
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM public.precio_volumen pv
    WHERE pv.id_producto = NEW.id_producto
      AND pv.id_precio <> COALESCE(NEW.id_precio, '00000000-0000-0000-0000-000000000000'::uuid)
      AND NEW.cantidad_minima <= COALESCE(pv.cantidad_maxima, 2147483647)
      AND pv.cantidad_minima <= COALESCE(NEW.cantidad_maxima, 2147483647)
  ) INTO v_traslape;

  IF v_traslape THEN
    RAISE EXCEPTION 'El rango de volumen [% - %] se traslapa con otro tramo existente para el producto.',
      NEW.cantidad_minima, COALESCE(NEW.cantidad_maxima::text, '∞');
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_validar_precio_volumen
  BEFORE INSERT OR UPDATE ON public.precio_volumen
  FOR EACH ROW EXECUTE FUNCTION public.fn_validar_precio_volumen();

-- Cálculo servidor del precio unitario escalonado (M2, M5)
CREATE OR REPLACE FUNCTION public.fn_precio_unitario_por_volumen(
  p_id_producto UUID,
  p_cantidad INTEGER
)
RETURNS NUMERIC(12,2)
LANGUAGE plpgsql
STABLE
AS $$
DECLARE
  v_precio NUMERIC(12,2);
BEGIN
  SELECT pv.precio_unitario
  INTO v_precio
  FROM public.precio_volumen pv
  WHERE pv.id_producto = p_id_producto
    AND p_cantidad >= pv.cantidad_minima
    AND (pv.cantidad_maxima IS NULL OR p_cantidad <= pv.cantidad_maxima)
  ORDER BY pv.cantidad_minima DESC
  LIMIT 1;

  IF v_precio IS NULL THEN
    RAISE EXCEPTION 'No existe un tramo de precio por volumen configurado para el producto % con cantidad %.',
      p_id_producto, p_cantidad;
  END IF;

  RETURN v_precio;
END;
$$;

-- Validación de transiciones de estado del pedido e historial automático (2.1.12 y 2.1.13)
CREATE OR REPLACE FUNCTION public.fn_validar_transicion_pedido()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_valido BOOLEAN := FALSE;
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO public.historial_estado_pedido (id_pedido, estado_anterior, estado_nuevo, id_usuario_actor, motivo)
    VALUES (NEW.id_pedido, NULL, NEW.estado, COALESCE(public.fn_current_usuario_id(), NEW.id_usuario_comprador), 'Creación de pedido');
    RETURN NEW;
  END IF;

  IF NEW.estado = OLD.estado THEN
    RETURN NEW;
  END IF;

  -- Matriz de transiciones válidas (Apartado 2.1.12)
  v_valido := CASE OLD.estado
    WHEN 'pendiente_pago' THEN NEW.estado IN ('pagado', 'cancelado')
    WHEN 'pagado'         THEN NEW.estado IN ('en_preparacion', 'cancelado', 'reembolsado')
    WHEN 'en_preparacion' THEN NEW.estado IN ('enviado', 'cancelado')
    WHEN 'enviado'        THEN NEW.estado IN ('entregado')
    WHEN 'entregado'      THEN NEW.estado IN ('cerrado', 'en_devolucion')
    WHEN 'en_devolucion'  THEN NEW.estado IN ('reembolsado', 'cerrado')
    WHEN 'cancelado'      THEN NEW.estado IN ('reembolsado')
    ELSE FALSE
  END;

  IF NOT v_valido THEN
    RAISE EXCEPTION 'Transición de estado de pedido no permitida: % -> %.', OLD.estado, NEW.estado;
  END IF;

  INSERT INTO public.historial_estado_pedido (id_pedido, estado_anterior, estado_nuevo, id_usuario_actor, motivo)
  VALUES (NEW.id_pedido, OLD.estado, NEW.estado, public.fn_current_usuario_id(), NEW.motivo_cancelacion);

  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_validar_transicion_pedido_ins
  AFTER INSERT ON public.pedido
  FOR EACH ROW EXECUTE FUNCTION public.fn_validar_transicion_pedido();

CREATE TRIGGER trg_validar_transicion_pedido_upd
  BEFORE UPDATE OF estado ON public.pedido
  FOR EACH ROW EXECUTE FUNCTION public.fn_validar_transicion_pedido();

-- Historial automático de estados de pago (M7)
CREATE OR REPLACE FUNCTION public.fn_registrar_historial_pago()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO public.historial_estado_pago (id_pago, estado_anterior, estado_nuevo, id_usuario_actor, motivo)
    VALUES (NEW.id_pago, NULL, NEW.estado, COALESCE(public.fn_current_usuario_id(), NEW.id_usuario_registra), 'Registro de comprobante/pago');
  ELSIF NEW.estado <> OLD.estado THEN
    INSERT INTO public.historial_estado_pago (id_pago, estado_anterior, estado_nuevo, id_usuario_actor, motivo)
    VALUES (NEW.id_pago, OLD.estado, NEW.estado, COALESCE(public.fn_current_usuario_id(), NEW.id_usuario_concilia), NEW.motivo_rechazo);
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_historial_pago
  AFTER INSERT OR UPDATE OF estado ON public.pago
  FOR EACH ROW EXECUTE FUNCTION public.fn_registrar_historial_pago();

-- Generador de folio único de pedido
CREATE SEQUENCE IF NOT EXISTS public.seq_folio_pedido START 1001;

CREATE OR REPLACE FUNCTION public.fn_generar_folio_pedido()
RETURNS VARCHAR(40)
LANGUAGE sql
AS $$
  SELECT 'TMX-' || to_char(NOW(), 'YYYY') || '-' || lpad(nextval('public.seq_folio_pedido')::text, 6, '0');
$$;

-- ----------------------------------------------------------------------------
-- 3. OPERACIONES TRANSACCIONALES B2B (RPC)
-- ----------------------------------------------------------------------------

-- RPC 1: Confirmar bloque del carrito por proveedor (Modalidad A - Compra directa M5/M6/M9)
CREATE OR REPLACE FUNCTION public.fn_confirmar_carrito_directo(
  p_id_empresa_proveedora UUID,
  p_id_direccion_entrega  UUID,
  p_codigo_cupon          TEXT DEFAULT NULL,
  p_costo_envio           NUMERIC(14,2) DEFAULT 0.00
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_id_usuario     UUID := public.fn_current_usuario_id();
  v_id_compradora  UUID := public.fn_current_empresa_id();
  v_id_carrito     UUID;
  v_id_pedido      UUID;
  v_folio          VARCHAR(40);
  v_subtotal       NUMERIC(14,2) := 0;
  v_descuento      NUMERIC(14,2) := 0;
  v_base_iva       NUMERIC(14,2) := 0;
  v_iva            NUMERIC(14,2) := 0;
  v_total          NUMERIC(14,2) := 0;
  v_tasa_iva       NUMERIC(5,4)  := 0.1600;
  v_promocion      RECORD;
  v_id_promocion   UUID := NULL;
  v_direccion_json JSONB;
  v_fiscal_json    JSONB;
  v_item           RECORD;
  v_precio_unit    NUMERIC(12,2);
  v_linea_sub      NUMERIC(14,2);
  v_count_items    INTEGER := 0;
BEGIN
  IF v_id_usuario IS NULL OR v_id_compradora IS NULL THEN
    RAISE EXCEPTION 'Debe iniciar sesión con una empresa compradora válida.';
  END IF;

  IF NOT public.fn_has_role('comprador') THEN
    RAISE EXCEPTION 'Solo las empresas con rol comprador pueden generar pedidos.';
  END IF;

  IF v_id_compradora = p_id_empresa_proveedora THEN
    RAISE EXCEPTION 'Una empresa no puede realizar pedidos a sí misma.';
  END IF;

  -- Validar dirección de entrega perteneciente a la compradora
  SELECT to_jsonb(de) INTO v_direccion_json
  FROM public.direccion_entrega de
  WHERE de.id_direccion = p_id_direccion_entrega
    AND de.id_empresa = v_id_compradora
    AND de.activa = TRUE;

  IF v_direccion_json IS NULL THEN
    RAISE EXCEPTION 'Debe seleccionar una dirección de entrega válida antes de confirmar el pedido.';
  END IF;

  -- Snapshot de datos fiscales (si existen)
  SELECT to_jsonb(df), COALESCE(df.tasa_iva_defecto, 0.1600)
  INTO v_fiscal_json, v_tasa_iva
  FROM public.datos_fiscales df
  WHERE df.id_empresa = v_id_compradora;

  -- Localizar carrito activo
  SELECT c.id_carrito INTO v_id_carrito
  FROM public.carrito c
  WHERE c.id_empresa_compradora = v_id_compradora
    AND c.estado = 'activo'
  ORDER BY c.updated_at DESC
  LIMIT 1;

  IF v_id_carrito IS NULL THEN
    RAISE EXCEPTION 'No existe un carrito activo para la empresa compradora.';
  END IF;

  -- Bloquear inventarios de los artículos del proveedor y validar MOQ + stock
  FOR v_item IN
    SELECT ci.id_carrito_item, ci.id_producto, ci.variante, ci.cantidad,
           p.nombre, p.cantidad_minima, p.estado_publicacion,
           i.id_inventario, i.existencias_disponibles, i.unidades_reservadas
    FROM public.carrito_item ci
    JOIN public.producto p ON p.id_producto = ci.id_producto
    JOIN public.inventario i ON i.id_producto = p.id_producto
    WHERE ci.id_carrito = v_id_carrito
      AND p.id_empresa = p_id_empresa_proveedora
    FOR UPDATE OF i
  LOOP
    v_count_items := v_count_items + 1;

    IF v_item.estado_publicacion <> 'activo' THEN
      RAISE EXCEPTION 'El producto "%" ya no se encuentra activo en el catálogo.', v_item.nombre;
    END IF;

    IF v_item.cantidad < v_item.cantidad_minima THEN
      RAISE EXCEPTION 'La cantidad solicitada (%) para "%" es menor a la cantidad mínima requerida (%).',
        v_item.cantidad, v_item.nombre, v_item.cantidad_minima;
    END IF;

    IF v_item.existencias_disponibles < v_item.cantidad THEN
      RAISE EXCEPTION 'Inventario insuficiente para "%". Disponible actual: % unidades.',
        v_item.nombre, v_item.existencias_disponibles;
    END IF;

    v_precio_unit := public.fn_precio_unitario_por_volumen(v_item.id_producto, v_item.cantidad);
    v_subtotal := v_subtotal + round(v_precio_unit * v_item.cantidad, 2);
  END LOOP;

  IF v_count_items = 0 THEN
    RAISE EXCEPTION 'No hay artículos de este proveedor en el carrito.';
  END IF;

  -- Validar cupón opcional (M4: 1 por pedido/proveedor, después de precios escalonados)
  IF p_codigo_cupon IS NOT NULL AND length(trim(p_codigo_cupon)) > 0 THEN
    SELECT * INTO v_promocion
    FROM public.promocion pr
    WHERE upper(pr.codigo_cupon) = upper(trim(p_codigo_cupon))
      AND pr.id_empresa = p_id_empresa_proveedora
    FOR UPDATE;

    IF v_promocion IS NULL THEN
      RAISE EXCEPTION 'El cupón "%" no existe para este proveedor.', p_codigo_cupon;
    END IF;

    IF v_promocion.estado NOT IN ('activa', 'programada')
       OR NOW() < v_promocion.fecha_inicio
       OR NOW() > v_promocion.fecha_fin THEN
      RAISE EXCEPTION 'El cupón "%" se encuentra vencido o inactivo.', p_codigo_cupon;
    END IF;

    IF v_promocion.limite_usos IS NOT NULL AND v_promocion.usos_actuales >= v_promocion.limite_usos THEN
      RAISE EXCEPTION 'El cupón "%" ha alcanzado su límite máximo de usos.', p_codigo_cupon;
    END IF;

    IF v_subtotal < v_promocion.monto_minimo THEN
      RAISE EXCEPTION 'El subtotal (%) no alcanza el monto mínimo (%) requerido para el cupón "%".',
        v_subtotal, v_promocion.monto_minimo, p_codigo_cupon;
    END IF;

    IF v_promocion.tipo_descuento = 'porcentaje' THEN
      v_descuento := round(v_subtotal * (v_promocion.valor_descuento / 100.0), 2);
    ELSE
      v_descuento := v_promocion.valor_descuento;
    END IF;

    IF (v_subtotal - v_descuento) <= 0 THEN
      RAISE EXCEPTION 'El descuento aplicado no puede generar un importe neto menor o igual a cero.';
    END IF;
    v_id_promocion := v_promocion.id_promocion;
  END IF;

  -- Cálculo fiscal servidor (M9: IVA 16% sobre subtotal neto tras descuentos)
  v_base_iva := round((v_subtotal - v_descuento) + COALESCE(p_costo_envio, 0), 2);
  v_iva      := round(v_base_iva * v_tasa_iva, 2);
  v_total    := round(v_base_iva + v_iva, 2);
  v_folio    := public.fn_generar_folio_pedido();

  INSERT INTO public.pedido (
    folio, id_empresa_compradora, id_empresa_proveedora, id_usuario_comprador,
    id_promocion, id_direccion_entrega, origen_pedido,
    subtotal, descuento, envio, tasa_iva_aplicada, iva, total,
    estado, fecha_limite_pago, datos_fiscales_snapshot, direccion_entrega_snapshot
  ) VALUES (
    v_folio, v_id_compradora, p_id_empresa_proveedora, v_id_usuario,
    v_id_promocion,
    p_id_direccion_entrega, 'compra_directa',
    v_subtotal, v_descuento, COALESCE(p_costo_envio, 0), v_tasa_iva, v_iva, v_total,
    'pendiente_pago', NOW() + INTERVAL '72 hours', v_fiscal_json, v_direccion_json
  ) RETURNING id_pedido INTO v_id_pedido;

  -- Insertar detalles, reservar inventario temporalmente y limpiar bloque del carrito
  FOR v_item IN
    SELECT ci.id_carrito_item, ci.id_producto, ci.variante, ci.cantidad, p.nombre
    FROM public.carrito_item ci
    JOIN public.producto p ON p.id_producto = ci.id_producto
    WHERE ci.id_carrito = v_id_carrito
      AND p.id_empresa = p_id_empresa_proveedora
  LOOP
    v_precio_unit := public.fn_precio_unitario_por_volumen(v_item.id_producto, v_item.cantidad);
    v_linea_sub   := round(v_precio_unit * v_item.cantidad, 2);

    INSERT INTO public.detalle_pedido (
      id_pedido, id_producto, nombre_producto_snapshot, variante, cantidad, precio_unitario, subtotal
    ) VALUES (
      v_id_pedido, v_item.id_producto, v_item.nombre, NULLIF(v_item.variante, ''), v_item.cantidad, v_precio_unit, v_linea_sub
    );

    UPDATE public.inventario
    SET existencias_disponibles = existencias_disponibles - v_item.cantidad,
        unidades_reservadas     = unidades_reservadas + v_item.cantidad,
        fecha_actualizacion     = NOW()
    WHERE id_producto = v_item.id_producto;

    INSERT INTO public.reserva_inventario (id_pedido, id_producto, cantidad_reservada, estado, expira_en)
    VALUES (v_id_pedido, v_item.id_producto, v_item.cantidad, 'activa', NOW() + INTERVAL '72 hours');

    DELETE FROM public.carrito_item WHERE id_carrito_item = v_item.id_carrito_item;
  END LOOP;

  -- Registrar redención del cupón
  IF v_id_promocion IS NOT NULL THEN
    INSERT INTO public.promocion_uso (id_promocion, id_pedido, id_empresa_compradora, monto_descuento)
    VALUES (v_id_promocion, v_id_pedido, v_id_compradora, v_descuento);

    UPDATE public.promocion
    SET usos_actuales = usos_actuales + 1,
        estado = CASE WHEN limite_usos IS NOT NULL AND usos_actuales + 1 >= limite_usos THEN 'agotada' ELSE estado END
    WHERE id_promocion = v_id_promocion;
  END IF;

  -- Notificar a usuarios de la empresa proveedora (M11)
  INSERT INTO public.notificacion (id_usuario, tipo_evento, titulo, contenido, referencia_tipo, referencia_id)
  SELECT u.id_usuario, 'nuevo_pedido', 'Nuevo pedido recibido (' || v_folio || ')',
         'Se ha generado el pedido ' || v_folio || ' por un total de $' || v_total || ' MXN en espera de pago.',
         'pedido', v_id_pedido
  FROM public.usuario u
  WHERE u.id_empresa = p_id_empresa_proveedora AND u.estado = 'activo';

  RETURN v_id_pedido;
END;
$$;

-- RPC 2: Aceptar cotización vigente y generar pedido formal (Modalidad B - M6 / 2.1.12 / 2.1.13)
CREATE OR REPLACE FUNCTION public.fn_aceptar_cotizacion(
  p_id_cotizacion        UUID,
  p_id_direccion_entrega UUID
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_id_usuario     UUID := public.fn_current_usuario_id();
  v_id_compradora  UUID := public.fn_current_empresa_id();
  v_cot            RECORD;
  v_sol            RECORD;
  v_id_pedido      UUID;
  v_folio          VARCHAR(40);
  v_subtotal       NUMERIC(14,2);
  v_base_iva       NUMERIC(14,2);
  v_iva            NUMERIC(14,2);
  v_total          NUMERIC(14,2);
  v_tasa_iva       NUMERIC(5,4) := 0.1600;
  v_direccion_json JSONB;
  v_fiscal_json    JSONB;
  v_stock          INTEGER;
BEGIN
  IF v_id_usuario IS NULL OR v_id_compradora IS NULL THEN
    RAISE EXCEPTION 'Debe iniciar sesión con una empresa compradora.';
  END IF;

  SELECT * INTO v_cot
  FROM public.cotizacion
  WHERE id_cotizacion = p_id_cotizacion
  FOR UPDATE;

  IF v_cot IS NULL THEN
    RAISE EXCEPTION 'Cotización no encontrada.';
  END IF;

  SELECT * INTO v_sol
  FROM public.solicitud_cotizacion
  WHERE id_solicitud = v_cot.id_solicitud
  FOR UPDATE;

  IF v_sol.id_empresa_compradora <> v_id_compradora THEN
    RAISE EXCEPTION 'No tiene permisos para aceptar esta cotización.';
  END IF;

  IF v_cot.estado <> 'enviada' THEN
    RAISE EXCEPTION 'La cotización ya no está disponible para aceptación (estado actual: %).', v_cot.estado;
  END IF;

  -- Criterio 2.1.13: Cotización vencida
  IF v_cot.fecha_vigencia < NOW() THEN
    UPDATE public.cotizacion SET estado = 'vencida' WHERE id_cotizacion = p_id_cotizacion;
    RAISE EXCEPTION 'La cotización venció el %. Solicite una nueva cotización al proveedor.', v_cot.fecha_vigencia;
  END IF;

  SELECT to_jsonb(de) INTO v_direccion_json
  FROM public.direccion_entrega de
  WHERE de.id_direccion = p_id_direccion_entrega
    AND de.id_empresa = v_id_compradora
    AND de.activa = TRUE;

  IF v_direccion_json IS NULL THEN
    RAISE EXCEPTION 'Dirección de entrega inválida.';
  END IF;

  SELECT to_jsonb(df), COALESCE(df.tasa_iva_defecto, 0.1600)
  INTO v_fiscal_json, v_tasa_iva
  FROM public.datos_fiscales df
  WHERE df.id_empresa = v_id_compradora;

  -- Si la cotización referencia un producto de catálogo, reservar existencias
  IF v_cot.id_producto IS NOT NULL THEN
    SELECT existencias_disponibles INTO v_stock
    FROM public.inventario
    WHERE id_producto = v_cot.id_producto
    FOR UPDATE;

    IF v_stock IS NULL OR v_stock < v_sol.cantidad THEN
      RAISE EXCEPTION 'Inventario insuficiente para aceptar esta cotización (disponible: %).', COALESCE(v_stock, 0);
    END IF;
  END IF;

  v_subtotal := round(v_cot.precio_ofertado * v_sol.cantidad, 2);
  v_base_iva := round(v_subtotal + v_cot.costo_envio, 2);
  v_iva      := round(v_base_iva * v_tasa_iva, 2);
  v_total    := round(v_base_iva + v_iva, 2);
  v_folio    := public.fn_generar_folio_pedido();

  INSERT INTO public.pedido (
    folio, id_empresa_compradora, id_empresa_proveedora, id_usuario_comprador,
    id_cotizacion, id_direccion_entrega, origen_pedido,
    subtotal, descuento, envio, tasa_iva_aplicada, iva, total,
    estado, fecha_limite_pago, datos_fiscales_snapshot, direccion_entrega_snapshot,
    condiciones_acordadas
  ) VALUES (
    v_folio, v_id_compradora, v_cot.id_empresa_proveedora, v_id_usuario,
    v_cot.id_cotizacion, p_id_direccion_entrega, 'cotizacion',
    v_subtotal, 0, v_cot.costo_envio, v_tasa_iva, v_iva, v_total,
    'pendiente_pago', NOW() + INTERVAL '72 hours', v_fiscal_json, v_direccion_json,
    COALESCE(v_cot.condiciones_comerciales, 'Plazo de entrega: ' || v_cot.plazo_entrega)
  ) RETURNING id_pedido INTO v_id_pedido;

  INSERT INTO public.detalle_pedido (
    id_pedido, id_producto, nombre_producto_snapshot, variante, cantidad, precio_unitario, subtotal
  ) VALUES (
    v_id_pedido, v_cot.id_producto, v_sol.producto_solicitado, NULL, v_sol.cantidad, v_cot.precio_ofertado, v_subtotal
  );

  IF v_cot.id_producto IS NOT NULL THEN
    UPDATE public.inventario
    SET existencias_disponibles = existencias_disponibles - v_sol.cantidad,
        unidades_reservadas     = unidades_reservadas + v_sol.cantidad,
        fecha_actualizacion     = NOW()
    WHERE id_producto = v_cot.id_producto;

    INSERT INTO public.reserva_inventario (id_pedido, id_producto, cantidad_reservada, estado, expira_en)
    VALUES (v_id_pedido, v_cot.id_producto, v_sol.cantidad, 'activa', NOW() + INTERVAL '72 hours');
  END IF;

  -- Congelar cotización aceptada y cerrar solicitud + propuestas restantes
  UPDATE public.cotizacion SET estado = 'aceptada' WHERE id_cotizacion = p_id_cotizacion;
  UPDATE public.cotizacion SET estado = 'cerrada'  WHERE id_solicitud = v_sol.id_solicitud AND id_cotizacion <> p_id_cotizacion AND estado = 'enviada';
  UPDATE public.solicitud_cotizacion SET estado = 'aceptada' WHERE id_solicitud = v_sol.id_solicitud;

  INSERT INTO public.notificacion (id_usuario, tipo_evento, titulo, contenido, referencia_tipo, referencia_id)
  SELECT u.id_usuario, 'cotizacion_aceptada', 'Cotización aceptada — Pedido ' || v_folio,
         'Tu cotización fue aceptada y se generó el pedido ' || v_folio || ' por $' || v_total || ' MXN.',
         'pedido', v_id_pedido
  FROM public.usuario u
  WHERE u.id_empresa = v_cot.id_empresa_proveedora AND u.estado = 'activo';

  RETURN v_id_pedido;
END;
$$;

-- RPC 3: Conciliación de pago por el proveedor (M7 / 2.1.12 / 2.1.13)
CREATE OR REPLACE FUNCTION public.fn_conciliar_pago(
  p_id_pago      UUID,
  p_nuevo_estado VARCHAR(30),
  p_motivo       TEXT DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_id_usuario UUID := public.fn_current_usuario_id();
  v_id_empresa UUID := public.fn_current_empresa_id();
  v_pago       RECORD;
  v_pedido     RECORD;
  v_res        RECORD;
BEGIN
  IF p_nuevo_estado NOT IN ('confirmado', 'rechazado') THEN
    RAISE EXCEPTION 'Estado de conciliación inválido. Use confirmado o rechazado.';
  END IF;

  SELECT * INTO v_pago FROM public.pago WHERE id_pago = p_id_pago FOR UPDATE;
  IF v_pago IS NULL THEN
    RAISE EXCEPTION 'Registro de pago no encontrado.';
  END IF;

  SELECT * INTO v_pedido FROM public.pedido WHERE id_pedido = v_pago.id_pedido FOR UPDATE;

  IF NOT public.fn_is_admin() AND v_pedido.id_empresa_proveedora <> v_id_empresa THEN
    RAISE EXCEPTION 'Solo el proveedor titular o un administrador puede conciliar este pago.';
  END IF;

  IF p_nuevo_estado = 'rechazado' AND (p_motivo IS NULL OR length(trim(p_motivo)) = 0) THEN
    RAISE EXCEPTION 'Debe indicar el motivo al rechazar un comprobante de pago.';
  END IF;

  UPDATE public.pago
  SET estado = p_nuevo_estado,
      motivo_rechazo = CASE WHEN p_nuevo_estado = 'rechazado' THEN p_motivo ELSE NULL END,
      id_usuario_concilia = v_id_usuario,
      fecha_conciliacion = NOW()
  WHERE id_pago = p_id_pago;

  IF p_nuevo_estado = 'confirmado' THEN
    -- Descuento definitivo: libera unidades_reservadas (ya descontadas de existencias_disponibles)
    FOR v_res IN
      SELECT * FROM public.reserva_inventario
      WHERE id_pedido = v_pedido.id_pedido AND estado = 'activa'
      FOR UPDATE
    LOOP
      UPDATE public.inventario
      SET unidades_reservadas = GREATEST(unidades_reservadas - v_res.cantidad_reservada, 0),
          fecha_actualizacion = NOW()
      WHERE id_producto = v_res.id_producto;

      UPDATE public.reserva_inventario SET estado = 'confirmada' WHERE id_reserva = v_res.id_reserva;
    END LOOP;

    UPDATE public.pedido SET estado = 'pagado' WHERE id_pedido = v_pedido.id_pedido;

    INSERT INTO public.notificacion (id_usuario, tipo_evento, titulo, contenido, referencia_tipo, referencia_id)
    SELECT u.id_usuario, 'pago_confirmado', 'Pago confirmado (' || v_pedido.folio || ')',
           'El proveedor confirmó tu pago. El pedido pasa a estado Pagado y se habilita la preparación logística.',
           'pedido', v_pedido.id_pedido
    FROM public.usuario u WHERE u.id_empresa = v_pedido.id_empresa_compradora AND u.estado = 'activo';
  ELSE
    INSERT INTO public.notificacion (id_usuario, tipo_evento, titulo, contenido, referencia_tipo, referencia_id)
    SELECT u.id_usuario, 'pago_rechazado', 'Comprobante rechazado (' || v_pedido.folio || ')',
           'Tu comprobante fue rechazado. Motivo: ' || p_motivo || '. Puedes subir un nuevo comprobante dentro del plazo vigente.',
           'pedido', v_pedido.id_pedido
    FROM public.usuario u WHERE u.id_empresa = v_pedido.id_empresa_compradora AND u.estado = 'activo';
  END IF;
END;
$$;

-- RPC 4: Cancelación de pedido antes de envío con liberación de stock (2.1.12 / 2.1.13 / Proceso 9)
CREATE OR REPLACE FUNCTION public.fn_cancelar_pedido(
  p_id_pedido UUID,
  p_motivo    TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_id_empresa UUID := public.fn_current_empresa_id();
  v_pedido     RECORD;
  v_res        RECORD;
BEGIN
  IF p_motivo IS NULL OR length(trim(p_motivo)) = 0 THEN
    RAISE EXCEPTION 'Debe especificar un motivo de cancelación.';
  END IF;

  SELECT * INTO v_pedido FROM public.pedido WHERE id_pedido = p_id_pedido FOR UPDATE;
  IF v_pedido IS NULL THEN
    RAISE EXCEPTION 'Pedido no encontrado.';
  END IF;

  IF NOT public.fn_is_admin()
     AND v_pedido.id_empresa_compradora <> v_id_empresa
     AND v_pedido.id_empresa_proveedora <> v_id_empresa THEN
    RAISE EXCEPTION 'No tiene permisos sobre este pedido.';
  END IF;

  IF v_pedido.estado NOT IN ('pendiente_pago', 'pagado', 'en_preparacion') THEN
    RAISE EXCEPTION 'No se permite cancelación unilateral cuando el pedido está en estado %. Registre una incidencia o devolución al recibir la mercancía.', v_pedido.estado;
  END IF;

  -- Liberar inventario reservado si aún estaba pendiente de pago
  FOR v_res IN
    SELECT * FROM public.reserva_inventario
    WHERE id_pedido = v_pedido.id_pedido AND estado = 'activa'
    FOR UPDATE
  LOOP
    UPDATE public.inventario
    SET existencias_disponibles = existencias_disponibles + v_res.cantidad_reservada,
        unidades_reservadas     = GREATEST(unidades_reservadas - v_res.cantidad_reservada, 0),
        fecha_actualizacion     = NOW()
    WHERE id_producto = v_res.id_producto;

    UPDATE public.reserva_inventario SET estado = 'liberada' WHERE id_reserva = v_res.id_reserva;
  END LOOP;

  UPDATE public.pedido
  SET estado = 'cancelado',
      motivo_cancelacion = p_motivo
  WHERE id_pedido = p_id_pedido;
END;
$$;

-- RPC 5: Vencimiento automático de cotizaciones y reservas expiradas
CREATE OR REPLACE FUNCTION public.fn_vencer_reservas_y_cotizaciones()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_cotizaciones_vencidas INTEGER := 0;
  v_pedidos_cancelados    INTEGER := 0;
  v_res                   RECORD;
BEGIN
  UPDATE public.cotizacion
  SET estado = 'vencida'
  WHERE estado = 'enviada' AND fecha_vigencia < NOW();
  GET DIAGNOSTICS v_cotizaciones_vencidas = ROW_COUNT;

  FOR v_res IN
    SELECT r.*, p.estado AS estado_pedido
    FROM public.reserva_inventario r
    JOIN public.pedido p ON p.id_pedido = r.id_pedido
    WHERE r.estado = 'activa' AND r.expira_en < NOW() AND p.estado = 'pendiente_pago'
    FOR UPDATE OF r
  LOOP
    UPDATE public.inventario
    SET existencias_disponibles = existencias_disponibles + v_res.cantidad_reservada,
        unidades_reservadas     = GREATEST(unidades_reservadas - v_res.cantidad_reservada, 0),
        fecha_actualizacion     = NOW()
    WHERE id_producto = v_res.id_producto;

    UPDATE public.reserva_inventario SET estado = 'vencida' WHERE id_reserva = v_res.id_reserva;
    UPDATE public.pedido SET estado = 'cancelado', motivo_cancelacion = 'Plazo de pago vencido automáticamente'
    WHERE id_pedido = v_res.id_pedido AND estado = 'pendiente_pago';
    v_pedidos_cancelados := v_pedidos_cancelados + 1;
  END LOOP;

  RETURN jsonb_build_object(
    'cotizaciones_vencidas', v_cotizaciones_vencidas,
    'reservas_liberadas', v_pedidos_cancelados,
    'ejecutado_en', NOW()
  );
END;
$$;
