-- ============================================================================
-- MIGRACIÓN 004: POLÍTICAS ROW LEVEL SECURITY (RLS) — CONTROL DE ACCESO RBAC
-- ============================================================================
-- Reglas aplicadas:
--   - Visitante (anon): solo catálogo público (categorías activas, productos activos
--     de proveedores verificados, inventarios/precios/promociones públicas y perfil
--     público de proveedores verificados).
--   - Comprador: consulta y gestiona exclusivamente su empresa, carrito, direcciones,
--     datos fiscales, solicitudes, cotizaciones recibidas, pedidos, pagos y envíos.
--   - Proveedor: solo publica productos y responde cotizaciones si está VERIFICADO.
--   - Rol Dual: hereda automáticamente políticas de comprador y proveedor.
--   - Administrador: supervisión global y escritura en bitácora (sin UPDATE/DELETE).
-- ============================================================================

-- Habilitar RLS en las 30 tablas del esquema público
ALTER TABLE public.empresa                 ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.usuario                 ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rol                     ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.usuario_rol             ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.categoria               ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.producto                ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inventario              ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.precio_volumen          ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.promocion               ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.promocion_producto      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.solicitud_cotizacion    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cotizacion              ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pedido                  ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.detalle_pedido          ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pago                    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.envio                   ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notificacion            ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mensaje                 ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bitacora_admin          ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.datos_fiscales          ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.direccion_entrega       ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.carrito                 ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.carrito_item            ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reserva_inventario      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.promocion_uso           ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.documento_comercial     ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.historial_estado_pedido ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.historial_estado_pago   ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.incidencia_devolucion   ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.firma_transaccion       ENABLE ROW LEVEL SECURITY;

-- 1. EMPRESA
CREATE POLICY "empresa_select_publico_verificados" ON public.empresa
  FOR SELECT TO anon, authenticated
  USING (
    (es_proveedor = TRUE AND estado_verificacion = 'verificado')
    OR id_empresa = public.fn_current_empresa_id()
    OR EXISTS (
      SELECT 1 FROM public.pedido p
      WHERE (p.id_empresa_compradora = empresa.id_empresa AND p.id_empresa_proveedora = public.fn_current_empresa_id())
         OR (p.id_empresa_proveedora = empresa.id_empresa AND p.id_empresa_compradora = public.fn_current_empresa_id())
    )
    OR public.fn_is_admin()
  );

CREATE POLICY "empresa_insert_autenticado" ON public.empresa
  FOR INSERT TO authenticated
  WITH CHECK (TRUE);

CREATE POLICY "empresa_update_propia_o_admin" ON public.empresa
  FOR UPDATE TO authenticated
  USING (id_empresa = public.fn_current_empresa_id() OR public.fn_is_admin())
  WITH CHECK (id_empresa = public.fn_current_empresa_id() OR public.fn_is_admin());

-- 2. USUARIO
CREATE POLICY "usuario_select_propio_empresa_o_admin" ON public.usuario
  FOR SELECT TO authenticated
  USING (
    auth_user_id = auth.uid()
    OR id_empresa = public.fn_current_empresa_id()
    OR EXISTS (
      SELECT 1 FROM public.pedido p
      WHERE p.id_usuario_comprador = usuario.id_usuario
        AND p.id_empresa_proveedora = public.fn_current_empresa_id()
    )
    OR public.fn_is_admin()
  );

CREATE POLICY "usuario_insert_propio" ON public.usuario
  FOR INSERT TO authenticated
  WITH CHECK (auth_user_id = auth.uid() OR public.fn_is_admin());

CREATE POLICY "usuario_update_propio_o_admin" ON public.usuario
  FOR UPDATE TO authenticated
  USING (auth_user_id = auth.uid() OR public.fn_is_admin())
  WITH CHECK (auth_user_id = auth.uid() OR public.fn_is_admin());

-- 3. ROL (solo lectura a usuarios, administración exclusiva de admin)
CREATE POLICY "rol_select_todos" ON public.rol
  FOR SELECT TO anon, authenticated
  USING (TRUE);

-- 4. USUARIO_ROL
CREATE POLICY "usuario_rol_select_propio_o_admin" ON public.usuario_rol
  FOR SELECT TO authenticated
  USING (id_usuario = public.fn_current_usuario_id() OR public.fn_is_admin());

CREATE POLICY "usuario_rol_insert_admin_o_registro_no_admin" ON public.usuario_rol
  FOR INSERT TO authenticated
  WITH CHECK (
    public.fn_is_admin()
    OR (
      id_usuario = public.fn_current_usuario_id()
      AND EXISTS (
        SELECT 1 FROM public.rol r
        WHERE r.id_rol = usuario_rol.id_rol AND r.nombre_rol IN ('comprador', 'proveedor')
      )
    )
  );

CREATE POLICY "usuario_rol_delete_admin" ON public.usuario_rol
  FOR DELETE TO authenticated
  USING (public.fn_is_admin());

-- 5. CATEGORIA
CREATE POLICY "categoria_select_publico" ON public.categoria
  FOR SELECT TO anon, authenticated
  USING (estado = 'activa' OR public.fn_is_admin());

CREATE POLICY "categoria_manage_admin" ON public.categoria
  FOR ALL TO authenticated
  USING (public.fn_is_admin())
  WITH CHECK (public.fn_is_admin());

-- 6. PRODUCTO
CREATE POLICY "producto_select_publico_o_dueno_o_admin" ON public.producto
  FOR SELECT TO anon, authenticated
  USING (
    (estado_publicacion = 'activo' AND public.fn_is_verified_supplier(id_empresa))
    OR id_empresa = public.fn_current_empresa_id()
    OR public.fn_is_admin()
  );

CREATE POLICY "producto_insert_proveedor_verificado" ON public.producto
  FOR INSERT TO authenticated
  WITH CHECK (
    public.fn_is_admin()
    OR (
      id_empresa = public.fn_current_empresa_id()
      AND public.fn_has_role('proveedor')
      AND public.fn_is_verified_supplier(id_empresa)
    )
  );

CREATE POLICY "producto_update_proveedor_o_admin" ON public.producto
  FOR UPDATE TO authenticated
  USING (id_empresa = public.fn_current_empresa_id() OR public.fn_is_admin())
  WITH CHECK (id_empresa = public.fn_current_empresa_id() OR public.fn_is_admin());

-- 7. INVENTARIO
CREATE POLICY "inventario_select_publico_o_dueno_o_admin" ON public.inventario
  FOR SELECT TO anon, authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.producto p
      WHERE p.id_producto = inventario.id_producto
        AND (
          (p.estado_publicacion = 'activo' AND public.fn_is_verified_supplier(p.id_empresa))
          OR p.id_empresa = public.fn_current_empresa_id()
        )
    )
    OR public.fn_is_admin()
  );

CREATE POLICY "inventario_manage_proveedor_o_admin" ON public.inventario
  FOR ALL TO authenticated
  USING (
    public.fn_is_admin()
    OR EXISTS (
      SELECT 1 FROM public.producto p
      WHERE p.id_producto = inventario.id_producto
        AND p.id_empresa = public.fn_current_empresa_id()
        AND public.fn_is_verified_supplier(p.id_empresa)
    )
  )
  WITH CHECK (
    public.fn_is_admin()
    OR EXISTS (
      SELECT 1 FROM public.producto p
      WHERE p.id_producto = inventario.id_producto
        AND p.id_empresa = public.fn_current_empresa_id()
        AND public.fn_is_verified_supplier(p.id_empresa)
    )
  );

-- 8. PRECIO_VOLUMEN
CREATE POLICY "precio_volumen_select_publico" ON public.precio_volumen
  FOR SELECT TO anon, authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.producto p
      WHERE p.id_producto = precio_volumen.id_producto
        AND (
          (p.estado_publicacion = 'activo' AND public.fn_is_verified_supplier(p.id_empresa))
          OR p.id_empresa = public.fn_current_empresa_id()
        )
    )
    OR public.fn_is_admin()
  );

CREATE POLICY "precio_volumen_manage_proveedor_o_admin" ON public.precio_volumen
  FOR ALL TO authenticated
  USING (
    public.fn_is_admin()
    OR EXISTS (
      SELECT 1 FROM public.producto p
      WHERE p.id_producto = precio_volumen.id_producto
        AND p.id_empresa = public.fn_current_empresa_id()
        AND public.fn_is_verified_supplier(p.id_empresa)
    )
  )
  WITH CHECK (
    public.fn_is_admin()
    OR EXISTS (
      SELECT 1 FROM public.producto p
      WHERE p.id_producto = precio_volumen.id_producto
        AND p.id_empresa = public.fn_current_empresa_id()
        AND public.fn_is_verified_supplier(p.id_empresa)
    )
  );

-- 9. PROMOCION y 10. PROMOCION_PRODUCTO
CREATE POLICY "promocion_select_vigente_o_dueno_o_admin" ON public.promocion
  FOR SELECT TO anon, authenticated
  USING (
    (estado = 'activa' AND public.fn_is_verified_supplier(id_empresa))
    OR id_empresa = public.fn_current_empresa_id()
    OR public.fn_is_admin()
  );

CREATE POLICY "promocion_manage_proveedor_verificado_o_admin" ON public.promocion
  FOR ALL TO authenticated
  USING (id_empresa = public.fn_current_empresa_id() OR public.fn_is_admin())
  WITH CHECK (
    public.fn_is_admin()
    OR (
      id_empresa = public.fn_current_empresa_id()
      AND public.fn_has_role('proveedor')
      AND public.fn_is_verified_supplier(id_empresa)
    )
  );

CREATE POLICY "promocion_producto_select_publico" ON public.promocion_producto
  FOR SELECT TO anon, authenticated
  USING (TRUE);

CREATE POLICY "promocion_producto_manage_proveedor_o_admin" ON public.promocion_producto
  FOR ALL TO authenticated
  USING (
    public.fn_is_admin()
    OR EXISTS (
      SELECT 1 FROM public.promocion pr
      WHERE pr.id_promocion = promocion_producto.id_promocion
        AND pr.id_empresa = public.fn_current_empresa_id()
    )
  )
  WITH CHECK (
    public.fn_is_admin()
    OR EXISTS (
      SELECT 1 FROM public.promocion pr
      WHERE pr.id_promocion = promocion_producto.id_promocion
        AND pr.id_empresa = public.fn_current_empresa_id()
    )
  );

-- 11. SOLICITUD_COTIZACION
CREATE POLICY "solicitud_select_comprador_proveedores_verificados_o_admin" ON public.solicitud_cotizacion
  FOR SELECT TO authenticated
  USING (
    id_empresa_compradora = public.fn_current_empresa_id()
    OR (estado IN ('publicada', 'con_propuestas') AND public.fn_is_verified_supplier(public.fn_current_empresa_id()))
    OR public.fn_is_admin()
  );

CREATE POLICY "solicitud_insert_comprador" ON public.solicitud_cotizacion
  FOR INSERT TO authenticated
  WITH CHECK (
    id_empresa_compradora = public.fn_current_empresa_id()
    AND public.fn_has_role('comprador')
  );

CREATE POLICY "solicitud_update_comprador_o_admin" ON public.solicitud_cotizacion
  FOR UPDATE TO authenticated
  USING (id_empresa_compradora = public.fn_current_empresa_id() OR public.fn_is_admin())
  WITH CHECK (id_empresa_compradora = public.fn_current_empresa_id() OR public.fn_is_admin());

-- 12. COTIZACION
CREATE POLICY "cotizacion_select_partes_o_admin" ON public.cotizacion
  FOR SELECT TO authenticated
  USING (
    id_empresa_proveedora = public.fn_current_empresa_id()
    OR EXISTS (
      SELECT 1 FROM public.solicitud_cotizacion s
      WHERE s.id_solicitud = cotizacion.id_solicitud
        AND s.id_empresa_compradora = public.fn_current_empresa_id()
    )
    OR public.fn_is_admin()
  );

CREATE POLICY "cotizacion_insert_proveedor_verificado" ON public.cotizacion
  FOR INSERT TO authenticated
  WITH CHECK (
    id_empresa_proveedora = public.fn_current_empresa_id()
    AND public.fn_has_role('proveedor')
    AND public.fn_is_verified_supplier(id_empresa_proveedora)
  );

CREATE POLICY "cotizacion_update_partes_o_admin" ON public.cotizacion
  FOR UPDATE TO authenticated
  USING (
    id_empresa_proveedora = public.fn_current_empresa_id()
    OR EXISTS (
      SELECT 1 FROM public.solicitud_cotizacion s
      WHERE s.id_solicitud = cotizacion.id_solicitud
        AND s.id_empresa_compradora = public.fn_current_empresa_id()
    )
    OR public.fn_is_admin()
  );

-- 13. PEDIDO y 14. DETALLE_PEDIDO
CREATE POLICY "pedido_select_partes_o_admin" ON public.pedido
  FOR SELECT TO authenticated
  USING (
    id_empresa_compradora = public.fn_current_empresa_id()
    OR id_empresa_proveedora = public.fn_current_empresa_id()
    OR public.fn_is_admin()
  );

CREATE POLICY "pedido_update_partes_o_admin" ON public.pedido
  FOR UPDATE TO authenticated
  USING (
    id_empresa_compradora = public.fn_current_empresa_id()
    OR id_empresa_proveedora = public.fn_current_empresa_id()
    OR public.fn_is_admin()
  );

CREATE POLICY "detalle_pedido_select_partes_o_admin" ON public.detalle_pedido
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.pedido p
      WHERE p.id_pedido = detalle_pedido.id_pedido
        AND (p.id_empresa_compradora = public.fn_current_empresa_id() OR p.id_empresa_proveedora = public.fn_current_empresa_id())
    )
    OR public.fn_is_admin()
  );

-- 15. PAGO
CREATE POLICY "pago_select_partes_o_admin" ON public.pago
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.pedido p
      WHERE p.id_pedido = pago.id_pedido
        AND (p.id_empresa_compradora = public.fn_current_empresa_id() OR p.id_empresa_proveedora = public.fn_current_empresa_id())
    )
    OR public.fn_is_admin()
  );

CREATE POLICY "pago_insert_comprador" ON public.pago
  FOR INSERT TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.pedido p
      WHERE p.id_pedido = pago.id_pedido
        AND p.id_empresa_compradora = public.fn_current_empresa_id()
    )
  );

CREATE POLICY "pago_update_proveedor_o_admin" ON public.pago
  FOR UPDATE TO authenticated
  USING (
    public.fn_is_admin()
    OR EXISTS (
      SELECT 1 FROM public.pedido p
      WHERE p.id_pedido = pago.id_pedido
        AND p.id_empresa_proveedora = public.fn_current_empresa_id()
    )
  );

-- 16. ENVIO
CREATE POLICY "envio_select_partes_o_admin" ON public.envio
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.pedido p
      WHERE p.id_pedido = envio.id_pedido
        AND (p.id_empresa_compradora = public.fn_current_empresa_id() OR p.id_empresa_proveedora = public.fn_current_empresa_id())
    )
    OR public.fn_is_admin()
  );

CREATE POLICY "envio_manage_proveedor_o_admin" ON public.envio
  FOR ALL TO authenticated
  USING (
    public.fn_is_admin()
    OR EXISTS (
      SELECT 1 FROM public.pedido p
      WHERE p.id_pedido = envio.id_pedido
        AND p.id_empresa_proveedora = public.fn_current_empresa_id()
    )
  )
  WITH CHECK (
    public.fn_is_admin()
    OR EXISTS (
      SELECT 1 FROM public.pedido p
      WHERE p.id_pedido = envio.id_pedido
        AND p.id_empresa_proveedora = public.fn_current_empresa_id()
    )
  );

-- 17. NOTIFICACION
CREATE POLICY "notificacion_select_propia_o_admin" ON public.notificacion
  FOR SELECT TO authenticated
  USING (id_usuario = public.fn_current_usuario_id() OR public.fn_is_admin());

CREATE POLICY "notificacion_update_lectura_propia" ON public.notificacion
  FOR UPDATE TO authenticated
  USING (id_usuario = public.fn_current_usuario_id())
  WITH CHECK (id_usuario = public.fn_current_usuario_id());

-- 18. MENSAJE
CREATE POLICY "mensaje_select_participantes_o_admin" ON public.mensaje
  FOR SELECT TO authenticated
  USING (
    id_usuario_remitente = public.fn_current_usuario_id()
    OR id_usuario_destinatario = public.fn_current_usuario_id()
    OR public.fn_is_admin()
  );

CREATE POLICY "mensaje_insert_remitente" ON public.mensaje
  FOR INSERT TO authenticated
  WITH CHECK (id_usuario_remitente = public.fn_current_usuario_id());

CREATE POLICY "mensaje_update_lectura_destinatario" ON public.mensaje
  FOR UPDATE TO authenticated
  USING (id_usuario_destinatario = public.fn_current_usuario_id())
  WITH CHECK (id_usuario_destinatario = public.fn_current_usuario_id());

-- 19. BITACORA_ADMIN (solo admin lee e inserta; UPDATE/DELETE bloqueados por trigger)
CREATE POLICY "bitacora_select_admin" ON public.bitacora_admin
  FOR SELECT TO authenticated
  USING (public.fn_is_admin());

CREATE POLICY "bitacora_insert_admin" ON public.bitacora_admin
  FOR INSERT TO authenticated
  WITH CHECK (public.fn_is_admin() AND id_usuario_admin = public.fn_current_usuario_id());

-- 20. DATOS_FISCALES y 21. DIRECCION_ENTREGA
CREATE POLICY "datos_fiscales_manage_empresa_o_admin" ON public.datos_fiscales
  FOR ALL TO authenticated
  USING (id_empresa = public.fn_current_empresa_id() OR public.fn_is_admin())
  WITH CHECK (id_empresa = public.fn_current_empresa_id() OR public.fn_is_admin());

CREATE POLICY "direccion_entrega_manage_empresa_o_admin" ON public.direccion_entrega
  FOR ALL TO authenticated
  USING (id_empresa = public.fn_current_empresa_id() OR public.fn_is_admin())
  WITH CHECK (id_empresa = public.fn_current_empresa_id() OR public.fn_is_admin());

-- 22. CARRITO y 23. CARRITO_ITEM
CREATE POLICY "carrito_manage_propio" ON public.carrito
  FOR ALL TO authenticated
  USING (id_empresa_compradora = public.fn_current_empresa_id() OR public.fn_is_admin())
  WITH CHECK (id_empresa_compradora = public.fn_current_empresa_id() AND id_usuario = public.fn_current_usuario_id());

CREATE POLICY "carrito_item_manage_propio" ON public.carrito_item
  FOR ALL TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.carrito c
      WHERE c.id_carrito = carrito_item.id_carrito
        AND c.id_empresa_compradora = public.fn_current_empresa_id()
    )
    OR public.fn_is_admin()
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.carrito c
      WHERE c.id_carrito = carrito_item.id_carrito
        AND c.id_empresa_compradora = public.fn_current_empresa_id()
    )
  );

-- 24. RESERVA_INVENTARIO y 25. PROMOCION_USO (lectura partes/admin; escritura por RPCs SECURITY DEFINER)
CREATE POLICY "reserva_select_partes_o_admin" ON public.reserva_inventario
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.pedido p
      WHERE p.id_pedido = reserva_inventario.id_pedido
        AND (p.id_empresa_compradora = public.fn_current_empresa_id() OR p.id_empresa_proveedora = public.fn_current_empresa_id())
    )
    OR public.fn_is_admin()
  );

CREATE POLICY "promocion_uso_select_partes_o_admin" ON public.promocion_uso
  FOR SELECT TO authenticated
  USING (
    id_empresa_compradora = public.fn_current_empresa_id()
    OR EXISTS (
      SELECT 1 FROM public.promocion pr
      WHERE pr.id_promocion = promocion_uso.id_promocion
        AND pr.id_empresa = public.fn_current_empresa_id()
    )
    OR public.fn_is_admin()
  );

-- 26. DOCUMENTO_COMERCIAL
CREATE POLICY "documento_select_partes_o_admin" ON public.documento_comercial
  FOR SELECT TO authenticated
  USING (
    id_empresa = public.fn_current_empresa_id()
    OR EXISTS (
      SELECT 1 FROM public.pedido p
      WHERE p.id_pedido = documento_comercial.id_pedido
        AND (p.id_empresa_compradora = public.fn_current_empresa_id() OR p.id_empresa_proveedora = public.fn_current_empresa_id())
    )
    OR public.fn_is_admin()
  );

CREATE POLICY "documento_insert_propio" ON public.documento_comercial
  FOR INSERT TO authenticated
  WITH CHECK (id_empresa = public.fn_current_empresa_id() OR public.fn_is_admin());

-- 27. HISTORIAL_ESTADO_PEDIDO y 28. HISTORIAL_ESTADO_PAGO
CREATE POLICY "historial_pedido_select_partes_o_admin" ON public.historial_estado_pedido
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.pedido p
      WHERE p.id_pedido = historial_estado_pedido.id_pedido
        AND (p.id_empresa_compradora = public.fn_current_empresa_id() OR p.id_empresa_proveedora = public.fn_current_empresa_id())
    )
    OR public.fn_is_admin()
  );

CREATE POLICY "historial_pago_select_partes_o_admin" ON public.historial_estado_pago
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.pago pg
      JOIN public.pedido p ON p.id_pedido = pg.id_pedido
      WHERE pg.id_pago = historial_estado_pago.id_pago
        AND (p.id_empresa_compradora = public.fn_current_empresa_id() OR p.id_empresa_proveedora = public.fn_current_empresa_id())
    )
    OR public.fn_is_admin()
  );

-- 29. INCIDENCIA_DEVOLUCION
CREATE POLICY "incidencia_select_partes_o_admin" ON public.incidencia_devolucion
  FOR SELECT TO authenticated
  USING (
    id_empresa_compradora = public.fn_current_empresa_id()
    OR id_empresa_proveedora = public.fn_current_empresa_id()
    OR public.fn_is_admin()
  );

CREATE POLICY "incidencia_insert_comprador" ON public.incidencia_devolucion
  FOR INSERT TO authenticated
  WITH CHECK (
    id_empresa_compradora = public.fn_current_empresa_id()
    AND id_usuario_reporta = public.fn_current_usuario_id()
  );

CREATE POLICY "incidencia_update_proveedor_o_admin" ON public.incidencia_devolucion
  FOR UPDATE TO authenticated
  USING (id_empresa_proveedora = public.fn_current_empresa_id() OR public.fn_is_admin());

-- 30. FIRMA_TRANSACCION (lectura partes/admin; escritura exclusiva de Edge Function via service_role)
CREATE POLICY "firma_select_partes_o_admin" ON public.firma_transaccion
  FOR SELECT TO authenticated
  USING (
    id_empresa_firmante = public.fn_current_empresa_id()
    OR EXISTS (
      SELECT 1 FROM public.pedido p
      WHERE p.id_pedido = firma_transaccion.id_pedido
        AND (p.id_empresa_compradora = public.fn_current_empresa_id() OR p.id_empresa_proveedora = public.fn_current_empresa_id())
    )
    OR public.fn_is_admin()
  );
