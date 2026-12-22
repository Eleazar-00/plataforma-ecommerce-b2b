-- ============================================================================
-- MIGRACIÓN 002: RELACIONES, CLAVES FORÁNEAS, RESTRICCIONES CHECK/UNIQUE E ÍNDICES
-- ============================================================================
-- Garantiza las 21 relaciones del Apartado 4.2/4.3 y las reglas de negocio M1-M11.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. CLAVES FORÁNEAS (19 ENTIDADES ORIGINALES)
-- ----------------------------------------------------------------------------

-- Usuario -> auth.users y Empresa (Empresa 1:N Usuario)
ALTER TABLE public.usuario
  ADD CONSTRAINT fk_usuario_auth
    FOREIGN KEY (auth_user_id) REFERENCES auth.users(id) ON DELETE CASCADE,
  ADD CONSTRAINT fk_usuario_empresa
    FOREIGN KEY (id_empresa) REFERENCES public.empresa(id_empresa) ON DELETE RESTRICT;

-- Usuario_Rol (Usuario N:M Rol)
ALTER TABLE public.usuario_rol
  ADD CONSTRAINT fk_usuario_rol_usuario
    FOREIGN KEY (id_usuario) REFERENCES public.usuario(id_usuario) ON DELETE CASCADE,
  ADD CONSTRAINT fk_usuario_rol_rol
    FOREIGN KEY (id_rol) REFERENCES public.rol(id_rol) ON DELETE RESTRICT;

-- Categoria -> Categoria (auto-referencia 1:N)
ALTER TABLE public.categoria
  ADD CONSTRAINT fk_categoria_padre
    FOREIGN KEY (id_categoria_padre) REFERENCES public.categoria(id_categoria) ON DELETE RESTRICT;

-- Producto -> Empresa (1:N) y Categoria (1:N)
ALTER TABLE public.producto
  ADD CONSTRAINT fk_producto_empresa
    FOREIGN KEY (id_empresa) REFERENCES public.empresa(id_empresa) ON DELETE RESTRICT,
  ADD CONSTRAINT fk_producto_categoria
    FOREIGN KEY (id_categoria) REFERENCES public.categoria(id_categoria) ON DELETE RESTRICT;

-- Inventario -> Producto (1:1 estricto)
ALTER TABLE public.inventario
  ADD CONSTRAINT fk_inventario_producto
    FOREIGN KEY (id_producto) REFERENCES public.producto(id_producto) ON DELETE CASCADE,
  ADD CONSTRAINT uq_inventario_producto UNIQUE (id_producto);

-- Precio_Volumen -> Producto (1:N)
ALTER TABLE public.precio_volumen
  ADD CONSTRAINT fk_precio_volumen_producto
    FOREIGN KEY (id_producto) REFERENCES public.producto(id_producto) ON DELETE CASCADE;

-- Promocion -> Empresa (1:N)
ALTER TABLE public.promocion
  ADD CONSTRAINT fk_promocion_empresa
    FOREIGN KEY (id_empresa) REFERENCES public.empresa(id_empresa) ON DELETE RESTRICT;

-- Promocion_Producto (Promocion N:M Producto)
ALTER TABLE public.promocion_producto
  ADD CONSTRAINT fk_promocion_producto_promocion
    FOREIGN KEY (id_promocion) REFERENCES public.promocion(id_promocion) ON DELETE CASCADE,
  ADD CONSTRAINT fk_promocion_producto_producto
    FOREIGN KEY (id_producto) REFERENCES public.producto(id_producto) ON DELETE CASCADE;

-- Solicitud_Cotizacion -> Empresa compradora (1:N), Usuario, Categoria, Producto
ALTER TABLE public.solicitud_cotizacion
  ADD CONSTRAINT fk_solicitud_empresa_compradora
    FOREIGN KEY (id_empresa_compradora) REFERENCES public.empresa(id_empresa) ON DELETE RESTRICT,
  ADD CONSTRAINT fk_solicitud_usuario
    FOREIGN KEY (id_usuario_solicitante) REFERENCES public.usuario(id_usuario) ON DELETE SET NULL,
  ADD CONSTRAINT fk_solicitud_categoria
    FOREIGN KEY (id_categoria) REFERENCES public.categoria(id_categoria) ON DELETE SET NULL,
  ADD CONSTRAINT fk_solicitud_producto
    FOREIGN KEY (id_producto_referencia) REFERENCES public.producto(id_producto) ON DELETE SET NULL;

-- Cotizacion -> Solicitud_Cotizacion (1:N) y Empresa proveedora (1:N)
ALTER TABLE public.cotizacion
  ADD CONSTRAINT fk_cotizacion_solicitud
    FOREIGN KEY (id_solicitud) REFERENCES public.solicitud_cotizacion(id_solicitud) ON DELETE CASCADE,
  ADD CONSTRAINT fk_cotizacion_empresa_proveedora
    FOREIGN KEY (id_empresa_proveedora) REFERENCES public.empresa(id_empresa) ON DELETE RESTRICT,
  ADD CONSTRAINT fk_cotizacion_usuario
    FOREIGN KEY (id_usuario_responde) REFERENCES public.usuario(id_usuario) ON DELETE SET NULL,
  ADD CONSTRAINT fk_cotizacion_producto
    FOREIGN KEY (id_producto) REFERENCES public.producto(id_producto) ON DELETE SET NULL;

-- Pedido -> Empresa compradora (1:N), Empresa proveedora (1:N), Usuario, Cotizacion, Promocion, Direccion
ALTER TABLE public.pedido
  ADD CONSTRAINT fk_pedido_empresa_compradora
    FOREIGN KEY (id_empresa_compradora) REFERENCES public.empresa(id_empresa) ON DELETE RESTRICT,
  ADD CONSTRAINT fk_pedido_empresa_proveedora
    FOREIGN KEY (id_empresa_proveedora) REFERENCES public.empresa(id_empresa) ON DELETE RESTRICT,
  ADD CONSTRAINT fk_pedido_usuario_comprador
    FOREIGN KEY (id_usuario_comprador) REFERENCES public.usuario(id_usuario) ON DELETE SET NULL,
  ADD CONSTRAINT fk_pedido_cotizacion
    FOREIGN KEY (id_cotizacion) REFERENCES public.cotizacion(id_cotizacion) ON DELETE SET NULL,
  ADD CONSTRAINT fk_pedido_promocion
    FOREIGN KEY (id_promocion) REFERENCES public.promocion(id_promocion) ON DELETE SET NULL,
  ADD CONSTRAINT fk_pedido_direccion
    FOREIGN KEY (id_direccion_entrega) REFERENCES public.direccion_entrega(id_direccion) ON DELETE SET NULL;

-- Detalle_Pedido -> Pedido (1:N) y Producto (1:N)
ALTER TABLE public.detalle_pedido
  ADD CONSTRAINT fk_detalle_pedido
    FOREIGN KEY (id_pedido) REFERENCES public.pedido(id_pedido) ON DELETE CASCADE,
  ADD CONSTRAINT fk_detalle_producto
    FOREIGN KEY (id_producto) REFERENCES public.producto(id_producto) ON DELETE RESTRICT;

-- Pago -> Pedido (1:N) y Usuarios
ALTER TABLE public.pago
  ADD CONSTRAINT fk_pago_pedido
    FOREIGN KEY (id_pedido) REFERENCES public.pedido(id_pedido) ON DELETE RESTRICT,
  ADD CONSTRAINT fk_pago_usuario_registra
    FOREIGN KEY (id_usuario_registra) REFERENCES public.usuario(id_usuario) ON DELETE SET NULL,
  ADD CONSTRAINT fk_pago_usuario_concilia
    FOREIGN KEY (id_usuario_concilia) REFERENCES public.usuario(id_usuario) ON DELETE SET NULL;

-- Envio -> Pedido (1:N)
ALTER TABLE public.envio
  ADD CONSTRAINT fk_envio_pedido
    FOREIGN KEY (id_pedido) REFERENCES public.pedido(id_pedido) ON DELETE RESTRICT;

-- Notificacion -> Usuario (1:N)
ALTER TABLE public.notificacion
  ADD CONSTRAINT fk_notificacion_usuario
    FOREIGN KEY (id_usuario) REFERENCES public.usuario(id_usuario) ON DELETE CASCADE;

-- Mensaje -> Usuario remitente/destinatario (1:N) y contexto opcional
ALTER TABLE public.mensaje
  ADD CONSTRAINT fk_mensaje_remitente
    FOREIGN KEY (id_usuario_remitente) REFERENCES public.usuario(id_usuario) ON DELETE RESTRICT,
  ADD CONSTRAINT fk_mensaje_destinatario
    FOREIGN KEY (id_usuario_destinatario) REFERENCES public.usuario(id_usuario) ON DELETE RESTRICT,
  ADD CONSTRAINT fk_mensaje_pedido
    FOREIGN KEY (id_pedido) REFERENCES public.pedido(id_pedido) ON DELETE SET NULL,
  ADD CONSTRAINT fk_mensaje_solicitud
    FOREIGN KEY (id_solicitud) REFERENCES public.solicitud_cotizacion(id_solicitud) ON DELETE SET NULL,
  ADD CONSTRAINT fk_mensaje_producto
    FOREIGN KEY (id_producto) REFERENCES public.producto(id_producto) ON DELETE SET NULL;

-- Bitacora_Admin -> Usuario admin (1:N)
ALTER TABLE public.bitacora_admin
  ADD CONSTRAINT fk_bitacora_admin_usuario
    FOREIGN KEY (id_usuario_admin) REFERENCES public.usuario(id_usuario) ON DELETE RESTRICT;

-- ----------------------------------------------------------------------------
-- 2. CLAVES FORÁNEAS (11 TABLAS COMPLEMENTARIAS)
-- ----------------------------------------------------------------------------

ALTER TABLE public.datos_fiscales
  ADD CONSTRAINT fk_datos_fiscales_empresa
    FOREIGN KEY (id_empresa) REFERENCES public.empresa(id_empresa) ON DELETE CASCADE,
  ADD CONSTRAINT uq_datos_fiscales_empresa UNIQUE (id_empresa);

ALTER TABLE public.direccion_entrega
  ADD CONSTRAINT fk_direccion_empresa
    FOREIGN KEY (id_empresa) REFERENCES public.empresa(id_empresa) ON DELETE CASCADE;

ALTER TABLE public.carrito
  ADD CONSTRAINT fk_carrito_empresa
    FOREIGN KEY (id_empresa_compradora) REFERENCES public.empresa(id_empresa) ON DELETE CASCADE,
  ADD CONSTRAINT fk_carrito_usuario
    FOREIGN KEY (id_usuario) REFERENCES public.usuario(id_usuario) ON DELETE CASCADE;

ALTER TABLE public.carrito_item
  ADD CONSTRAINT fk_carrito_item_carrito
    FOREIGN KEY (id_carrito) REFERENCES public.carrito(id_carrito) ON DELETE CASCADE,
  ADD CONSTRAINT fk_carrito_item_producto
    FOREIGN KEY (id_producto) REFERENCES public.producto(id_producto) ON DELETE CASCADE;

ALTER TABLE public.reserva_inventario
  ADD CONSTRAINT fk_reserva_pedido
    FOREIGN KEY (id_pedido) REFERENCES public.pedido(id_pedido) ON DELETE CASCADE,
  ADD CONSTRAINT fk_reserva_producto
    FOREIGN KEY (id_producto) REFERENCES public.producto(id_producto) ON DELETE RESTRICT;

ALTER TABLE public.promocion_uso
  ADD CONSTRAINT fk_promocion_uso_promocion
    FOREIGN KEY (id_promocion) REFERENCES public.promocion(id_promocion) ON DELETE RESTRICT,
  ADD CONSTRAINT fk_promocion_uso_pedido
    FOREIGN KEY (id_pedido) REFERENCES public.pedido(id_pedido) ON DELETE CASCADE,
  ADD CONSTRAINT fk_promocion_uso_empresa
    FOREIGN KEY (id_empresa_compradora) REFERENCES public.empresa(id_empresa) ON DELETE RESTRICT;

ALTER TABLE public.documento_comercial
  ADD CONSTRAINT fk_documento_empresa
    FOREIGN KEY (id_empresa) REFERENCES public.empresa(id_empresa) ON DELETE RESTRICT,
  ADD CONSTRAINT fk_documento_usuario
    FOREIGN KEY (id_usuario_subio) REFERENCES public.usuario(id_usuario) ON DELETE SET NULL,
  ADD CONSTRAINT fk_documento_pedido
    FOREIGN KEY (id_pedido) REFERENCES public.pedido(id_pedido) ON DELETE SET NULL,
  ADD CONSTRAINT fk_documento_pago
    FOREIGN KEY (id_pago) REFERENCES public.pago(id_pago) ON DELETE SET NULL;

ALTER TABLE public.historial_estado_pedido
  ADD CONSTRAINT fk_historial_pedido
    FOREIGN KEY (id_pedido) REFERENCES public.pedido(id_pedido) ON DELETE CASCADE,
  ADD CONSTRAINT fk_historial_pedido_actor
    FOREIGN KEY (id_usuario_actor) REFERENCES public.usuario(id_usuario) ON DELETE SET NULL;

ALTER TABLE public.historial_estado_pago
  ADD CONSTRAINT fk_historial_pago
    FOREIGN KEY (id_pago) REFERENCES public.pago(id_pago) ON DELETE CASCADE,
  ADD CONSTRAINT fk_historial_pago_actor
    FOREIGN KEY (id_usuario_actor) REFERENCES public.usuario(id_usuario) ON DELETE SET NULL;

ALTER TABLE public.incidencia_devolucion
  ADD CONSTRAINT fk_incidencia_pedido
    FOREIGN KEY (id_pedido) REFERENCES public.pedido(id_pedido) ON DELETE RESTRICT,
  ADD CONSTRAINT fk_incidencia_compradora
    FOREIGN KEY (id_empresa_compradora) REFERENCES public.empresa(id_empresa) ON DELETE RESTRICT,
  ADD CONSTRAINT fk_incidencia_proveedora
    FOREIGN KEY (id_empresa_proveedora) REFERENCES public.empresa(id_empresa) ON DELETE RESTRICT,
  ADD CONSTRAINT fk_incidencia_reporta
    FOREIGN KEY (id_usuario_reporta) REFERENCES public.usuario(id_usuario) ON DELETE RESTRICT,
  ADD CONSTRAINT fk_incidencia_resuelve
    FOREIGN KEY (id_usuario_resuelve) REFERENCES public.usuario(id_usuario) ON DELETE SET NULL;

ALTER TABLE public.firma_transaccion
  ADD CONSTRAINT fk_firma_pedido
    FOREIGN KEY (id_pedido) REFERENCES public.pedido(id_pedido) ON DELETE RESTRICT,
  ADD CONSTRAINT fk_firma_cotizacion
    FOREIGN KEY (id_cotizacion) REFERENCES public.cotizacion(id_cotizacion) ON DELETE SET NULL,
  ADD CONSTRAINT fk_firma_usuario
    FOREIGN KEY (id_usuario_firmante) REFERENCES public.usuario(id_usuario) ON DELETE RESTRICT,
  ADD CONSTRAINT fk_firma_empresa
    FOREIGN KEY (id_empresa_firmante) REFERENCES public.empresa(id_empresa) ON DELETE RESTRICT;

-- ----------------------------------------------------------------------------
-- 3. RESTRICCIONES UNIQUE Y CHECK (REGLAS DE NEGOCIO M1-M11 Y 2.1.12)
-- ----------------------------------------------------------------------------

-- Empresa
ALTER TABLE public.empresa
  ADD CONSTRAINT uq_empresa_rfc UNIQUE (rfc),
  ADD CONSTRAINT chk_empresa_rfc_formato
    CHECK (rfc ~ '^[A-ZÑ&]{3,4}[0-9]{6}[A-Z0-9]{3}$'),
  ADD CONSTRAINT chk_empresa_estado_verificacion
    CHECK (estado_verificacion IN ('no_aplica', 'pendiente', 'verificado', 'rechazado', 'suspendido'));

-- Usuario
ALTER TABLE public.usuario
  ADD CONSTRAINT uq_usuario_correo UNIQUE (correo),
  ADD CONSTRAINT chk_usuario_estado
    CHECK (estado IN ('activo', 'pendiente', 'suspendido', 'inactivo'));

-- Rol y Usuario_Rol
ALTER TABLE public.rol
  ADD CONSTRAINT uq_rol_nombre UNIQUE (nombre_rol),
  ADD CONSTRAINT chk_rol_nombre
    CHECK (nombre_rol IN ('comprador', 'proveedor', 'admin'));

ALTER TABLE public.usuario_rol
  ADD CONSTRAINT uq_usuario_rol_par UNIQUE (id_usuario, id_rol);

-- Categoria
ALTER TABLE public.categoria
  ADD CONSTRAINT uq_categoria_slug UNIQUE (slug),
  ADD CONSTRAINT chk_categoria_estado CHECK (estado IN ('activa', 'inactiva')),
  ADD CONSTRAINT chk_categoria_no_autopadre CHECK (id_categoria_padre IS NULL OR id_categoria_padre <> id_categoria);

-- Producto
ALTER TABLE public.producto
  ADD CONSTRAINT chk_producto_cantidad_minima CHECK (cantidad_minima >= 1),
  ADD CONSTRAINT chk_producto_estado_publicacion
    CHECK (estado_publicacion IN ('pendiente_aprobacion', 'activo', 'inactivo', 'rechazado')),
  ADD CONSTRAINT chk_producto_tasa_iva CHECK (tasa_iva >= 0 AND tasa_iva <= 1);

-- Inventario
ALTER TABLE public.inventario
  ADD CONSTRAINT chk_inventario_existencias CHECK (existencias_disponibles >= 0),
  ADD CONSTRAINT chk_inventario_reservadas CHECK (unidades_reservadas >= 0);

-- Precio_Volumen
ALTER TABLE public.precio_volumen
  ADD CONSTRAINT chk_precio_volumen_min CHECK (cantidad_minima >= 1),
  ADD CONSTRAINT chk_precio_volumen_rango CHECK (cantidad_maxima IS NULL OR cantidad_maxima >= cantidad_minima),
  ADD CONSTRAINT chk_precio_volumen_unitario CHECK (precio_unitario > 0);

-- Promocion y Promocion_Producto
ALTER TABLE public.promocion
  ADD CONSTRAINT uq_promocion_codigo_cupon UNIQUE (codigo_cupon),
  ADD CONSTRAINT chk_promocion_tipo CHECK (tipo_descuento IN ('porcentaje', 'monto_fijo', 'volumen_adicional')),
  ADD CONSTRAINT chk_promocion_valor CHECK (
    (tipo_descuento = 'porcentaje' AND valor_descuento > 0 AND valor_descuento < 100)
    OR (tipo_descuento IN ('monto_fijo', 'volumen_adicional') AND valor_descuento > 0)
  ),
  ADD CONSTRAINT chk_promocion_vigencia CHECK (fecha_fin > fecha_inicio),
  ADD CONSTRAINT chk_promocion_limite CHECK (limite_usos IS NULL OR limite_usos >= 1),
  ADD CONSTRAINT chk_promocion_usos CHECK (usos_actuales >= 0),
  ADD CONSTRAINT chk_promocion_estado CHECK (estado IN ('programada', 'activa', 'pausada', 'vencida', 'agotada', 'suspendida'));

ALTER TABLE public.promocion_producto
  ADD CONSTRAINT uq_promocion_producto_par UNIQUE (id_promocion, id_producto);

ALTER TABLE public.promocion_uso
  ADD CONSTRAINT uq_promocion_uso_un_cupon_por_pedido UNIQUE (id_pedido),
  ADD CONSTRAINT chk_promocion_uso_monto CHECK (monto_descuento > 0);

-- Solicitud_Cotizacion (2.1.12)
ALTER TABLE public.solicitud_cotizacion
  ADD CONSTRAINT chk_solicitud_cantidad CHECK (cantidad >= 1),
  ADD CONSTRAINT chk_solicitud_estado
    CHECK (estado IN ('publicada', 'con_propuestas', 'aceptada', 'rechazada', 'vencida', 'cerrada'));

-- Cotizacion (2.1.12)
ALTER TABLE public.cotizacion
  ADD CONSTRAINT chk_cotizacion_precio CHECK (precio_ofertado > 0),
  ADD CONSTRAINT chk_cotizacion_envio CHECK (costo_envio >= 0),
  ADD CONSTRAINT chk_cotizacion_estado
    CHECK (estado IN ('enviada', 'aceptada', 'rechazada', 'vencida', 'cerrada'));

-- Pedido (2.1.12)
ALTER TABLE public.pedido
  ADD CONSTRAINT uq_pedido_folio UNIQUE (folio),
  ADD CONSTRAINT chk_pedido_empresas_distintas CHECK (id_empresa_compradora <> id_empresa_proveedora),
  ADD CONSTRAINT chk_pedido_origen CHECK (origen_pedido IN ('compra_directa', 'cotizacion')),
  ADD CONSTRAINT chk_pedido_importes CHECK (
    subtotal >= 0 AND descuento >= 0 AND envio >= 0 AND iva >= 0 AND total > 0
  ),
  ADD CONSTRAINT chk_pedido_estado CHECK (
    estado IN (
      'pendiente_pago',
      'pagado',
      'en_preparacion',
      'enviado',
      'entregado',
      'cerrado',
      'cancelado',
      'en_devolucion',
      'reembolsado'
    )
  );

-- Detalle_Pedido
ALTER TABLE public.detalle_pedido
  ADD CONSTRAINT chk_detalle_cantidad CHECK (cantidad >= 1),
  ADD CONSTRAINT chk_detalle_precio CHECK (precio_unitario > 0),
  ADD CONSTRAINT chk_detalle_subtotal CHECK (subtotal > 0);

-- Pago (M7)
ALTER TABLE public.pago
  ADD CONSTRAINT chk_pago_metodo CHECK (metodo_pago IN ('transferencia', 'deposito', 'pasarela_externa')),
  ADD CONSTRAINT chk_pago_monto CHECK (monto > 0),
  ADD CONSTRAINT chk_pago_estado CHECK (estado IN ('pendiente', 'confirmado', 'rechazado', 'reembolsado'));

-- Envio (M8)
ALTER TABLE public.envio
  ADD CONSTRAINT chk_envio_costo CHECK (costo_envio >= 0),
  ADD CONSTRAINT chk_envio_estado CHECK (estado IN ('en_preparacion', 'enviado', 'entregado', 'incidencia')),
  ADD CONSTRAINT chk_envio_guia_obligatoria CHECK (
    estado <> 'enviado' OR (transportista IS NOT NULL AND length(trim(transportista)) > 0 AND numero_guia IS NOT NULL AND length(trim(numero_guia)) > 0)
  );

-- Mensaje (M11: vinculado a contexto comercial y remitente != destinatario)
ALTER TABLE public.mensaje
  ADD CONSTRAINT chk_mensaje_usuarios_distintos CHECK (id_usuario_remitente <> id_usuario_destinatario),
  ADD CONSTRAINT chk_mensaje_contexto_obligatorio
    CHECK (id_pedido IS NOT NULL OR id_solicitud IS NOT NULL OR id_producto IS NOT NULL);

-- Datos_Fiscales (M9)
ALTER TABLE public.datos_fiscales
  ADD CONSTRAINT chk_datos_fiscales_rfc CHECK (rfc ~ '^[A-ZÑ&]{3,4}[0-9]{6}[A-Z0-9]{3}$'),
  ADD CONSTRAINT chk_datos_fiscales_cp CHECK (codigo_postal ~ '^[0-9]{5}$'),
  ADD CONSTRAINT chk_datos_fiscales_iva CHECK (tasa_iva_defecto >= 0 AND tasa_iva_defecto <= 1);

-- Carrito y Carrito_Item (M5)
ALTER TABLE public.carrito
  ADD CONSTRAINT chk_carrito_estado CHECK (estado IN ('activo', 'convertido', 'abandonado'));

ALTER TABLE public.carrito_item
  ADD CONSTRAINT uq_carrito_item_producto_variante UNIQUE (id_carrito, id_producto, variante),
  ADD CONSTRAINT chk_carrito_item_cantidad CHECK (cantidad >= 1);

-- Reserva_Inventario
ALTER TABLE public.reserva_inventario
  ADD CONSTRAINT chk_reserva_cantidad CHECK (cantidad_reservada >= 1),
  ADD CONSTRAINT chk_reserva_estado CHECK (estado IN ('activa', 'confirmada', 'liberada', 'vencida'));

-- Documento_Comercial
ALTER TABLE public.documento_comercial
  ADD CONSTRAINT chk_documento_tipo CHECK (
    tipo_documento IN ('verificacion_proveedor', 'comprobante_pago', 'factura_pdf', 'factura_xml', 'evidencia_incidencia')
  ),
  ADD CONSTRAINT chk_documento_revision CHECK (estado_revision IN ('pendiente', 'aprobado', 'rechazado'));

-- Incidencia_Devolucion
ALTER TABLE public.incidencia_devolucion
  ADD CONSTRAINT chk_incidencia_tipo CHECK (tipo_incidencia IN ('danos', 'faltantes', 'producto_incorrecto', 'devolucion', 'otra')),
  ADD CONSTRAINT chk_incidencia_estado CHECK (estado IN ('abierta', 'en_revision', 'aprobada', 'rechazada', 'reembolsada', 'cerrada'));

-- Firma_Transaccion
ALTER TABLE public.firma_transaccion
  ADD CONSTRAINT chk_firma_tipo_operacion CHECK (
    tipo_operacion IN ('confirmacion_pedido_directo', 'aceptacion_cotizacion', 'confirmacion_proveedor')
  ),
  ADD CONSTRAINT chk_firma_hash_hex CHECK (hash_sha256 ~ '^[0-9a-f]{64}$'),
  ADD CONSTRAINT chk_firma_estado CHECK (estado_verificacion IN ('valida', 'invalida', 'pendiente'));

-- ----------------------------------------------------------------------------
-- 4. ÍNDICES DE RENDIMIENTO Y BÚSQUEDA (M3, M6, M10, M11)
-- ----------------------------------------------------------------------------

CREATE INDEX IF NOT EXISTS idx_usuario_empresa ON public.usuario(id_empresa);
CREATE INDEX IF NOT EXISTS idx_usuario_rol_usuario ON public.usuario_rol(id_usuario);
CREATE INDEX IF NOT EXISTS idx_usuario_rol_rol ON public.usuario_rol(id_rol);

CREATE INDEX IF NOT EXISTS idx_empresa_verificacion ON public.empresa(estado_verificacion);
CREATE INDEX IF NOT EXISTS idx_empresa_ubicacion ON public.empresa(estado, ciudad);

CREATE INDEX IF NOT EXISTS idx_categoria_padre ON public.categoria(id_categoria_padre);

CREATE INDEX IF NOT EXISTS idx_producto_empresa ON public.producto(id_empresa);
CREATE INDEX IF NOT EXISTS idx_producto_categoria ON public.producto(id_categoria);
CREATE INDEX IF NOT EXISTS idx_producto_estado ON public.producto(estado_publicacion);
CREATE INDEX IF NOT EXISTS idx_producto_minimo ON public.producto(cantidad_minima);
CREATE INDEX IF NOT EXISTS idx_producto_nombre_trgm ON public.producto USING GIN (nombre gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_producto_palabras_clave ON public.producto USING GIN (palabras_clave);

CREATE INDEX IF NOT EXISTS idx_precio_volumen_producto ON public.precio_volumen(id_producto, cantidad_minima);

CREATE INDEX IF NOT EXISTS idx_promocion_empresa_estado ON public.promocion(id_empresa, estado);
CREATE INDEX IF NOT EXISTS idx_promocion_vigencia ON public.promocion(fecha_inicio, fecha_fin);

CREATE INDEX IF NOT EXISTS idx_solicitud_compradora ON public.solicitud_cotizacion(id_empresa_compradora, estado);
CREATE INDEX IF NOT EXISTS idx_solicitud_categoria ON public.solicitud_cotizacion(id_categoria, estado);
CREATE INDEX IF NOT EXISTS idx_cotizacion_solicitud ON public.cotizacion(id_solicitud, estado);
CREATE INDEX IF NOT EXISTS idx_cotizacion_proveedora ON public.cotizacion(id_empresa_proveedora, estado);

CREATE INDEX IF NOT EXISTS idx_pedido_compradora ON public.pedido(id_empresa_compradora, fecha_pedido DESC);
CREATE INDEX IF NOT EXISTS idx_pedido_proveedora ON public.pedido(id_empresa_proveedora, fecha_pedido DESC);
CREATE INDEX IF NOT EXISTS idx_pedido_estado ON public.pedido(estado);
CREATE INDEX IF NOT EXISTS idx_detalle_pedido_pedido ON public.detalle_pedido(id_pedido);

CREATE INDEX IF NOT EXISTS idx_pago_pedido ON public.pago(id_pedido, estado);
CREATE INDEX IF NOT EXISTS idx_envio_pedido ON public.envio(id_pedido, estado);
CREATE INDEX IF NOT EXISTS idx_notificacion_usuario ON public.notificacion(id_usuario, estado_lectura, fecha DESC);
CREATE INDEX IF NOT EXISTS idx_mensaje_destinatario ON public.mensaje(id_usuario_destinatario, estado_lectura, fecha DESC);
CREATE INDEX IF NOT EXISTS idx_mensaje_remitente ON public.mensaje(id_usuario_remitente, fecha DESC);
CREATE INDEX IF NOT EXISTS idx_bitacora_fecha ON public.bitacora_admin(fecha_hora DESC);

CREATE INDEX IF NOT EXISTS idx_carrito_empresa_activo ON public.carrito(id_empresa_compradora) WHERE estado = 'activo';
CREATE INDEX IF NOT EXISTS idx_reserva_expira ON public.reserva_inventario(expira_en) WHERE estado = 'activa';
CREATE INDEX IF NOT EXISTS idx_firma_pedido ON public.firma_transaccion(id_pedido, fecha_aceptacion DESC);
