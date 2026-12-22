# Guía de Instalación, Docker y Configuración de Supabase — Trimexi.com

## 1. Requisitos del equipo
- **Docker Desktop** (o Docker Engine + Docker Compose v2).
- **Node.js 20 LTS** o superior y **npm**.
- **Supabase CLI** (obligatorio para modalidad local y recomendado para despliegue de migraciones/Edge Functions).

---

## 2. Instalación inicial del proyecto
```bash
cd proyecto-b2b-mayoreo
npm install
cp .env.example .env.local
```

---

## 3. Configuración de Supabase

### Modalidad Local (Supabase CLI en contenedores Docker)
1. Inicia la pila local de Supabase (PostgreSQL 15, Auth, Storage, Studio, Edge Runtime):
   ```bash
   supabase start
   ```
2. Aplica las **8 migraciones SQL** (`001` a `008`) y carga los datos iniciales (`supabase/seed.sql`):
   ```bash
   supabase db reset
   ```
3. Consulta credenciales locales con `supabase status` y copia `API URL` y `Publishable/anon key` en `.env.local`:
   ```env
   VITE_SUPABASE_URL=http://127.0.0.1:54321
   VITE_SUPABASE_PUBLISHABLE_KEY=<tu_publishable_o_anon_key>
   ```
4. Crea y enlaza los **6 usuarios de prueba reales en Supabase Auth**:
   ```bash
   SUPABASE_URL=http://127.0.0.1:54321 \
   SUPABASE_SERVICE_ROLE_KEY="<service_role_de_supabase_status>" \
   TRIMEXI_SEED_PASSWORD="TrimexiQA2026!" \
   node scripts/seed-auth-users.mjs
   ```
5. Configura las llaves de firma criptográfica (`npm run keys:generate` + `supabase secrets set ...`) y ejecuta `supabase functions serve`.

### Modalidad Alojada (Proyecto Supabase Cloud)
*(Un proyecto alojado de Supabase es un servicio externo administrado y no se ejecuta dentro del contenedor Docker de la aplicación.)*
1. En **Project Settings → API**, copia `Project URL` y `Publishable key` (o `anon key` heredada) dentro de `.env.local`.
2. Aplica las migraciones en orden exacto (`001` a `008`) con `supabase link --project-ref <REF> && supabase db push` o desde el **SQL Editor**.
3. Opcionalmente ejecuta `supabase/seed.sql` y luego `node scripts/seed-auth-users.mjs` con tu `SUPABASE_URL` y `SUPABASE_SERVICE_ROLE_KEY` en terminal local (nunca en el código ni en `.env.local`).
4. Despliega las Edge Functions y sus secretos ECDSA:
   ```bash
   supabase functions deploy sign-transaction
   supabase functions deploy verify-transaction
   ```
5. Ejecuta `supabase/tests/rls_tests.sql` en el SQL Editor para verificar las 31 tablas con RLS, los 4 buckets de Storage y los triggers de inmutabilidad.

---

## 4. Ejecución mediante Docker

- **Arranque rápido (Modalidad Local):**
  ```bash
  bash scripts/iniciar-local.sh
  ```
- **Arranque rápido (Modalidad Alojada):**
  ```bash
  bash scripts/iniciar-alojado.sh
  ```
- **Arranque manual:**
  ```bash
  docker compose up --build
  ```
- **Detener servicios:**
  ```bash
  docker compose down
  # Si usaste modalidad local:
  supabase stop
  ```

La aplicación quedará disponible en **`http://localhost:5173`** (o `http://localhost:8080` con perfil de producción: `docker compose --profile prod up --build`).
