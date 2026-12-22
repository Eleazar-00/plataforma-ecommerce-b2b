-- ============================================================================
-- SEED.SQL — DATOS INICIALES COHERENTES PARA PRUEBAS DE EQUIPO (TRIMEXI.COM)
-- ============================================================================
-- Todos los RFC, correos, teléfonos y datos comerciales son FICTICIOS.
-- Incluye los 6 perfiles autenticables (más Visitante sin sesión) y escenarios
-- listos para pruebas positivas y negativas (cupón vencido, cotización vencida,
-- pago pendiente de conciliación, pedido enviado y pedido entregado).
-- ============================================================================

-- 1. ROLES BASE
INSERT INTO public.rol (id_rol, nombre_rol, descripcion) VALUES
  ('10000000-0000-0000-0000-000000000001', 'comprador', 'Empresa compradora autorizada para explorar catálogo, usar carrito, solicitar cotizaciones y generar pedidos.'),
  ('10000000-0000-0000-0000-000000000002', 'proveedor', 'Empresa proveedora autorizada (tras verificación) para publicar productos, precios por volumen, promociones y atender pedidos.'),
  ('10000000-0000-0000-0000-000000000003', 'admin',     'Administrador de Trimexi.com con permisos de verificación, moderación, categorías y bitácora de auditoría.')
ON CONFLICT (nombre_rol) DO NOTHING;

-- 2. EMPRESAS DE PRUEBA (Compradora, Proveedor Verificado, Rol Dual, Pendiente, Rechazado)
INSERT INTO public.empresa (
  id_empresa, razon_social, nombre_comercial, rfc, telefono, direccion, ciudad, estado,
  estado_verificacion, descripcion, es_comprador, es_proveedor, motivo_rechazo, verificada_en
) VALUES
  (
    '20000000-0000-0000-0000-000000000001',
    'Distribuidora Comercial Norte SA de CV', 'Distribuidora Norte', 'DCN200101A01',
    '81-8000-1001', 'Av. Constitución 1450, Col. Centro', 'Monterrey', 'Nuevo León',
    'no_aplica', 'Empresa compradora mayorista de suministros corporativos.', TRUE, FALSE, NULL, NULL
  ),
  (
    '20000000-0000-0000-0000-000000000002',
    'Tecnología y Cómputo Industrial SA de CV', 'TechDistribuidora MX', 'TCI190512B02',
    '81-8000-2002', 'Blvd. Díaz Ordaz 320, Parque Industrial', 'Monterrey', 'Nuevo León',
    'verificado', 'Mayorista certificado de equipo de cómputo y electrónica empresarial.', FALSE, TRUE, NULL, NOW() - INTERVAL '90 days'
  ),
  (
    '20000000-0000-0000-0000-000000000003',
    'Textiles y Uniformes del Pacífico SA de CV', 'Textiles Pacífico B2B', 'TUP180320C03',
    '667-710-3003', 'Calz. Aeropuerto 880, Zona Industrial', 'Culiacán', 'Sinaloa',
    'verificado', 'Fabricante de textiles corporativos y comprador de insumos de oficina (Rol Dual).', TRUE, TRUE, NULL, NOW() - INTERVAL '60 days'
  ),
  (
    '20000000-0000-0000-0000-000000000004',
    'Proveedora Papelería Express SA de CV', 'Papelería Express', 'PPE210815D04',
    '33-3600-4004', 'Av. Vallarta 2100, Col. Arcos', 'Guadalajara', 'Jalisco',
    'pendiente', 'Distribuidor en espera de validación de documentación comercial.', FALSE, TRUE, NULL, NULL
  ),
  (
    '20000000-0000-0000-0000-000000000005',
    'Comercializadora Sin Documentos SA de CV', 'Comercializadora Demo Rechazada', 'CSD220410E05',
    '55-5100-5005', 'Calle Reforma 50, Col. Juárez', 'Ciudad de México', 'CDMX',
    'rechazado', 'Cuenta de prueba con verificación rechazada.', FALSE, TRUE, 'Documentación fiscal incompleta o ilegible.', NULL
  )
ON CONFLICT (id_empresa) DO NOTHING;

-- 3. 6 USUARIOS DE PRUEBA (enlazados a Supabase Auth con `node scripts/seed-auth-users.mjs`)
INSERT INTO public.usuario (id_usuario, id_empresa, nombre, correo, estado, telefono) VALUES
  ('30000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 'Juan Pérez Martínez',    'comprador@trimexi.test', 'activo', '81-8000-1001'),
  ('30000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-000000000002', 'María González López',   'proveedor@trimexi.test', 'activo', '81-8000-2002'),
  ('30000000-0000-0000-0000-000000000003', '20000000-0000-0000-0000-000000000003', 'Carlos Rodríguez Silva', 'dual@trimexi.test',      'activo', '667-710-3003'),
  ('30000000-0000-0000-0000-000000000004', '20000000-0000-0000-0000-000000000004', 'Laura Méndez Torres',    'pendiente@trimexi.test', 'activo', '33-3600-4004'),
  ('30000000-0000-0000-0000-000000000005', NULL,                                   'Administrador Trimexi',  'admin@trimexi.test',     'activo', '55-5000-0001'),
  ('30000000-0000-0000-0000-000000000006', '20000000-0000-0000-0000-000000000005', 'Roberto Salinas Cruz',   'rechazado@trimexi.test', 'activo', '55-5100-5005')
ON CONFLICT (id_usuario) DO NOTHING;

-- 4. ASIGNACIÓN DE ROLES
INSERT INTO public.usuario_rol (id_usuario, id_rol) VALUES
  ('30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001'),
  ('30000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000002'),
  ('30000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000001'),
  ('30000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000002'),
  ('30000000-0000-0000-0000-000000000004', '10000000-0000-0000-0000-000000000002'),
  ('30000000-0000-0000-0000-000000000005', '10000000-0000-0000-0000-000000000003'),
  ('30000000-0000-0000-0000-000000000006', '10000000-0000-0000-0000-000000000002')
ON CONFLICT (id_usuario, id_rol) DO NOTHING;

-- 5. DATOS FISCALES (M9) Y DIRECCIONES DE ENTREGA (M8)
INSERT INTO public.datos_fiscales (id_empresa, rfc, razon_social, regimen_fiscal, codigo_postal, uso_cfdi, correo_facturacion) VALUES
  ('20000000-0000-0000-0000-000000000001', 'DCN200101A01', 'Distribuidora Comercial Norte SA de CV', '601 - General de Ley Personas Morales', '64000', 'G01 - Adquisición de mercancías', 'facturacion@dcn.test'),
  ('20000000-0000-0000-0000-000000000003', 'TUP180320C03', 'Textiles y Uniformes del Pacífico SA de CV', '601 - General de Ley Personas Morales', '80155', 'G03 - Gastos en general', 'fiscal@textilespacifico.test')
ON CONFLICT (id_empresa) DO NOTHING;

INSERT INTO public.direccion_entrega (
  id_direccion, id_empresa, alias, destinatario, telefono_contacto, calle_numero, colonia, ciudad, estado, codigo_postal, referencias, es_predeterminada
) VALUES
  ('40000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 'Bodega Central Monterrey', 'Almacén DCN', '81-8000-1001', 'Av. Constitución 1450', 'Centro', 'Monterrey', 'Nuevo León', '64000', 'Portón gris junto a caseta de vigilancia', TRUE),
  ('40000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-000000000001', 'Sucursal Saltillo', 'Recepción Saltillo', '844-410-9900', 'Blvd. Venustiano Carranza 2400', 'República', 'Saltillo', 'Coahuila', '25280', 'Horario de descarga 09:00 a 17:00', FALSE)
ON CONFLICT (id_direccion) DO NOTHING;

-- 6. CATEGORÍAS Y SUBCATEGORÍAS
INSERT INTO public.categoria (id_categoria, id_categoria_padre, nombre, slug, descripcion, icono, estado) VALUES
  ('50000000-0000-0000-0000-000000000001', NULL, 'Electrónica', 'electronica', 'Equipos de cómputo, periféricos y electrónica industrial.', '💻', 'activa'),
  ('50000000-0000-0000-0000-000000000002', '50000000-0000-0000-0000-000000000001', 'Laptops y Cómputo', 'laptops-computo', 'Equipos portátiles y estaciones de trabajo empresariales.', '🖥️', 'activa'),
  ('50000000-0000-0000-0000-000000000003', NULL, 'Ropa y Textiles', 'ropa-textiles', 'Uniformes empresariales, camisetas de algodón y telas por rollo.', '👕', 'activa'),
  ('50000000-0000-0000-0000-000000000004', '50000000-0000-0000-0000-000000000003', 'Playeras y Uniformes', 'playeras-uniformes', 'Playeras polo, camisetas de algodón y chalecos industriales.', '👔', 'activa'),
  ('50000000-0000-0000-0000-000000000005', NULL, 'Papelería y Oficina', 'papeleria-oficina', 'Suministros de oficina, papel bond y mobiliario corporativo.', '📎', 'activa'),
  ('50000000-0000-0000-0000-000000000006', NULL, 'Salud y Belleza', 'salud-belleza', 'Insumos higiénicos y cuidado personal al mayoreo.', '💊', 'activa')
ON CONFLICT (id_categoria) DO NOTHING;

-- 7. PRODUCTOS, INVENTARIOS Y PRECIOS ESCALONADOS
INSERT INTO public.producto (
  id_producto, id_empresa, id_categoria, nombre, descripcion, imagenes, variantes,
  cantidad_minima, estado_publicacion, sku, palabras_clave, unidad_medida
) VALUES
  (
    '60000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000002', '50000000-0000-0000-0000-000000000002',
    'Laptop Empresarial ProBook 15.6" Core i5 16GB RAM',
    'Equipo corporativo con procesador Intel Core i5, 16GB RAM, SSD 512GB NVMe y garantía en sitio de 1 año.',
    '["imagenes/productos/laptop-probook.jpg"]'::jsonb,
    '[{"sku":"LP-15-8G","nombre":"8GB RAM / 256GB SSD"},{"sku":"LP-15-16G","nombre":"16GB RAM / 512GB SSD"}]'::jsonb,
    5, 'activo', 'TMX-LP-001', ARRAY['laptop','computo','oficina','mayoreo'], 'unidad'
  ),
  (
    '60000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-000000000003', '50000000-0000-0000-0000-000000000004',
    'Camiseta Empresarial 100% Algodón Peinado 200g',
    'Camiseta cuello redondo de algodón peinado ideal para uniformes corporativos y serigrafía industrial.',
    '["imagenes/productos/camiseta-algodon.jpg"]'::jsonb,
    '[{"sku":"CAM-BL-M","nombre":"Blanco / Talla M"},{"sku":"CAM-NG-G","nombre":"Negro / Talla G"},{"sku":"CAM-AZ-G","nombre":"Azul Marino / Talla G"}]'::jsonb,
    10, 'activo', 'TMX-TX-002', ARRAY['camiseta','algodon','uniformes','textil'], 'pieza'
  ),
  (
    '60000000-0000-0000-0000-000000000003', '20000000-0000-0000-0000-000000000002', '50000000-0000-0000-0000-000000000001',
    'Monitor Corporativo IPS 24" Full HD con Base Ajustable',
    'Monitor LED IPS antirreflejante 24 pulgadas, HDMI/DisplayPort, ideal para oficinas y centros de atención.',
    '["imagenes/productos/monitor-24.jpg"]'::jsonb,
    '[{"sku":"MON-24-FHD","nombre":"24 pulgadas FHD Negro"}]'::jsonb,
    1, 'activo', 'TMX-MN-003', ARRAY['monitor','pantalla','oficina','muestra'], 'unidad'
  )
ON CONFLICT (id_producto) DO NOTHING;

INSERT INTO public.inventario (id_producto, existencias_disponibles, unidades_reservadas) VALUES
  ('60000000-0000-0000-0000-000000000001', 120, 10),
  ('60000000-0000-0000-0000-000000000002', 2500, 100),
  ('60000000-0000-0000-0000-000000000003', 85, 0)
ON CONFLICT (id_producto) DO NOTHING;

INSERT INTO public.precio_volumen (id_precio, id_producto, cantidad_minima, cantidad_maxima, precio_unitario, observacion) VALUES
  ('61000000-0000-0000-0000-000000000001', '60000000-0000-0000-0000-000000000001', 5,   19,  13800.00, 'Precio base de mayoreo'),
  ('61000000-0000-0000-0000-000000000002', '60000000-0000-0000-0000-000000000001', 20,  49,  13100.00, 'Descuento por volumen medio'),
  ('61000000-0000-0000-0000-000000000003', '60000000-0000-0000-0000-000000000001', 50, NULL, 12400.00, 'Descuento corporativo alto volumen'),
  ('61000000-0000-0000-0000-000000000004', '60000000-0000-0000-0000-000000000002', 10,  49,     95.00, 'Precio base de mayoreo'),
  ('61000000-0000-0000-0000-000000000005', '60000000-0000-0000-0000-000000000002', 50,  99,     82.00, 'Descuento automático por volumen medio'),
  ('61000000-0000-0000-0000-000000000006', '60000000-0000-0000-0000-000000000002', 100, NULL,   68.00, 'Descuento mayoreo industrial'),
  ('61000000-0000-0000-0000-000000000007', '60000000-0000-0000-0000-000000000003', 1,    9,   2950.00, 'Compra de muestra / mayoreo flexible'),
  ('61000000-0000-0000-0000-000000000008', '60000000-0000-0000-0000-000000000003', 10, NULL,  2600.00, 'Mayoreo corporativo')
ON CONFLICT (id_precio) DO NOTHING;

-- 8. PROMOCIONES (2 vigentes + 1 vencida para pruebas negativas de M4)
INSERT INTO public.promocion (
  id_promocion, id_empresa, nombre, tipo_descuento, valor_descuento, codigo_cupon,
  fecha_inicio, fecha_fin, limite_usos, estado, monto_minimo, aplica_todo_catalogo
) VALUES
  (
    '70000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000002',
    'Descuento Cierre de Trimestre Tech', 'porcentaje', 10.00, 'TECH10B2B',
    NOW() - INTERVAL '5 days', NOW() + INTERVAL '60 days', 100, 'activa', 25000.00, TRUE
  ),
  (
    '70000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-000000000003',
    'Bono Volumen Uniformes', 'monto_fijo', 500.00, 'TEXTIL500',
    NOW() - INTERVAL '2 days', NOW() + INTERVAL '45 days', 50, 'activa', 5000.00, FALSE
  ),
  (
    '70000000-0000-0000-0000-000000000003', '20000000-0000-0000-0000-000000000002',
    'Campaña Expirada QA', 'porcentaje', 15.00, 'VENCIDO2025',
    NOW() - INTERVAL '60 days', NOW() - INTERVAL '10 days', 10, 'vencida', 1000.00, TRUE
  )
ON CONFLICT (id_promocion) DO NOTHING;

INSERT INTO public.promocion_producto (id_promocion, id_producto) VALUES
  ('70000000-0000-0000-0000-000000000002', '60000000-0000-0000-0000-000000000002')
ON CONFLICT (id_promocion, id_producto) DO NOTHING;

-- 9. SOLICITUD DE COTIZACIÓN Y COTIZACIONES (1 vigente + 1 vencida para pruebas QA)
INSERT INTO public.solicitud_cotizacion (
  id_solicitud, id_empresa_compradora, id_usuario_solicitante, id_categoria, id_producto_referencia,
  producto_solicitado, cantidad, especificaciones, destino, fecha_deseada, fecha_limite, estado
) VALUES
  (
    '80000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001',
    '50000000-0000-0000-0000-000000000004', '60000000-0000-0000-0000-000000000002',
    'Camiseta Empresarial 100% Algodón con bordado corporativo', 200,
    'Color azul marino, tallas surtidas M/G/XL, empaque individual.', 'Monterrey, Nuevo León (CP 64000)',
    CURRENT_DATE + 20, NOW() + INTERVAL '10 days', 'con_propuestas'
  )
ON CONFLICT (id_solicitud) DO NOTHING;

INSERT INTO public.cotizacion (
  id_cotizacion, id_solicitud, id_empresa_proveedora, id_usuario_responde, id_producto,
  precio_ofertado, costo_envio, plazo_entrega, fecha_vigencia, condiciones_comerciales, estado
) VALUES
  (
    '81000000-0000-0000-0000-000000000001', '80000000-0000-0000-0000-000000000001',
    '20000000-0000-0000-0000-000000000003', '30000000-0000-0000-0000-000000000003',
    '60000000-0000-0000-0000-000000000002',
    65.00, 850.00, '7 días hábiles tras confirmación de pago', NOW() + INTERVAL '12 days',
    'Incluye empaque individual y bordado a 1 tinta.', 'enviada'
  ),
  (
    '81000000-0000-0000-0000-000000000002', '80000000-0000-0000-0000-000000000001',
    '20000000-0000-0000-0000-000000000002', '30000000-0000-0000-0000-000000000002',
    NULL,
    70.00, 600.00, '5 días hábiles', NOW() - INTERVAL '2 days',
    'Propuesta vencida para escenario de prueba negativa 2.1.13.', 'enviada'
  )
ON CONFLICT (id_cotizacion) DO NOTHING;

-- 10. PEDIDOS (pendiente_pago, enviado, entregado), DETALLES, PAGOS Y ENVÍOS
INSERT INTO public.pedido (
  id_pedido, folio, id_empresa_compradora, id_empresa_proveedora, id_usuario_comprador,
  id_direccion_entrega, origen_pedido, subtotal, descuento, envio, tasa_iva_aplicada, iva, total,
  estado, fecha_limite_pago, condiciones_acordadas
) VALUES
  (
    '90000000-0000-0000-0000-000000000001', 'TMX-2026-000101',
    '20000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000002', '30000000-0000-0000-0000-000000000001',
    '40000000-0000-0000-0000-000000000001', 'compra_directa',
    138000.00, 0.00, 1200.00, 0.1600, 22272.00, 161472.00,
    'pendiente_pago', NOW() + INTERVAL '72 hours', 'Entrega en Bodega Central Monterrey.'
  ),
  (
    '90000000-0000-0000-0000-000000000002', 'TMX-2026-000102',
    '20000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000003', '30000000-0000-0000-0000-000000000001',
    '40000000-0000-0000-0000-000000000001', 'compra_directa',
    6800.00, 500.00, 450.00, 0.1600, 1080.00, 7830.00,
    'enviado', NOW() - INTERVAL '2 days', 'Envío por paquetería externa.'
  ),
  (
    '90000000-0000-0000-0000-000000000003', 'TMX-2026-000103',
    '20000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000002', '30000000-0000-0000-0000-000000000001',
    '40000000-0000-0000-0000-000000000001', 'compra_directa',
    26000.00, 0.00, 500.00, 0.1600, 4240.00, 30740.00,
    'entregado', NOW() - INTERVAL '5 days', 'Pedido entregado listo para prueba de confirmación de recepción o incidencia.'
  )
ON CONFLICT (id_pedido) DO NOTHING;

INSERT INTO public.detalle_pedido (id_detalle, id_pedido, id_producto, nombre_producto_snapshot, variante, cantidad, precio_unitario, subtotal) VALUES
  ('91000000-0000-0000-0000-000000000001', '90000000-0000-0000-0000-000000000001', '60000000-0000-0000-0000-000000000001', 'Laptop Empresarial ProBook 15.6" Core i5 16GB RAM', '16GB RAM / 512GB SSD', 10, 13800.00, 138000.00),
  ('91000000-0000-0000-0000-000000000002', '90000000-0000-0000-0000-000000000002', '60000000-0000-0000-0000-000000000002', 'Camiseta Empresarial 100% Algodón Peinado 200g', 'Azul Marino / Talla G', 100, 68.00, 6800.00),
  ('91000000-0000-0000-0000-000000000003', '90000000-0000-0000-0000-000000000003', '60000000-0000-0000-0000-000000000003', 'Monitor Corporativo IPS 24" Full HD', '24 pulgadas FHD Negro', 10, 2600.00, 26000.00)
ON CONFLICT (id_detalle) DO NOTHING;

INSERT INTO public.pago (id_pago, id_pedido, id_usuario_registra, id_usuario_concilia, metodo_pago, monto, referencia, estado, fecha_conciliacion) VALUES
  ('92000000-0000-0000-0000-000000000001', '90000000-0000-0000-0000-000000000002', '30000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000003', 'transferencia', 7830.00, 'SPEI-20261201-0007830', 'confirmado', NOW() - INTERVAL '3 days'),
  ('92000000-0000-0000-0000-000000000002', '90000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', NULL, 'transferencia', 161472.00, 'SPEI-20261205-PENDIENTE', 'pendiente', NULL)
ON CONFLICT (id_pago) DO NOTHING;

INSERT INTO public.envio (id_envio, id_pedido, direccion_entrega, transportista, numero_guia, costo_envio, fecha_estimada, estado, fecha_envio, fecha_entrega) VALUES
  ('93000000-0000-0000-0000-000000000001', '90000000-0000-0000-0000-000000000002', 'Av. Constitución 1450, Centro, Monterrey, NL, CP 64000', 'Paquetexpress', 'PQX-9988776655', 450.00, CURRENT_DATE + 3, 'enviado', NOW() - INTERVAL '1 day', NULL),
  ('93000000-0000-0000-0000-000000000002', '90000000-0000-0000-0000-000000000003', 'Av. Constitución 1450, Centro, Monterrey, NL, CP 64000', 'Estafeta Carga', 'EST-4433221100', 500.00, CURRENT_DATE - 1, 'entregado', NOW() - INTERVAL '4 days', NOW() - INTERVAL '1 day')
ON CONFLICT (id_envio) DO NOTHING;

-- 11. NOTIFICACIONES, MENSAJES Y BITÁCORA ADMIN
INSERT INTO public.notificacion (id_notificacion, id_usuario, tipo_evento, titulo, contenido, referencia_tipo, referencia_id) VALUES
  ('94000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', 'envio_actualizado', 'Pedido TMX-2026-000102 enviado', 'Tu pedido fue enviado vía Paquetexpress con guía PQX-9988776655.', 'pedido', '90000000-0000-0000-0000-000000000002'),
  ('94000000-0000-0000-0000-000000000002', '30000000-0000-0000-0000-000000000005', 'proveedor_pendiente', 'Nueva solicitud de verificación', 'Papelería Express está pendiente de verificación administrativa.', 'empresa', '20000000-0000-0000-0000-000000000004')
ON CONFLICT (id_notificacion) DO NOTHING;

INSERT INTO public.mensaje (id_mensaje, id_usuario_remitente, id_usuario_destinatario, id_pedido, contenido) VALUES
  ('95000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000003', '90000000-0000-0000-0000-000000000002', 'Buen día, confirmamos recepción de número de guía. ¿Podrían adjuntar la factura PDF/XML?')
ON CONFLICT (id_mensaje) DO NOTHING;

INSERT INTO public.bitacora_admin (id_bitacora, id_usuario_admin, accion, entidad_afectada, id_registro_afectado, motivo) VALUES
  ('96000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000005', 'aprobar_proveedor', 'empresa', '20000000-0000-0000-0000-000000000002', 'Documentación fiscal y comercial verificada correctamente.'),
  ('96000000-0000-0000-0000-000000000002', '30000000-0000-0000-0000-000000000005', 'rechazar_proveedor', 'empresa', '20000000-0000-0000-0000-000000000005', 'Documentación fiscal incompleta o ilegible.')
ON CONFLICT (id_bitacora) DO NOTHING;

-- 12. EVIDENCIA CRIPTOGRÁFICA DE EJEMPLO (Sección 9)
INSERT INTO public.firma_transaccion (
  id_firma, id_pedido, id_usuario_firmante, id_empresa_firmante, tipo_operacion,
  contenido_canonico, hash_sha256, algoritmo, firma_digital, id_clave_publica, estado_verificacion, version_estructura
) VALUES (
  '97000000-0000-0000-0000-000000000001',
  '90000000-0000-0000-0000-000000000002',
  '30000000-0000-0000-0000-000000000001',
  '20000000-0000-0000-0000-000000000001',
  'confirmacion_pedido_directo',
  public.fn_obtener_payload_canonico_pedido('90000000-0000-0000-0000-000000000002'),
  'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
  'ECDSA-P256-SHA256',
  'DEMO_SEED_SIGNATURE_REPLACE_BY_EDGE_FUNCTION_SIGN_TRANSACTION',
  'trimexi-ecdsa-p256-v1',
  'pendiente',
  '1.0'
) ON CONFLICT (id_firma) DO NOTHING;
