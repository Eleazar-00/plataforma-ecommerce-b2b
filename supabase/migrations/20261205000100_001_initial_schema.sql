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
