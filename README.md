# Trimexi.com — Plataforma B2B de Comercio al Mayoreo

Plataforma web de comercio electrónico B2B orientada a la compra y venta de mercancía al mayoreo entre empresas en México.

## Tecnologías
- **Frontend:** HTML5, CSS3 y JavaScript puro (ES6+) con **Vite** en modo multipágina (sin React, Angular ni Vue).
- **Backend / Datos:** **Supabase** (PostgreSQL, Auth, Storage, Edge Functions y Supabase CLI).
- **Contenedores:** **Docker** y **Docker Compose**.

## Funcionalidades principales
- **Gestión de roles:** Comprador, Proveedor (con flujo de verificación), Rol dual y Administrador.
- **Catálogo y compras B2B:** Publicación de productos al mayoreo, carrito de compras y gestión de pedidos.
- **Seguridad y auditoría:** Políticas de seguridad a nivel de fila (RLS) en PostgreSQL y firma criptográfica de transacciones (ECDSA P-256) mediante Edge Functions.
- **Interfaz y operación:** Modo oscuro, validaciones en cliente/servidor y base de datos estructurada en 31 tablas.

## Capturas de pantalla
**Pantalla principal**
![Pantalla principal](imagenes/screenshots/inicio.png)

**Catálogo de productos**
![Catálogo de productos](imagenes/screenshots/catalogo1.png)

![Catálogo de productos](imagenes/screenshots/catalogo2.png)

**Pantalla de adminstrador**
![Pantalla de adminstrador](imagenes/screenshots/panel-admin.png)

## Configuración inicial

1. Instala dependencias (necesario para scripts de utilidades y ejecución fuera de Docker):
   ```bash
   npm install
   ```
2. Copia la plantilla de variables de entorno:
   ```bash
   cp .env.example .env.local
   ```
3. Completa `VITE_SUPABASE_URL` y `VITE_SUPABASE_PUBLISHABLE_KEY` (o `VITE_SUPABASE_ANON_KEY` si tu proyecto usa clave heredada).  
   **Nunca** agregues `SUPABASE_SERVICE_ROLE_KEY` ni llaves privadas con prefijo `VITE_`.

## Ejecución de migraciones y usuarios de prueba en Supabase

### Opción A — Supabase Local (Supabase CLI + Docker)
```bash
supabase start
supabase db reset
```
Esto aplica en orden las **8 migraciones** (`001` a `008`) y carga `supabase/seed.sql`.

Crea y enlaza los **6 usuarios reales de prueba en Supabase Auth** (Comprador, Proveedor aprobado, Rol dual, Proveedor pendiente, Proveedor rechazado y Administrador):
```bash
SUPABASE_URL=http://127.0.0.1:54321 \
SUPABASE_SERVICE_ROLE_KEY="<service_role_de_supabase_status>" \
TRIMEXI_SEED_PASSWORD="TrimexiQA2026!" \
node scripts/seed-auth-users.mjs
```

### Opción B — Proyecto Supabase Alojado (Cloud)
Con Supabase CLI enlazado a tu proyecto:
```bash
supabase link --project-ref <TU_PROJECT_REF>
supabase db push
```
O ejecuta manualmente en el **SQL Editor** de Supabase en este orden exacto:
1. `supabase/migrations/20261205000100_001_initial_schema.sql`
2. `supabase/migrations/20261205000200_002_relationships_constraints.sql`
3. `supabase/migrations/20261205000300_003_functions_triggers.sql`
4. `supabase/migrations/20261205000400_004_rls_policies.sql`
5. `supabase/migrations/20261205000500_005_storage_policies.sql`
6. `supabase/migrations/20261205000600_006_transaction_signatures.sql`
7. `supabase/migrations/20261205000700_007_rpc_registro_y_estadisticas.sql`
8. `supabase/migrations/20261205000800_008_security_hardening.sql`
9. *(Datos de prueba)* `supabase/seed.sql` + `node scripts/seed-auth-users.mjs`
10. *(Verificación)* `supabase/tests/rls_tests.sql`

### Secretos y Edge Functions (Firma criptográfica ECDSA P-256)
```bash
npm run keys:generate
# Ejecuta los comandos `supabase secrets set ...` impresos en consola
supabase functions deploy sign-transaction
supabase functions deploy verify-transaction
```

## Ejecución mediante Docker

- **Modalidad Local (Docker + Supabase CLI):** `bash scripts/iniciar-local.sh` (detener: `docker compose down && supabase stop`).
- **Modalidad Alojada (Docker + Supabase Cloud):** `bash scripts/iniciar-alojado.sh` (detener: `docker compose down`).  
  *(Nota: el proyecto Supabase Cloud es un servicio externo administrado y no se ejecuta dentro del contenedor Docker.)*

La plataforma estará disponible en `http://localhost:5173`.

## Pruebas técnicas y documentación del equipo
- Pruebas técnicas locales (criptografía ECDSA, validadores, RLS y seguridad): `node tests/validacion-tecnica.mjs`
- `docs/GUIA_DE_PRUEBAS.md` — Guía completa de pruebas funcionales y no funcionales para el equipo.
- `docs/PLANTILLA_RESULTADOS_PRUEBAS.md` — Plantilla de registro de resultados y defectos.
- `docs/DICCIONARIO_DE_DATOS.md` — Diccionario completo de las 31 tablas y matriz del MER.
- `docs/ESTADO_DEL_PROYECTO.md` — Bitácora técnica de iteraciones y estado actual.
