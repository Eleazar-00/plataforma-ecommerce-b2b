-- ============================================================================
-- MIGRACIÓN 008: ENDURECIMIENTO DE SEGURIDAD E INTEGRIDAD (ITERACIÓN 4 / FIX SERVICE_ROLE)
-- ============================================================================
-- Corrige riesgos de escalación de privilegios y alteración de registros
-- congelados, permitiendo operaciones de mantenimiento desde `service_role`
-- y `postgres` (SQL Editor / scripts de servidor).
-- ============================================================================

-- 1. Proteger campos administrativos en public.empresa
CREATE OR REPLACE FUNCTION public.fn_proteger_campos_empresa()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.role() NOT IN ('service_role') AND current_user NOT IN ('postgres', 'supabase_admin') AND NOT public.fn_is_admin() THEN
    IF NEW.estado_verificacion IS DISTINCT FROM OLD.estado_verificacion
       OR NEW.verificada_en IS DISTINCT FROM OLD.verificada_en
       OR NEW.motivo_rechazo IS DISTINCT FROM OLD.motivo_rechazo THEN
      RAISE EXCEPTION 'Solo un administrador puede modificar el estado de verificación empresarial.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_empresa_proteger_verificacion ON public.empresa;
CREATE TRIGGER trg_empresa_proteger_verificacion
  BEFORE UPDATE ON public.empresa
  FOR EACH ROW EXECUTE FUNCTION public.fn_proteger_campos_empresa();

-- 2. Proteger identidad y estado en public.usuario
CREATE OR REPLACE FUNCTION public.fn_proteger_campos_usuario()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.role() NOT IN ('service_role') AND current_user NOT IN ('postgres', 'supabase_admin') AND NOT public.fn_is_admin() THEN
    IF NEW.auth_user_id IS DISTINCT FROM OLD.auth_user_id
       OR NEW.id_empresa IS DISTINCT FROM OLD.id_empresa
       OR NEW.estado IS DISTINCT FROM OLD.estado THEN
      RAISE EXCEPTION 'No tiene permisos para modificar la vinculación empresarial o estado de la cuenta.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_usuario_proteger_identidad ON public.usuario;
CREATE TRIGGER trg_usuario_proteger_identidad
  BEFORE UPDATE ON public.usuario
  FOR EACH ROW EXECUTE FUNCTION public.fn_proteger_campos_usuario();

-- 3. Proteger aprobación administrativa de productos (M2 / M10)
CREATE OR REPLACE FUNCTION public.fn_proteger_estado_producto()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.role() NOT IN ('service_role') AND current_user NOT IN ('postgres', 'supabase_admin') AND NOT public.fn_is_admin() THEN
    IF NEW.estado_publicacion = 'activo' AND OLD.estado_publicacion <> 'activo' THEN
      RAISE EXCEPTION 'Solo un administrador puede aprobar y activar publicaciones pendientes.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_producto_proteger_aprobacion ON public.producto;
CREATE TRIGGER trg_producto_proteger_aprobacion
  BEFORE UPDATE OF estado_publicacion ON public.producto
  FOR EACH ROW EXECUTE FUNCTION public.fn_proteger_estado_producto();

-- 4. Proteger importes y condiciones fiscales congeladas en public.pedido (M6 / M9 / Sec. 9)
CREATE OR REPLACE FUNCTION public.fn_proteger_importes_pedido()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.folio IS DISTINCT FROM OLD.folio
     OR NEW.id_empresa_compradora IS DISTINCT FROM OLD.id_empresa_compradora
     OR NEW.id_empresa_proveedora IS DISTINCT FROM OLD.id_empresa_proveedora
     OR NEW.subtotal IS DISTINCT FROM OLD.subtotal
     OR NEW.descuento IS DISTINCT FROM OLD.descuento
     OR NEW.envio IS DISTINCT FROM OLD.envio
     OR NEW.tasa_iva_aplicada IS DISTINCT FROM OLD.tasa_iva_aplicada
     OR NEW.iva IS DISTINCT FROM OLD.iva
     OR NEW.total IS DISTINCT FROM OLD.total
     OR NEW.datos_fiscales_snapshot IS DISTINCT FROM OLD.datos_fiscales_snapshot THEN
    RAISE EXCEPTION 'Los importes, partes y datos fiscales de un pedido confirmado son inmutables.';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_pedido_proteger_importes_congelados ON public.pedido;
CREATE TRIGGER trg_pedido_proteger_importes_congelados
  BEFORE UPDATE ON public.pedido
  FOR EACH ROW EXECUTE FUNCTION public.fn_proteger_importes_pedido();

-- 5. Proteger cotizaciones aceptadas contra alteraciones unilaterales (M6)
CREATE OR REPLACE FUNCTION public.fn_proteger_cotizacion_aceptada()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD.estado = 'aceptada' THEN
    RAISE EXCEPTION 'Una cotización aceptada está congelada y no puede modificarse unilateralmente.';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_cotizacion_proteger_aceptada ON public.cotizacion;
CREATE TRIGGER trg_cotizacion_proteger_aceptada
  BEFORE UPDATE ON public.cotizacion
  FOR EACH ROW EXECUTE FUNCTION public.fn_proteger_cotizacion_aceptada();
