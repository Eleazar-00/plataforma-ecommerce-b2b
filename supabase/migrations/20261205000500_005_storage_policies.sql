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
