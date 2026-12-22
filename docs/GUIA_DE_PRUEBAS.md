# Guía de Pruebas Funcionales y No Funcionales — Trimexi.com

Este documento contiene el procedimiento paso a paso para que el equipo de pruebas instale, configure y evalúe la versión estable de **Trimexi.com** en todos los perfiles y módulos (M1–M11 + Firma criptográfica).

---

## 1. Requisitos previos y puesta en marcha

### Opción A — Entorno Local (Docker + Supabase CLI)
1. Instala **Docker Desktop**, **Node.js 20+** y **Supabase CLI**.
2. Descomprime el paquete y entra a `proyecto-b2b-mayoreo/`.
3. Copia `.env.example` a `.env.local`:
   ```bash
   cp .env.example .env.local
   ```
4. Inicia Supabase local y aplica las 8 migraciones (`001` a `008`) + `seed.sql`:
   ```bash
   supabase start
   supabase db reset
   ```
5. Ejecuta `supabase status` y pega `API URL` y `Publishable/anon key` en `.env.local`.
6. Crea y enlaza los **6 usuarios reales en Supabase Auth**:
   ```bash
   npm install
   SUPABASE_URL=http://127.0.0.1:54321 \
   SUPABASE_SERVICE_ROLE_KEY="<service_role_de_supabase_status>" \
   TRIMEXI_SEED_PASSWORD="TrimexiQA2026!" \
   node scripts/seed-auth-users.mjs
   ```
7. Genera llaves ECDSA P-256 para las Edge Functions y configura los secretos:
   ```bash
   npm run keys:generate
   # Ejecuta los 3 comandos `supabase secrets set ...` impresos
   supabase functions serve
   ```
8. Inicia la aplicación web en Docker:
   ```bash
   docker compose up --build
   ```
   Abre `http://localhost:5173`.

### Opción B — Proyecto Supabase Alojado (Cloud)
1. Configura `.env.local` con tu `VITE_SUPABASE_URL` y `VITE_SUPABASE_PUBLISHABLE_KEY` de Supabase Cloud.
2. Enlaza y aplica migraciones (`supabase link --project-ref <REF> && supabase db push`) o ejecuta en orden `001` a `008` y `seed.sql` en el SQL Editor.
3. Ejecuta `scripts/seed-auth-users.mjs` apuntando a tu URL alojada y despliega las Edge Functions (`supabase functions deploy sign-transaction` y `verify-transaction`).
4. Levanta el contenedor web: `bash scripts/iniciar-alojado.sh`.

---

## 2. Perfiles de prueba disponibles

| Perfil | Correo (`Supabase Auth`) | Empresa asociada | Estado / Permisos esperados |
|---|---|---|---|
| **Visitante** | *(Sin iniciar sesión)* | — | Solo catálogo público, detalle de producto, perfil de proveedor verificado y registro. |
| **Empresa Compradora** | `comprador@trimexi.test` | Distribuidora Norte (`DCN200101A01`) | Acceso inmediato a carrito, cotizaciones, pedidos, pagos, seguimiento y perfil fiscal. |
| **Proveedor Aprobado** | `proveedor@trimexi.test` | TechDistribuidora MX (`TCI190512B02`) | Verificado: publica productos, precios por volumen, promociones, concilia pagos y envíos. |
| **Rol Dual** | `dual@trimexi.test` | Textiles Pacífico B2B (`TUP180320C03`) | Comprador + Proveedor verificado simultáneamente. |
| **Proveedor Pendiente** | `pendiente@trimexi.test` | Papelería Express (`PPE210815D04`) | Verificación `pendiente`: bloqueado para publicar productos o responder cotizaciones. |
| **Proveedor Rechazado** | `rechazado@trimexi.test` | Comercializadora Demo Rechazada (`CSD220410E05`) | Verificación `rechazado`: bloqueado para publicar productos o responder cotizaciones. |
| **Administrador** | `admin@trimexi.test` | *(Interno)* | Acceso exclusivo a M10: verificación, usuarios, categorías, moderación y bitácora inmutable. |

*(La contraseña de prueba es la que definiste en `TRIMEXI_SEED_PASSWORD` al correr `seed-auth-users.mjs`.)*

---

## 3. Casos de prueba funcionales (M1–M11 y Firma Criptográfica)

| ID | Módulo | Escenario | Perfil | Pasos clave | Resultado esperado |
|---|---|---|---|---|---|
| **PF-01** | M1 | Registro válido e inválido | Visitante | En `registro.html`, probar RFC inválido (ej. `ABC123`) y luego RFC válido + contraseña ≥ 8 caracteres como Comprador y como Proveedor. | Rechaza RFC inválido sin borrar campos válidos; crea empresa y perfil en Supabase; Proveedor queda en `pendiente`. |
| **PF-02** | M1 | Inicio/cierre de sesión y recuperación | Comprador / Proveedor / Admin | Iniciar sesión en `iniciar-sesion.html`, verificar redirección al panel del rol y probar `recuperar-contrasena.html`. | Autenticación real en Supabase Auth, menú filtrado por rol y solicitud de enlace temporal. |
| **PF-03** | M1 / Seguridad | Acceso no autorizado | Visitante / Comprador | Intentar abrir `paginas/administracion/panel-admin.html` o `paginas/proveedor/panel-proveedor.html`. | Redirección a `iniciar-sesion.html` o `403.html`; RLS bloquea consultas administrativas. |
| **PF-04** | M2 / Seguridad | Proveedor sin verificar intenta publicar | Proveedor pendiente y rechazado | Iniciar sesión con `pendiente@trimexi.test` o `rechazado@trimexi.test` e intentar registrar un producto en `publicar-producto.html`. | Operación bloqueada tanto en servicio como en política RLS `producto_insert_proveedor_verificado`. |
| **PF-05** | M2 / M10 | Publicación y aprobación de producto | Proveedor aprobado + Admin | Publicar producto con MOQ y 3 tramos escalonados sin traslapes; probar traslape; aprobar como Admin en `moderar-publicaciones.html`. | Traslape rechazado por trigger; producto nuevo queda `pendiente_aprobacion` hasta aprobación admin. |
| **PF-06** | M3 | Búsqueda y filtros combinados B2B | Visitante / Comprador | En `resultados-busqueda.html`, filtrar por categoría, rango de precio, MOQ máximo, estado y ordenamiento. | Solo aparecen productos `activo` de proveedores verificados que cumplen todos los criterios (AND). |
| **PF-07** | M4 | Cupón vigente vs. cupón vencido | Comprador | En carrito con productos de TechDistribuidora MX, probar `VENCIDO2025` y luego `TECH10B2B` (compra ≥ $25,000). | `VENCIDO2025` es rechazado con motivo claro sin alterar precios escalonados; `TECH10B2B` aplica 10% tras volumen. |
| **PF-08** | M5 | Cantidad menor al MOQ e inventario insuficiente | Comprador | En `producto.html` (Laptop MOQ 5, stock 120), intentar agregar 2 unidades y luego 500 unidades. | Sistema impide agregar y muestra el MOQ requerido o el stock disponible real. |
| **PF-09** | M5 / M6 | Carrito multi-proveedor y pedidos independientes | Comprador | Agregar Laptop (TechDistribuidora MX) y Camiseta (Textiles Pacífico B2B) al carrito y confirmar cada bloque. | Se agrupan en 2 bloques separados y generan 2 pedidos independientes con reserva de stock e IVA 16%. |
| **PF-10** | M6 | Cotización vigente vs. cotización vencida | Comprador | En `comparar-cotizaciones.html`, intentar aceptar la propuesta vencida (`81000000-...-0002`) y luego la vigente (`...-0001`). | La vencida se bloquea y cambia a `vencida`; la vigente congela condiciones, cierra la solicitud y crea el pedido. |
| **PF-11** | M7 | Registro, confirmación y rechazo de comprobante | Comprador + Proveedor | Subir comprobante en `registrar-pago.html`; en `conciliacion-pagos.html`, probar rechazo con motivo y luego confirmación. | Rechazo mantiene pedido en `pendiente_pago` y notifica; confirmación pasa pedido a `pagado` y descuenta stock definitivo. |
| **PF-12** | M6 / M8 | Cancelación antes vs. después del envío | Comprador | Intentar cancelar `TMX-2026-000102` (estado `enviado`) y cancelar un pedido en `pendiente_pago`. | Bloquea cancelación unilateral tras `enviado` (orienta a incidencia); cancelación previa libera stock reservado. |
| **PF-13** | M8 | Confirmación de entrega e incidencias | Comprador | Sobre `TMX-2026-000103` (estado `entregado`), probar confirmación de recepción (`cerrado`) o reporte de incidencia/devolución. | Actualiza estado en BD y notifica a Proveedor y Administrador. |
| **PF-14** | M9 | Datos fiscales y facturas PDF/XML | Comprador + Proveedor | Guardar perfil fiscal en `perfil-fiscal.html`; proveedor adjunta PDF y XML en `pedidos-recibidos.html`. | Valida RFC (12/13) y CP (5 dígitos); archivos guardados en bucket privado `facturas-fiscales` sin timbrado SAT. |
| **PF-15** | Sec. 9 | Generación y verificación de firma criptográfica | Comprador / Proveedor | Confirmar pedido o aceptar cotización; abrir `detalle-pedido.html` y pulsar **Verificar integridad SHA-256 / ECDSA**. | `sign-transaction` genera evidencia inmutable y `verify-transaction` confirma `integridad_ok: true`. |
| **PF-16** | M10 / M11 | Verificación, bitácora inmutable y mensajería | Admin + Comprador | Aprobar/rechazar `Papelería Express` en `verificar-proveedores.html`; revisar `bitacora-auditoria.html`; enviar mensaje en `mensajes.html`. | Acción registrada en `bitacora_admin`; cualquier `UPDATE`/`DELETE` a bitácora o firmas falla por trigger. |

---

## 4. Pruebas no funcionales y de seguridad

- **PNF-01 (Usabilidad y responsividad):** Comprobar escritorio (1280px+), tableta (768px) y móvil (390px) en catálogo, carrito y paneles.
- **PNF-02 (Aislamiento RLS):** Ejecutar `supabase/tests/rls_tests.sql` en SQL Editor y comprobar `0` tablas sin RLS y bloqueo de modificación en `bitacora_admin` y `firma_transaccion`.
- **PNF-03 (Intento de modificar información protegida):** Desde consola con sesión de proveedor, intentar `UPDATE empresa SET estado_verificacion='verificado'` o `UPDATE pedido SET total=1` → debe ser rechazado por los triggers de la migración `008`.
- **PNF-04 (Validación de archivos y Storage privado):** Intentar subir un `.exe` o archivo > 10 MB; intentar abrir sin sesión una URL de `comprobantes-pago` o `documentos-verificacion` → acceso denegado.
- **PNF-05 (Pruebas automatizadas locales):** Ejecutar `node tests/validacion-tecnica.mjs` y verificar `5/5 PASS`.

Registra todos tus resultados en `docs/PLANTILLA_RESULTADOS_PRUEBAS.md`.
