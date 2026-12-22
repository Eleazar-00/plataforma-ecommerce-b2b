# Seguridad Criptográfica, Pasarela de Pagos y Cumplimiento Fiscal SAT — Trimexi.com

## 1. Arquitectura de pagos implementada
Trimexi.com integra **Mercado Pago México (Checkout Pro / API oficial en MXN)** como pasarela de pagos tokenizada, conservando íntegros los métodos existentes de **transferencia bancaria (SPEI)** y **depósito bancario directo**, así como la firma criptográfica interna de integridad de pedidos (`ECDSA-P256-SHA256`).

### Flujo seguro extremo a extremo
1. **Cálculo en servidor:** El comprador elige *Pasarela segura Mercado Pago* en `paginas/pagos/registrar-pago.html`. El navegador únicamente envía `id_pedido` y `metodo_pago_sat` (`PUE` o `PPD`) a la Edge Function `create-payment-preference`. El importe siempre se consulta en PostgreSQL (`public.pedido.total`).
2. **Tokenización y 3D Secure 2:** El cobro ocurre directamente en el entorno cifrado HTTPS/TLS de Mercado Pago (`binary_mode: false` para habilitar retos 3D Secure 2). Trimexi.com **nunca solicita, transmite ni almacena** PAN completo, CVV/CVC ni contraseñas bancarias.
3. **Validación criptográfica de Webhook (HMAC-SHA256):** Mercado Pago notifica a `supabase/functions/payment-webhook/index.ts`. El servidor extrae `x-signature` (`ts`, `v1`), `x-request-id` y `data.id`, valida la antigüedad del timestamp (ventana anti-replay de 300 s), reconstruye el manifest oficial `id:<data.id>;request-id:<x-request-id>;ts:<ts>;`, calcula HMAC-SHA256 con `MP_WEBHOOK_SECRET` y compara en tiempo constante.
4. **Idempotencia:** Cada evento se registra en `public.webhook_notificacion_pago` con `clave_idempotencia` única. Cualquier reenvío del mismo evento se ignora sin duplicar cargos ni actualizaciones.
5. **Verificación directa con API oficial:** Tras validar la firma, el backend consulta `GET https://api.mercadopago.com/v1/payments/{id}` con `MP_ACCESS_TOKEN` y comprueba existencia, `external_reference`, importe exacto, moneda `MXN`, `live_mode` vs entorno y `collector_id`.
6. **Actualización atómica:** Solo cuando el estado definitivo es `approved` (mapeado a `confirmado`), `fn_confirmar_pago_pasarela` confirma la reserva de inventario y cambia `pedido.estado` a `pagado`. Un estado `authorized` o el retorno visual del usuario a la URL de éxito jamás marcan el pedido como pagado.

---

## 2. Integración fiscal SAT (CFDI 4.0 y Complemento para Recepción de Pagos 2.0)
- La firma de Webhooks de Mercado Pago (HMAC-SHA256) y la firma interna de pedidos (ECDSA P-256) **son independientes de la e.firma y del CSD del SAT**.
- **Nunca** se solicita la `e.firma`, archivos `.cer`/`.key` ni contraseña del SAT al comprador.
- Para operaciones en una sola exhibición (`PUE`) se prepara un borrador CFDI de Ingreso (`I_ingreso`).
- Para operaciones diferidas o en parcialidades (`PPD`) se habilita la preparación del **Complemento para Recepción de Pagos 2.0** (`P_complemento_pago_20`) mediante `supabase/functions/cfdi-prepare/index.ts`, calculando automáticamente la fecha límite conforme a la **Regla 2.7.1.32 de la RMF** (quinto día natural del mes siguiente al mes de cobro) y llevando control de `num_parcialidad`, `saldo_anterior`, `importe_pagado` y `saldo_insoluto`.
- **Requisitos externos pendientes (sin simular timbrado):** Mientras no se configuren `SAT_PAC_PROVIDER`, `SAT_PAC_API_KEY` y el CSD del emisor (`SAT_CSD_CERT_PEM`, `SAT_CSD_KEY_PEM`, `SAT_CSD_PASSWORD`) en Supabase Secrets, los registros se conservan con `uuid_fiscal = NULL` y `estado_timbrado = 'pendiente_configuracion_pac'`.

---

## 3. Configuración en Mercado Pago (Pruebas / Sandbox y Producción)

### Paso A: Aplicar migración y desplegar Edge Functions
```bash
supabase db push
supabase functions deploy create-payment-preference
supabase functions deploy payment-webhook --no-verify-jwt
supabase functions deploy verify-payment-status
supabase functions deploy cfdi-prepare
```
> Nota: `payment-webhook` usa `--no-verify-jwt` porque Mercado Pago autentica sus notificaciones con su encabezado criptográfico `x-signature` (HMAC-SHA256), no con JWT de usuario.

### Paso B: Entorno de pruebas (Sandbox)
1. En el panel de Mercado Pago Developers crea una aplicación de pruebas y obtén tu **Access Token de prueba** (`TEST-...`).
2. En **Webhooks** configura la URL HTTPS de notificaciones:
   `https://<TU-PROYECTO>.supabase.co/functions/v1/payment-webhook`
3. Suscribe los eventos de **Pagos (`payment`)** y copia la **Clave secreta** de firma Webhook.
4. Carga los secretos exclusivamente en el servidor de Supabase (nunca en `.env.local` ni variables `VITE_*`):
   ```bash
   supabase secrets set MP_ENVIRONMENT="sandbox"
   supabase secrets set MP_ACCESS_TOKEN="TEST-..."
   supabase secrets set MP_WEBHOOK_SECRET="..."
   supabase secrets set APP_BASE_URL="https://tu-dominio-https.com"
   supabase secrets set MP_WEBHOOK_URL="https://<TU-PROYECTO>.supabase.co/functions/v1/payment-webhook"
   ```

### Paso C: Paso a Producción
1. Obtén el **Access Token de producción** (`APP_USR-...`), el `collector_id` de tu cuenta comercial y la **Clave secreta de Webhook de producción** en Mercado Pago.
2. Verifica que `APP_BASE_URL` y `MP_WEBHOOK_URL` utilicen certificados HTTPS válidos (TLS 1.2 / 1.3).
3. Actualiza los secretos en Supabase con `MP_ENVIRONMENT="produccion"`, `MP_ACCESS_TOKEN`, `MP_WEBHOOK_SECRET` y `MP_COLLECTOR_ID`.
