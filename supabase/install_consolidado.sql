-- TRIMEXI.COM — SCRIPT SQL CONSOLIDADO (MIGRACIONES 001 A 009)


-- >>> INICIO: 20261205000100_001_initial_schema.sql <<<

-- ============================================================================
-- MIGRACIÓN 001: ESQUEMA INICIAL DE TRIMEXI.COM
-- ============================================================================
-- Incluye:
--   - Las 19 entidades originales del Modelo Entidad-Relación (Apartados 4.1 y 4.3)
--   - 11 tablas complementarias justificadas para operación real B2B (M1-M11 y Sec. 9)
-- Nota de seguridad (M1 / Sec. 4):
--   Las contraseñas se administran exclusivamente mediante Supabase Auth (`auth.users`).
--   La tabla `public.usuario` enlaza `auth_user_id` a `auth.users(id)` y no almacena
--   contraseñas ni hashes duplicados.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- ============================================================================
-- BLOQUE A: 19 ENTIDADES ORIGINALES DEL MODELO ENTIDAD-RELACIÓN (4.1 / 4.3)
-- ============================================================================

-- 1. Empresa
CREATE TABLE IF NOT EXISTS public.empresa (
  id_empresa           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  razon_social         VARCHAR(200) NOT NULL,
  nombre_comercial     VARCHAR(160) NOT NULL,
  rfc                  VARCHAR(13)  NOT NULL,
  telefono             VARCHAR(30)  NOT NULL,
  direccion            TEXT         NOT NULL,
  ciudad               VARCHAR(100) NOT NULL,
  estado               VARCHAR(100) NOT NULL,
  estado_verificacion  VARCHAR(30)  NOT NULL DEFAULT 'no_aplica',
  -- Atributos operativos adicionales (M1, M2, M10)
  descripcion          TEXT,
  logo_url             TEXT,
  es_comprador         BOOLEAN      NOT NULL DEFAULT TRUE,
  es_proveedor         BOOLEAN      NOT NULL DEFAULT FALSE,
  motivo_rechazo       TEXT,
  verificada_en        TIMESTAMPTZ,
  created_at           TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  updated_at           TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE public.empresa IS 'Entidad 2 (MER 4.1/4.3): Empresas compradoras, proveedoras o de rol dual.';

-- 2. Usuario (vinculado a Supabase Auth)
CREATE TABLE IF NOT EXISTS public.usuario (
  id_usuario           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  auth_user_id         UUID UNIQUE,
  id_empresa           UUID,
  nombre               VARCHAR(160) NOT NULL,
  correo               VARCHAR(255) NOT NULL,
  estado               VARCHAR(30)  NOT NULL DEFAULT 'activo',
  fecha_registro       TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  ultimo_acceso        TIMESTAMPTZ,
  -- Atributos operativos adicionales (M1, M11)
  telefono             VARCHAR(30),
  acepta_promociones   BOOLEAN      NOT NULL DEFAULT TRUE,
  updated_at           TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE public.usuario IS 'Entidad 1 (MER 4.1/4.3): Perfil de usuario empresarial enlazado a auth.users (contraseñas gestionadas exclusivamente por Supabase Auth).';

-- 3. Rol
CREATE TABLE IF NOT EXISTS public.rol (
  id_rol               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nombre_rol           VARCHAR(40)  NOT NULL,
  descripcion          TEXT         NOT NULL
);

COMMENT ON TABLE public.rol IS 'Entidad 3 (MER 4.1/4.3): Catálogo de roles RBAC (comprador, proveedor, admin).';

-- 4. Usuario_Rol (relación N:M Usuario - Rol)
CREATE TABLE IF NOT EXISTS public.usuario_rol (
  id_usuario_rol       UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  id_usuario           UUID NOT NULL,
  id_rol               UUID NOT NULL,
  asignado_en          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE public.usuario_rol IS 'Entidad 4 (MER 4.1/4.3): Asignación N:M entre usuarios y roles (soporta rol dual).';

-- 5. Categoria (jerárquica)
CREATE TABLE IF NOT EXISTS public.categoria (
  id_categoria         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  id_categoria_padre   UUID,
  nombre               VARCHAR(120) NOT NULL,
  slug                 VARCHAR(140) NOT NULL,
  descripcion          TEXT,
  icono                VARCHAR(40),
  estado               VARCHAR(20)  NOT NULL DEFAULT 'activa',
  created_at           TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  updated_at           TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE public.categoria IS 'Entidad 5 (MER 4.1/4.3): Categorías y subcategorías jerárquicas del catálogo B2B.';

-- 6. Producto
CREATE TABLE IF NOT EXISTS public.producto (
  id_producto          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  id_empresa           UUID         NOT NULL,
  id_categoria         UUID         NOT NULL,
  nombre               VARCHAR(200) NOT NULL,
  descripcion          TEXT         NOT NULL,
  imagenes             JSONB        NOT NULL DEFAULT '[]'::jsonb,
  variantes            JSONB        NOT NULL DEFAULT '[]'::jsonb,
  cantidad_minima      INTEGER      NOT NULL DEFAULT 1,
  estado_publicacion   VARCHAR(30)  NOT NULL DEFAULT 'pendiente_aprobacion',
  -- Atributos operativos adicionales (M2, M3, M9)
  sku                  VARCHAR(80),
  palabras_clave       TEXT[]       NOT NULL DEFAULT '{}',
  unidad_medida        VARCHAR(40)  NOT NULL DEFAULT 'pieza',
  tasa_iva             NUMERIC(5,4) NOT NULL DEFAULT 0.1600,
  precio_incluye_iva   BOOLEAN      NOT NULL DEFAULT FALSE,
  popularidad          INTEGER      NOT NULL DEFAULT 0,
  motivo_moderacion    TEXT,
  created_at           TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  updated_at           TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE public.producto IS 'Entidad 6 (MER 4.1/4.3): Fichas técnicas de productos publicados por proveedores verificados.';

-- 7. Inventario (1:1 con Producto)
CREATE TABLE IF NOT EXISTS public.inventario (
  id_inventario          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  id_producto            UUID        NOT NULL,
  existencias_disponibles INTEGER    NOT NULL DEFAULT 0,
  unidades_reservadas    INTEGER     NOT NULL DEFAULT 0,
  fecha_actualizacion    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE public.inventario IS 'Entidad 7 (MER 4.1/4.3): Control 1:1 de existencias disponibles y unidades reservadas por producto.';

-- 8. Precio_Volumen (1:N con Producto)
CREATE TABLE IF NOT EXISTS public.precio_volumen (
  id_precio            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  id_producto          UUID           NOT NULL,
  cantidad_minima      INTEGER        NOT NULL,
  cantidad_maxima      INTEGER,
  precio_unitario      NUMERIC(12,2)  NOT NULL,
  observacion          VARCHAR(180),
  created_at           TIMESTAMPTZ    NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE public.precio_volumen IS 'Entidad 8 (MER 4.1/4.3): Tabla de precios escalonados por tramos de volumen sin traslapes.';

-- 9. Promocion
CREATE TABLE IF NOT EXISTS public.promocion (
  id_promocion         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  id_empresa           UUID           NOT NULL,
  nombre               VARCHAR(160)   NOT NULL,
  tipo_descuento       VARCHAR(30)    NOT NULL,
  valor_descuento      NUMERIC(12,2)  NOT NULL,
  codigo_cupon         VARCHAR(60),
  fecha_inicio         TIMESTAMPTZ    NOT NULL,
  fecha_fin            TIMESTAMPTZ    NOT NULL,
  limite_usos          INTEGER,
  estado               VARCHAR(30)    NOT NULL DEFAULT 'programada',
  -- Atributos operativos adicionales (M4)
  descripcion          TEXT,
  monto_minimo         NUMERIC(12,2)  NOT NULL DEFAULT 0.00,
  cantidad_minima_req  INTEGER        NOT NULL DEFAULT 1,
  usos_actuales        INTEGER        NOT NULL DEFAULT 0,
  aplica_todo_catalogo BOOLEAN        NOT NULL DEFAULT FALSE,
  created_at           TIMESTAMPTZ    NOT NULL DEFAULT NOW(),
  updated_at           TIMESTAMPTZ    NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE public.promocion IS 'Entidad 9 (MER 4.1/4.3): Promociones temporales, descuentos por volumen y cupones por proveedor.';

-- 10. Promocion_Producto (N:M Promocion - Producto)
CREATE TABLE IF NOT EXISTS public.promocion_producto (
  id_promocion_producto UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  id_promocion          UUID NOT NULL,
  id_producto           UUID NOT NULL
);

COMMENT ON TABLE public.promocion_producto IS 'Entidad 10 (MER 4.1/4.3): Relación N:M entre promociones y productos elegibles.';

-- 11. Solicitud_Cotizacion
CREATE TABLE IF NOT EXISTS public.solicitud_cotizacion (
  id_solicitud           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  id_empresa_compradora  UUID        NOT NULL,
  id_usuario_solicitante UUID,
  id_categoria           UUID,
  id_producto_referencia UUID,
  producto_solicitado    VARCHAR(200) NOT NULL,
  cantidad               INTEGER      NOT NULL,
  especificaciones       TEXT         NOT NULL,
  destino                TEXT         NOT NULL,
  fecha_deseada          DATE         NOT NULL,
  fecha_limite           TIMESTAMPTZ,
  estado                 VARCHAR(30)  NOT NULL DEFAULT 'publicada',
  created_at             TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  updated_at             TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE public.solicitud_cotizacion IS 'Entidad 11 (MER 4.1/4.3): Solicitudes de cotización (RFQ) publicadas por empresas compradoras.';

-- 12. Cotizacion
CREATE TABLE IF NOT EXISTS public.cotizacion (
  id_cotizacion          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  id_solicitud           UUID           NOT NULL,
  id_empresa_proveedora  UUID           NOT NULL,
  id_usuario_responde    UUID,
  id_producto            UUID,
  precio_ofertado        NUMERIC(12,2)  NOT NULL,
  costo_envio            NUMERIC(12,2)  NOT NULL DEFAULT 0.00,
  plazo_entrega          VARCHAR(120)   NOT NULL,
  fecha_vigencia         TIMESTAMPTZ    NOT NULL,
  condiciones_comerciales TEXT,
  estado                 VARCHAR(30)    NOT NULL DEFAULT 'enviada',
  created_at             TIMESTAMPTZ    NOT NULL DEFAULT NOW(),
  updated_at             TIMESTAMPTZ    NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE public.cotizacion IS 'Entidad 12 (MER 4.1/4.3): Propuestas comerciales enviadas por proveedores verificados.';

-- 13. Pedido (siempre corresponde a un solo proveedor)
CREATE TABLE IF NOT EXISTS public.pedido (
  id_pedido              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  folio                  VARCHAR(40)    NOT NULL,
  id_empresa_compradora  UUID           NOT NULL,
  id_empresa_proveedora  UUID           NOT NULL,
  id_usuario_comprador   UUID,
  id_cotizacion          UUID,
  id_promocion           UUID,
  id_direccion_entrega   UUID,
  origen_pedido          VARCHAR(20)    NOT NULL DEFAULT 'compra_directa',
  subtotal               NUMERIC(14,2)  NOT NULL DEFAULT 0.00,
  descuento              NUMERIC(14,2)  NOT NULL DEFAULT 0.00,
  envio                  NUMERIC(14,2)  NOT NULL DEFAULT 0.00,
  tasa_iva_aplicada      NUMERIC(5,4)   NOT NULL DEFAULT 0.1600,
  iva                    NUMERIC(14,2)  NOT NULL DEFAULT 0.00,
  total                  NUMERIC(14,2)  NOT NULL DEFAULT 0.00,
  estado                 VARCHAR(30)    NOT NULL DEFAULT 'pendiente_pago',
  fecha_pedido           TIMESTAMPTZ    NOT NULL DEFAULT NOW(),
  fecha_limite_pago      TIMESTAMPTZ,
  datos_fiscales_snapshot JSONB,
  direccion_entrega_snapshot JSONB,
  condiciones_acordadas  TEXT,
  motivo_cancelacion     TEXT,
  confirmado_recepcion_en TIMESTAMPTZ,
  updated_at             TIMESTAMPTZ    NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE public.pedido IS 'Entidad 13 (MER 4.1/4.3): Pedidos formales independientes por proveedor con importes y condiciones fiscales congeladas.';

-- 14. Detalle_Pedido
CREATE TABLE IF NOT EXISTS public.detalle_pedido (
  id_detalle             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  id_pedido              UUID           NOT NULL,
  id_producto            UUID,
  nombre_producto_snapshot VARCHAR(200) NOT NULL,
  variante               VARCHAR(160),
  cantidad               INTEGER        NOT NULL,
  precio_unitario        NUMERIC(12,2)  NOT NULL,
  subtotal               NUMERIC(14,2)  NOT NULL
);

COMMENT ON TABLE public.detalle_pedido IS 'Entidad 14 (MER 4.1/4.3): Líneas de producto con precio unitario congelado por pedido.';

-- 15. Pago
CREATE TABLE IF NOT EXISTS public.pago (
  id_pago                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  id_pedido              UUID           NOT NULL,
  id_usuario_registra    UUID,
  id_usuario_concilia    UUID,
  metodo_pago            VARCHAR(40)    NOT NULL,
  monto                  NUMERIC(14,2)  NOT NULL,
  referencia             VARCHAR(120)   NOT NULL,
  comprobante            TEXT,
  estado                 VARCHAR(30)    NOT NULL DEFAULT 'pendiente',
  motivo_rechazo         TEXT,
  fecha_pago             TIMESTAMPTZ    NOT NULL DEFAULT NOW(),
  fecha_conciliacion     TIMESTAMPTZ,
  updated_at             TIMESTAMPTZ    NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE public.pago IS 'Entidad 15 (MER 4.1/4.3): Registro y conciliación de transferencias/depósitos V1 (sin almacenar datos de tarjetas).';

-- 16. Envio
CREATE TABLE IF NOT EXISTS public.envio (
  id_envio               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  id_pedido              UUID           NOT NULL,
  direccion_entrega      TEXT           NOT NULL,
  transportista          VARCHAR(140),
  numero_guia            VARCHAR(120),
  costo_envio            NUMERIC(12,2)  NOT NULL DEFAULT 0.00,
  fecha_estimada         DATE,
  estado                 VARCHAR(30)    NOT NULL DEFAULT 'en_preparacion',
  fecha_envio            TIMESTAMPTZ,
  fecha_entrega          TIMESTAMPTZ,
  observaciones          TEXT,
  created_at             TIMESTAMPTZ    NOT NULL DEFAULT NOW(),
  updated_at             TIMESTAMPTZ    NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE public.envio IS 'Entidad 16 (MER 4.1/4.3): Registro de transporte externo, guía y estados logísticos sin GPS en tiempo real.';

-- 17. Notificacion
CREATE TABLE IF NOT EXISTS public.notificacion (
  id_notificacion        UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  id_usuario             UUID         NOT NULL,
  tipo_evento            VARCHAR(60)  NOT NULL,
  titulo                 VARCHAR(180),
  contenido              TEXT         NOT NULL,
  es_critica             BOOLEAN      NOT NULL DEFAULT TRUE,
  referencia_tipo        VARCHAR(40),
  referencia_id          UUID,
  estado_lectura         BOOLEAN      NOT NULL DEFAULT FALSE,
  fecha                  TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE public.notificacion IS 'Entidad 17 (MER 4.1/4.3): Notificaciones internas automáticas por eventos de M1 a M10.';

-- 18. Mensaje
CREATE TABLE IF NOT EXISTS public.mensaje (
  id_mensaje             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  id_usuario_remitente   UUID         NOT NULL,
  id_usuario_destinatario UUID        NOT NULL,
  id_pedido              UUID,
  id_solicitud           UUID,
  id_producto            UUID,
  contenido              TEXT         NOT NULL,
  fecha                  TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  estado_lectura         BOOLEAN      NOT NULL DEFAULT FALSE
);

COMMENT ON TABLE public.mensaje IS 'Entidad 18 (MER 4.1/4.3): Mensajería directa B2B vinculada a producto, solicitud o pedido.';

-- 19. Bitacora_Admin (inmutable / solo lectura histórica)
CREATE TABLE IF NOT EXISTS public.bitacora_admin (
  id_bitacora            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  id_usuario_admin       UUID         NOT NULL,
  accion                 VARCHAR(100) NOT NULL,
  entidad_afectada       VARCHAR(80)  NOT NULL,
  id_registro_afectado   TEXT         NOT NULL,
  motivo                 TEXT         NOT NULL,
  detalles               JSONB,
  fecha_hora             TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE public.bitacora_admin IS 'Entidad 19 (MER 4.1/4.3): Bitácora de auditoría administrativa inmutable.';

-- ============================================================================
-- BLOQUE B: TABLAS COMPLEMENTARIAS JUSTIFICADAS (M1, M4, M5, M6, M7, M8, M9, M10, SEC. 9)
-- ============================================================================

-- 20. Datos_Fiscales (M9 - perfil fiscal completo del comprador/empresa en México)
CREATE TABLE IF NOT EXISTS public.datos_fiscales (
  id_datos_fiscales      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  id_empresa             UUID         NOT NULL,
  rfc                    VARCHAR(13)  NOT NULL,
  razon_social           VARCHAR(200) NOT NULL,
  regimen_fiscal         VARCHAR(120) NOT NULL,
  codigo_postal          VARCHAR(5)   NOT NULL,
  uso_cfdi               VARCHAR(100) NOT NULL,
  pais_fiscal            VARCHAR(60)  NOT NULL DEFAULT 'México',
  tasa_iva_defecto       NUMERIC(5,4) NOT NULL DEFAULT 0.1600,
  correo_facturacion     VARCHAR(255),
  created_at             TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  updated_at             TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE public.datos_fiscales IS 'Tabla complementaria (M9): Perfil fiscal territorial completo (RFC, régimen, CP, uso CFDI).';

-- 21. Direccion_Entrega (M8 - múltiples direcciones de entrega por empresa compradora)
CREATE TABLE IF NOT EXISTS public.direccion_entrega (
  id_direccion           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  id_empresa             UUID         NOT NULL,
  alias                  VARCHAR(80)  NOT NULL,
  destinatario           VARCHAR(160) NOT NULL,
  telefono_contacto      VARCHAR(30)  NOT NULL,
  calle_numero           VARCHAR(220) NOT NULL,
  colonia                VARCHAR(140) NOT NULL,
  ciudad                 VARCHAR(100) NOT NULL,
  estado                 VARCHAR(100) NOT NULL,
  codigo_postal          VARCHAR(10)  NOT NULL,
  referencias            TEXT,
  es_predeterminada      BOOLEAN      NOT NULL DEFAULT FALSE,
  activa                 BOOLEAN      NOT NULL DEFAULT TRUE,
  created_at             TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  updated_at             TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE public.direccion_entrega IS 'Tabla complementaria (M8): Libreta de múltiples direcciones de entrega por empresa compradora.';

-- 22. Carrito (M5 - carrito persistente en Supabase)
CREATE TABLE IF NOT EXISTS public.carrito (
  id_carrito             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  id_empresa_compradora  UUID        NOT NULL,
  id_usuario             UUID        NOT NULL,
  estado                 VARCHAR(20) NOT NULL DEFAULT 'activo',
  created_at             TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at             TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE public.carrito IS 'Tabla complementaria (M5): Carrito mayorista persistente en base de datos.';

-- 23. Carrito_Item (M5 - artículos del carrito agrupables por proveedor)
CREATE TABLE IF NOT EXISTS public.carrito_item (
  id_carrito_item        UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  id_carrito             UUID         NOT NULL,
  id_producto            UUID         NOT NULL,
  variante               VARCHAR(160) NOT NULL DEFAULT '',
  cantidad               INTEGER      NOT NULL,
  agregado_en            TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  actualizado_en         TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE public.carrito_item IS 'Tabla complementaria (M5): Artículos del carrito mayorista; la agrupación por proveedor se resuelve vía producto.id_empresa.';

-- 24. Reserva_Inventario (M5, M6, 2.1.12 - reservas temporales de stock por pedido)
CREATE TABLE IF NOT EXISTS public.reserva_inventario (
  id_reserva             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  id_pedido              UUID        NOT NULL,
  id_producto            UUID        NOT NULL,
  cantidad_reservada     INTEGER     NOT NULL,
  estado                 VARCHAR(20) NOT NULL DEFAULT 'activa',
  expira_en              TIMESTAMPTZ NOT NULL,
  created_at             TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at             TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE public.reserva_inventario IS 'Tabla complementaria (M6 / 2.1.12): Control de reservas temporales de existencias con vencimiento y liberación automática.';

-- 25. Promocion_Uso (M4, M5 - control de redenciones y límite de usos)
CREATE TABLE IF NOT EXISTS public.promocion_uso (
  id_promocion_uso       UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  id_promocion           UUID          NOT NULL,
  id_pedido              UUID          NOT NULL,
  id_empresa_compradora  UUID          NOT NULL,
  monto_descuento        NUMERIC(14,2) NOT NULL,
  aplicado_en            TIMESTAMPTZ   NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE public.promocion_uso IS 'Tabla complementaria (M4 / M5): Historial y control de redenciones de promociones/cupones (máximo 1 por pedido/proveedor).';

-- 26. Documento_Comercial (M1, M7, M9 - documentos en Supabase Storage)
CREATE TABLE IF NOT EXISTS public.documento_comercial (
  id_documento           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  id_empresa             UUID         NOT NULL,
  id_usuario_subio       UUID,
  id_pedido              UUID,
  id_pago                UUID,
  tipo_documento         VARCHAR(40)  NOT NULL,
  bucket_storage         VARCHAR(80)  NOT NULL,
  ruta_storage           TEXT         NOT NULL,
  nombre_archivo         VARCHAR(255) NOT NULL,
  mime_type              VARCHAR(120) NOT NULL,
  tamano_bytes           BIGINT,
  hash_sha256            VARCHAR(64),
  estado_revision        VARCHAR(30)  NOT NULL DEFAULT 'pendiente',
  notas                  TEXT,
  created_at             TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE public.documento_comercial IS 'Tabla complementaria (M1, M7, M9): Metadatos de documentación comercial de proveedores, comprobantes de pago y facturas PDF/XML en Storage.';

-- 27. Historial_Estado_Pedido (M6, 2.1.12)
CREATE TABLE IF NOT EXISTS public.historial_estado_pedido (
  id_historial           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  id_pedido              UUID        NOT NULL,
  estado_anterior        VARCHAR(30),
  estado_nuevo           VARCHAR(30) NOT NULL,
  id_usuario_actor       UUID,
  motivo                 TEXT,
  fecha_cambio           TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE public.historial_estado_pedido IS 'Tabla complementaria (M6 / 2.1.12): Historial auditable de todas las transiciones de estado del pedido.';

-- 28. Historial_Estado_Pago (M7)
CREATE TABLE IF NOT EXISTS public.historial_estado_pago (
  id_historial_pago      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  id_pago                UUID        NOT NULL,
  estado_anterior        VARCHAR(30),
  estado_nuevo           VARCHAR(30) NOT NULL,
  id_usuario_actor       UUID,
  motivo                 TEXT,
  fecha_cambio           TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE public.historial_estado_pago IS 'Tabla complementaria (M7): Historial auditable de intentos y conciliaciones de pago.';

-- 29. Incidencia_Devolucion (M6, M8, M10, Proceso 9)
CREATE TABLE IF NOT EXISTS public.incidencia_devolucion (
  id_incidencia          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  id_pedido              UUID          NOT NULL,
  id_empresa_compradora  UUID          NOT NULL,
  id_empresa_proveedora  UUID          NOT NULL,
  id_usuario_reporta     UUID          NOT NULL,
  tipo_incidencia        VARCHAR(40)   NOT NULL,
  motivo                 TEXT          NOT NULL,
  evidencias             JSONB         NOT NULL DEFAULT '[]'::jsonb,
  estado                 VARCHAR(30)   NOT NULL DEFAULT 'abierta',
  reingresar_inventario  BOOLEAN       NOT NULL DEFAULT FALSE,
  monto_reembolso        NUMERIC(14,2),
  resolucion_admin       TEXT,
  id_usuario_resuelve    UUID,
  creada_en              TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
  resuelta_en            TIMESTAMPTZ
);

COMMENT ON TABLE public.incidencia_devolucion IS 'Tabla complementaria (M6, M8, M10 / Proceso 9): Gestión de daños, faltantes, devoluciones y reembolsos posteriores a la entrega.';

-- 30. Firma_Transaccion (Sección 9 - evidencia criptográfica inmutable)
CREATE TABLE IF NOT EXISTS public.firma_transaccion (
  id_firma               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  id_pedido              UUID         NOT NULL,
  id_cotizacion          UUID,
  id_usuario_firmante    UUID         NOT NULL,
  id_empresa_firmante    UUID         NOT NULL,
  tipo_operacion         VARCHAR(60)  NOT NULL,
  fecha_aceptacion       TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  contenido_canonico     JSONB        NOT NULL,
  hash_sha256            VARCHAR(64)  NOT NULL,
  algoritmo              VARCHAR(40)  NOT NULL DEFAULT 'ECDSA-P256-SHA256',
  firma_digital          TEXT         NOT NULL,
  id_clave_publica       VARCHAR(100) NOT NULL,
  estado_verificacion    VARCHAR(30)  NOT NULL DEFAULT 'valida',
  version_estructura     VARCHAR(20)  NOT NULL DEFAULT '1.0',
  nota_alcance           TEXT         NOT NULL DEFAULT 'Firma criptográfica interna de integridad académica/comercial. No equivale a e.firma ni CFDI del SAT.'
);

COMMENT ON TABLE public.firma_transaccion IS 'Tabla complementaria (Sec. 9): Evidencia criptográfica inmutable (SHA-256 + ECDSA P-256) de aceptación de operaciones B2B.';


-- >>> FIN: 20261205000100_001_initial_schema.sql <<<


-- >>> INICIO: 20261205000200_002_relationships_constraints.sql <<<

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


-- >>> FIN: 20261205000200_002_relationships_constraints.sql <<<


-- >>> INICIO: 20261205000300_003_functions_triggers.sql <<<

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


-- >>> FIN: 20261205000300_003_functions_triggers.sql <<<


-- >>> INICIO: 20261205000400_004_rls_policies.sql <<<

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


-- >>> FIN: 20261205000400_004_rls_policies.sql <<<


-- >>> INICIO: 20261205000500_005_storage_policies.sql <<<

-- ============================================================================
-- MIGRACIÓN 005: BUCKETS Y POLÍTICAS DE SUPABASE STORAGE
-- ============================================================================
-- Organización de archivos:
--   1. productos-imagenes        (público lectura; escritura solo proveedor verificado)
--   2. documentos-verificacion   (privado; empresa propietaria + administrador)
--   3. comprobantes-pago         (privado; comprador + proveedor del pedido + admin)
--   4. facturas-fiscales         (privado; proveedor + comprador del pedido + admin)
-- Convención de rutas:
--   productos-imagenes:      <id_empresa>/<id_producto>/<archivo>
--   documentos-verificacion: <id_empresa>/<archivo>
--   comprobantes-pago:       <id_pedido>/<archivo>
--   facturas-fiscales:       <id_pedido>/<archivo>
-- ============================================================================

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES
  (
    'productos-imagenes',
    'productos-imagenes',
    TRUE,
    5242880,
    ARRAY['image/jpeg', 'image/png', 'image/webp']
  ),
  (
    'documentos-verificacion',
    'documentos-verificacion',
    FALSE,
    10485760,
    ARRAY['application/pdf', 'image/jpeg', 'image/png']
  ),
  (
    'comprobantes-pago',
    'comprobantes-pago',
    FALSE,
    10485760,
    ARRAY['application/pdf', 'image/jpeg', 'image/png', 'image/webp']
  ),
  (
    'facturas-fiscales',
    'facturas-fiscales',
    FALSE,
    10485760,
    ARRAY['application/pdf', 'application/xml', 'text/xml']
  )
ON CONFLICT (id) DO NOTHING;

-- 1. Bucket público de imágenes de productos
CREATE POLICY "storage_productos_select_publico" ON storage.objects
  FOR SELECT TO anon, authenticated
  USING (bucket_id = 'productos-imagenes');

CREATE POLICY "storage_productos_insert_proveedor_verificado" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'productos-imagenes'
    AND (storage.foldername(name))[1] = public.fn_current_empresa_id()::text
    AND public.fn_is_verified_supplier(public.fn_current_empresa_id())
  );

CREATE POLICY "storage_productos_delete_proveedor_o_admin" ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'productos-imagenes'
    AND (
      (storage.foldername(name))[1] = public.fn_current_empresa_id()::text
      OR public.fn_is_admin()
    )
  );

-- 2. Bucket privado de documentación comercial para verificación de proveedores
CREATE POLICY "storage_verificacion_select_propia_o_admin" ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'documentos-verificacion'
    AND (
      (storage.foldername(name))[1] = public.fn_current_empresa_id()::text
      OR public.fn_is_admin()
    )
  );

CREATE POLICY "storage_verificacion_insert_empresa" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'documentos-verificacion'
    AND (storage.foldername(name))[1] = public.fn_current_empresa_id()::text
  );

-- 3. Bucket privado de comprobantes de pago (ruta: <id_pedido>/<archivo>)
CREATE POLICY "storage_comprobantes_select_partes_o_admin" ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'comprobantes-pago'
    AND (
      public.fn_is_admin()
      OR EXISTS (
        SELECT 1 FROM public.pedido p
        WHERE p.id_pedido::text = (storage.foldername(name))[1]
          AND (p.id_empresa_compradora = public.fn_current_empresa_id() OR p.id_empresa_proveedora = public.fn_current_empresa_id())
      )
    )
  );

CREATE POLICY "storage_comprobantes_insert_comprador" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'comprobantes-pago'
    AND EXISTS (
      SELECT 1 FROM public.pedido p
      WHERE p.id_pedido::text = (storage.foldername(name))[1]
        AND p.id_empresa_compradora = public.fn_current_empresa_id()
    )
  );

-- 4. Bucket privado de facturas PDF/XML (ruta: <id_pedido>/<archivo>)
CREATE POLICY "storage_facturas_select_partes_o_admin" ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'facturas-fiscales'
    AND (
      public.fn_is_admin()
      OR EXISTS (
        SELECT 1 FROM public.pedido p
        WHERE p.id_pedido::text = (storage.foldername(name))[1]
          AND (p.id_empresa_compradora = public.fn_current_empresa_id() OR p.id_empresa_proveedora = public.fn_current_empresa_id())
      )
    )
  );

CREATE POLICY "storage_facturas_insert_proveedor" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'facturas-fiscales'
    AND EXISTS (
      SELECT 1 FROM public.pedido p
      WHERE p.id_pedido::text = (storage.foldername(name))[1]
        AND p.id_empresa_proveedora = public.fn_current_empresa_id()
    )
  );


-- >>> FIN: 20261205000500_005_storage_policies.sql <<<


-- >>> INICIO: 20261205000600_006_transaction_signatures.sql <<<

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


-- >>> FIN: 20261205000600_006_transaction_signatures.sql <<<


-- >>> INICIO: 20261205000700_007_rpc_registro_y_estadisticas.sql <<<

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


-- >>> FIN: 20261205000700_007_rpc_registro_y_estadisticas.sql <<<


-- >>> INICIO: 20261205000800_008_security_hardening.sql <<<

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


-- >>> FIN: 20261205000800_008_security_hardening.sql <<<


-- >>> INICIO: 20261206000900_009_security_audit_fixes.sql <<<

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


-- >>> FIN: 20261206000900_009_security_audit_fixes.sql <<<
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

ALTER TABLE public.autorizacion_compra_otp ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "otp_select_propio_o_admin" ON public.autorizacion_compra_otp;
CREATE POLICY "otp_select_propio_o_admin" ON public.autorizacion_compra_otp
  FOR SELECT TO authenticated
  USING (
    id_usuario = public.fn_current_usuario_id()
    OR public.fn_is_admin()
  );

-- >>> INICIO: 20261208001100_011_firma_demostrativa_y_terminos.sql <<<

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

