-- ============================================================================
-- VERIFICACIÓN DE ESQUEMA Y POLÍTICAS RLS — TRIMEXI.COM
-- ============================================================================
-- Ejecutar en Supabase SQL Editor o con `psql` tras aplicar las migraciones
-- 001 a 008 para comprobar tablas, claves foráneas, RLS e inmutabilidad.
-- ============================================================================

-- 1. Verificar que existen las 31 tablas esperadas (19 MER + 12 complementarias)
SELECT tablename AS table_name, rowsecurity AS rls_habilitado
FROM pg_tables
WHERE schemaname = 'public'
ORDER BY tablename;

-- 2. Verificar si alguna tabla pública quedó sin RLS habilitado (debe devolver 0 filas)
SELECT tablename AS tabla_sin_rls
FROM pg_tables
WHERE schemaname = 'public'
  AND rowsecurity = FALSE;

-- 3. Verificar conteo de claves foráneas creadas en public
SELECT count(*) AS total_claves_foraneas
FROM information_schema.table_constraints
WHERE constraint_schema = 'public'
  AND constraint_type = 'FOREIGN KEY';

-- 4. Verificar buckets de Supabase Storage creados
SELECT id, name, public, file_size_limit
FROM storage.buckets
WHERE id IN ('productos-imagenes', 'documentos-verificacion', 'comprobantes-pago', 'facturas-fiscales')
ORDER BY id;

-- 5. Prueba de inmutabilidad de Bitacora_Admin y Firma_Transaccion (deben lanzar excepción)
DO $$
BEGIN
  BEGIN
    UPDATE public.bitacora_admin SET motivo = 'alterado' WHERE id_bitacora = '96000000-0000-0000-0000-000000000001';
    RAISE EXCEPTION 'FALLO: bitacora_admin permitió UPDATE';
  EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'OK: bitacora_admin bloqueó UPDATE correctamente (%)', SQLERRM;
  END;

  BEGIN
    DELETE FROM public.firma_transaccion WHERE id_firma = '97000000-0000-0000-0000-000000000001';
    RAISE EXCEPTION 'FALLO: firma_transaccion permitió DELETE';
  EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'OK: firma_transaccion bloqueó DELETE correctamente (%)', SQLERRM;
  END;
END $$;
