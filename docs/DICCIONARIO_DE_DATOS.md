# Diccionario de Datos y Matriz de Cobertura — Trimexi.com

## 1. Validación previa del Modelo de Datos (`prom2.txt`)

### 1.1 Discrepancia detectada: 16 vs. 19 entidades
- El apartado **2.1.10** resume **16 entidades principales**, agrupando `Notificación / Mensaje` en una sola fila y omitiendo las tablas puente `Usuario_Rol` y `Promocion_Producto`.
- Los apartados **4.1** y **4.3** enumeran explícitamente **19 entidades** (separando `Notificacion` y `Mensaje`, e incluyendo `Usuario_Rol` y `Promocion_Producto`).
- **Resolución adoptada:** Se implementan las **19 entidades completas** de los apartados 4.1 y 4.3 sin omisiones, más **12 tablas complementarias justificadas** para soportar las reglas reales de los módulos M1–M11 y la firma criptográfica (Sección 9). Total: **31 tablas** en el esquema `public`.

### 1.2 Gestión de contraseñas (`Usuario.contraseña_hash`)
- El MER conceptual lista `contraseña_hash` en `Usuario`.
- Por requisito obligatorio de seguridad (M1 y Sección 4), las contraseñas se administran **exclusivamente mediante Supabase Auth (`auth.users`)**.
- En consecuencia, `public.usuario` enlaza `auth_user_id UUID UNIQUE REFERENCES auth.users(id)` y **no duplica** contraseñas ni hashes propios.

---

## 2. Catálogo de las 19 Entidades Originales (MER 4.1 / 4.3)

| # | Tabla PostgreSQL | Clave Primaria | Claves Foráneas | Restricciones Clave (UNIQUE / CHECK) | RLS Aplicada |
|---|------------------|----------------|-----------------|--------------------------------------|--------------|
| 1 | `public.usuario` | `id_usuario (UUID)` | `auth_user_id → auth.users(id)`, `id_empresa → empresa` | `UNIQUE(correo)`, `estado IN (activo, pendiente, suspendido, inactivo)` | Propio, misma empresa o admin |
| 2 | `public.empresa` | `id_empresa (UUID)` | — | `UNIQUE(rfc)`, formato RFC 12/13 chars, `estado_verificacion IN (no_aplica, pendiente, verificado, rechazado, suspendido)` | Proveedores verificados públicos; propia empresa y admin |
| 3 | `public.rol` | `id_rol (UUID)` | — | `UNIQUE(nombre_rol)`, `nombre_rol IN (comprador, proveedor, admin)` | Lectura pública; gestión interna |
| 4 | `public.usuario_rol` | `id_usuario_rol (UUID)` | `id_usuario → usuario`, `id_rol → rol` | `UNIQUE(id_usuario, id_rol)` (soporta rol dual) | Propio o admin; usuario no puede autoasignarse `admin` |
| 5 | `public.categoria` | `id_categoria (UUID)` | `id_categoria_padre → categoria` (1:N) | `UNIQUE(slug)`, `estado IN (activa, inactiva)`, no autopadre | Activas públicas; CRUD solo admin |
| 6 | `public.producto` | `id_producto (UUID)` | `id_empresa → empresa`, `id_categoria → categoria` | `cantidad_minima >= 1`, `estado_publicacion IN (pendiente_aprobacion, activo, inactivo, rechazado)`, `tasa_iva ∈ [0,1]` | Activos de proveedor verificado públicos; alta solo proveedor verificado |
| 7 | `public.inventario` | `id_inventario (UUID)` | `id_producto → producto` | `UNIQUE(id_producto)` (1:1 estricto), `existencias_disponibles >= 0`, `unidades_reservadas >= 0` | Lectura pública en productos activos; gestión dueño/admin |
| 8 | `public.precio_volumen` | `id_precio (UUID)` | `id_producto → producto` | `cantidad_minima >= 1`, `cantidad_maxima >= cantidad_minima`, `precio_unitario > 0`, trigger sin traslapes | Lectura pública en productos activos; gestión dueño/admin |
| 9 | `public.promocion` | `id_promocion (UUID)` | `id_empresa → empresa` | `UNIQUE(codigo_cupon)`, `fecha_fin > fecha_inicio`, porcentaje `(0,100)`, `limite_usos >= 1` | Activas públicas; gestión proveedor verificado/admin |
| 10 | `public.promocion_producto` | `id_promocion_producto (UUID)` | `id_promocion → promocion`, `id_producto → producto` | `UNIQUE(id_promocion, id_producto)` | Lectura pública; gestión proveedor dueño/admin |
| 11 | `public.solicitud_cotizacion` | `id_solicitud (UUID)` | `id_empresa_compradora → empresa`, `id_usuario_solicitante`, `id_categoria`, `id_producto_referencia` | `cantidad >= 1`, `estado IN (publicada, con_propuestas, aceptada, rechazada, vencida, cerrada)` | Comprador dueño, proveedores verificados (abiertas) y admin |
| 12 | `public.cotizacion` | `id_cotizacion (UUID)` | `id_solicitud → solicitud_cotizacion`, `id_empresa_proveedora → empresa`, `id_usuario_responde`, `id_producto` | `precio_ofertado > 0`, `costo_envio >= 0`, `estado IN (enviada, aceptada, rechazada, vencida, cerrada)` | Solo partes involucradas y admin; alta solo proveedor verificado |
| 13 | `public.pedido` | `id_pedido (UUID)` | `id_empresa_compradora`, `id_empresa_proveedora`, `id_usuario_comprador`, `id_cotizacion`, `id_promocion`, `id_direccion_entrega` | `UNIQUE(folio)`, comprador ≠ proveedor, `total > 0`, estados 2.1.12 con trigger de transiciones | Solo comprador titular, proveedor titular y admin |
| 14 | `public.detalle_pedido` | `id_detalle (UUID)` | `id_pedido → pedido`, `id_producto → producto` | `cantidad >= 1`, `precio_unitario > 0`, `subtotal > 0` | Solo partes del pedido y admin |
| 15 | `public.pago` | `id_pago (UUID)` | `id_pedido → pedido`, `id_usuario_registra`, `id_usuario_concilia` | `metodo_pago IN (transferencia, deposito, pasarela_externa)`, `monto > 0`, `estado IN (pendiente, confirmado, rechazado, reembolsado)` | Partes y admin; inserta comprador, concilia proveedor/admin |
| 16 | `public.envio` | `id_envio (UUID)` | `id_pedido → pedido` | `costo_envio >= 0`, `estado IN (en_preparacion, enviado, entregado, incidencia)`, guía y transportista obligatorios al marcar `enviado` | Partes y admin; gestión proveedor/admin |
| 17 | `public.notificacion` | `id_notificacion (UUID)` | `id_usuario → usuario` | `estado_lectura BOOLEAN DEFAULT FALSE` | Solo usuario destinatario o admin |
| 18 | `public.mensaje` | `id_mensaje (UUID)` | `id_usuario_remitente`, `id_usuario_destinatario`, `id_pedido`, `id_solicitud`, `id_producto` | Remitente ≠ destinatario; al menos una referencia comercial obligatoria (`pedido`, `solicitud` o `producto`) | Solo remitente, destinatario o admin |
| 19 | `public.bitacora_admin` | `id_bitacora (UUID)` | `id_usuario_admin → usuario` | Inmutable: trigger bloquea `UPDATE` y `DELETE` | Lectura e inserción exclusivas de `admin` |

---

## 3. Tablas Complementarias Justificadas (12 Tablas)

| # | Tabla | Módulo(s) | Finalidad |
|---|-------|-----------|-----------|
| 20 | `public.datos_fiscales` | M9 | Almacena RFC (12/13 chars), razón social, régimen fiscal, código postal (5 dígitos), uso CFDI y tasa de IVA (16% México por defecto). |
| 21 | `public.direccion_entrega` | M8 | Permite múltiples direcciones de entrega por empresa compradora antes de confirmar pedidos. |
| 22 | `public.carrito` | M5 | Persiste el carrito mayorista en PostgreSQL (evitando `localStorage` como fuente de verdad). |
| 23 | `public.carrito_item` | M5 | Artículos del carrito con variante y cantidad; la agrupación por proveedor se resuelve desde `producto.id_empresa`. |
| 24 | `public.reserva_inventario` | M5, M6, 2.1.12 | Controla reservas temporales de stock por pedido con fecha de expiración y liberación automática ante cancelación o vencimiento. |
| 25 | `public.promocion_uso` | M4, M5 | Registra redenciones de promociones/cupones, haciendo cumplir `limite_usos` y la regla de 1 cupón por pedido/proveedor (`UNIQUE(id_pedido)`). |
| 26 | `public.documento_comercial` | M1, M7, M9 | Referencia archivos privados en Supabase Storage (documentación de verificación, comprobantes de pago y facturas PDF/XML). |
| 27 | `public.historial_estado_pedido` | M6, 2.1.12 | Registro histórico automático de cada transición de estado del pedido. |
| 28 | `public.historial_estado_pago` | M7 | Registro histórico automático de intentos de pago y conciliaciones. |
| 29 | `public.incidencia_devolucion` | M6, M8, M10 | Soporta el Proceso 9 (reporte de daños/faltantes tras entrega, devoluciones, resolución administrativa y reembolsos). |
| 30 | `public.firma_transaccion` | Sección 9 | Almacena la evidencia criptográfica inmutable (payload canónico, SHA-256, ECDSA P-256, `id_clave_publica`, versión). |
| 31 | `public.firma_verificacion_log` | Sección 9 | Registra cada verificación posterior de integridad ejecutada mediante `verify-transaction`. |

---

## 4. Matriz de Cobertura de las 21 Relaciones del MER (Apartado 4.2)

| # | Relación MER | Cardinalidad | Implementación en Migración 002 |
|---|--------------|--------------|---------------------------------|
| 1 | Empresa – Usuario | 1:N | `usuario.id_empresa → empresa.id_empresa` |
| 2 | Usuario – Rol | N:M | `usuario_rol(id_usuario, id_rol)` con `UNIQUE(id_usuario, id_rol)` |
| 3 | Empresa – Producto | 1:N | `producto.id_empresa → empresa.id_empresa` |
| 4 | Categoría – Producto | 1:N | `producto.id_categoria → categoria.id_categoria` |
| 5 | Categoría – Categoría | 1:N | `categoria.id_categoria_padre → categoria.id_categoria` |
| 6 | Producto – Inventario | 1:1 | `inventario.id_producto → producto.id_producto` + `UNIQUE(id_producto)` |
| 7 | Producto – Precio_Volumen | 1:N | `precio_volumen.id_producto → producto.id_producto` |
| 8 | Empresa – Promoción | 1:N | `promocion.id_empresa → empresa.id_empresa` |
| 9 | Promoción – Producto | N:M | `promocion_producto(id_promocion, id_producto)` |
| 10 | Empresa compradora – Solicitud_Cotizacion | 1:N | `solicitud_cotizacion.id_empresa_compradora → empresa.id_empresa` |
| 11 | Solicitud_Cotizacion – Cotización | 1:N | `cotizacion.id_solicitud → solicitud_cotizacion.id_solicitud` |
| 12 | Empresa proveedora – Cotización | 1:N | `cotizacion.id_empresa_proveedora → empresa.id_empresa` |
| 13 | Empresa compradora – Pedido | 1:N | `pedido.id_empresa_compradora → empresa.id_empresa` |
| 14 | Empresa proveedora – Pedido | 1:N | `pedido.id_empresa_proveedora → empresa.id_empresa` |
| 15 | Pedido – Detalle_Pedido | 1:N | `detalle_pedido.id_pedido → pedido.id_pedido` |
| 16 | Producto – Detalle_Pedido | 1:N | `detalle_pedido.id_producto → producto.id_producto` |
| 17 | Pedido – Pago | 1:N | `pago.id_pedido → pedido.id_pedido` |
| 18 | Pedido – Envío | 1:N | `envio.id_pedido → pedido.id_pedido` |
| 19 | Usuario – Notificación | 1:N | `notificacion.id_usuario → usuario.id_usuario` |
| 20 | Usuario – Mensaje | 1:N | `mensaje.id_usuario_remitente` y `mensaje.id_usuario_destinatario → usuario.id_usuario` |
| 21 | Usuario admin – Bitácora_Admin | 1:N | `bitacora_admin.id_usuario_admin → usuario.id_usuario` |
