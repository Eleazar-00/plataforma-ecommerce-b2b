# Documentación del Mecanismo de Firma Criptográfica — Trimexi.com

## 1. Propósito y alcance (Sección 9 del documento de análisis)
En una plataforma de comercio electrónico B2B al mayoreo, la aceptación de una cotización o la confirmación de un pedido compromete precios escalonados, descuentos, envío, impuestos y condiciones de entrega. Trimexi.com implementa un mecanismo criptográfico interno para garantizar la **integridad y trazabilidad** de dichas aceptaciones.

> **Aclaración obligatoria respecto al SAT:**  
> Este mecanismo es una **firma criptográfica interna de integridad y aceptación comercial para fines académicos**. **NO** equivale a la `e.firma` del SAT, Certificado de Sello Digital (CSD), timbrado de CFDI ni firma electrónica avanzada con validez fiscal o legal. Trimexi.com no se conecta con el SAT ni con proveedores PAC; las facturas PDF/XML se adjuntan únicamente como documentos proporcionados por las empresas.

---

## 2. Arquitectura y flujo de generación

1. **Disparador:** Al confirmar un pedido directo (`fn_confirmar_carrito_directo`) o aceptar una cotización vigente (`fn_aceptar_cotizacion`), el cliente invoca la Edge Function protegida `supabase/functions/sign-transaction/index.ts`.
2. **Validación de sesión y pertenencia:** La Edge Function valida el JWT de Supabase Auth y comprueba que el usuario autenticado pertenece a la empresa compradora o proveedora del pedido.
3. **Construcción del payload canónico en servidor:** Nunca se confía en los importes enviados desde el navegador. La función llama a `public.fn_obtener_payload_canonico_pedido(p_id_pedido)` en PostgreSQL para recuperar de forma determinista:
   - Versión de estructura (`1.0`), folio, origen, fecha UTC.
   - Datos de empresa compradora y proveedora (`id_empresa`, `razon_social`, `rfc`).
   - Líneas de producto ordenadas (`id_producto`, `nombre`, `variante`, `cantidad`, `precio_unitario`, `subtotal`).
   - Totales congelados (`subtotal`, `descuento`, `envio`, `tasa_iva`, `iva`, `total`, moneda `MXN`) y condiciones acordadas.
4. **Cálculo de hash y firma digital:**
   - Se serializa el JSON de forma canónica (claves ordenadas alfabéticamente) y se calcula su **hash SHA-256** (64 caracteres hexadecimales).
   - Se firma mediante **ECDSA sobre curva P-256 con SHA-256 (`ECDSA-P256-SHA256`)** utilizando la clave privada almacenada exclusivamente como secreto de servidor (`TRIMEXI_SIGNING_PRIVATE_KEY_PEM`).
5. **Persistencia inmutable:** La evidencia se guarda en `public.firma_transaccion`, protegida por políticas RLS y por el trigger `trg_firma_transaccion_inmutable` que bloquea cualquier `UPDATE` o `DELETE`.

---

## 3. Verificación posterior de integridad

La Edge Function `supabase/functions/verify-transaction/index.ts` permite comprobar en cualquier momento que un pedido no ha sido alterado:
1. Recupera el registro histórico de `public.firma_transaccion`.
2. Vuelve a ejecutar `fn_obtener_payload_canonico_pedido` sobre el estado actual del pedido en PostgreSQL y recalcula su hash SHA-256.
3. Verifica que el hash recalculado coincida con `hash_sha256` y que el contenido canónico actual sea idéntico al firmado.
4. Valida la firma digital usando la clave pública (`TRIMEXI_SIGNING_PUBLIC_KEY_PEM`).
5. Registra el resultado de la auditoría en `public.firma_verificacion_log` (`integridad_ok: true/false`).

---

## 4. Gestión segura de llaves

- Generar par de llaves ECDSA P-256 sin guardar archivos en el repositorio:
  ```bash
  npm run keys:generate
  ```
- Configurar secretos en Supabase (nunca en `.env.local` ni variables `VITE_*`):
  ```bash
  supabase secrets set TRIMEXI_SIGNING_KEY_ID="trimexi-ecdsa-p256-v1"
  supabase secrets set TRIMEXI_SIGNING_PRIVATE_KEY_PEM="-----BEGIN PRIVATE KEY-----..."
  supabase secrets set TRIMEXI_SIGNING_PUBLIC_KEY_PEM="-----BEGIN PUBLIC KEY-----..."
  ```
- Prueba criptográfica local verificada en Node.js: `node tests/validacion-tecnica.mjs` (valida generación, verificación y rechazo automático ante una alteración de `$0.01 MXN`).
