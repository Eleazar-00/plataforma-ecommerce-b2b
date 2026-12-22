#!/usr/bin/env node
/**
 * Crea en Supabase Auth los 6 usuarios de prueba definidos en supabase/seed.sql
 * (Comprador, Proveedor aprobado, Rol dual, Proveedor pendiente, Proveedor rechazado
 * y Administrador) y enlaza su `auth_user_id` en `public.usuario`.
 *
 * Uso (solo entorno local o de pruebas académicas, nunca desde el navegador):
 *   SUPABASE_URL=http://127.0.0.1:54321 \
 *   SUPABASE_SERVICE_ROLE_KEY=<tu_service_role_key> \
 *   TRIMEXI_SEED_PASSWORD=<contrasena_temporal_pruebas> \
 *   node scripts/seed-auth-users.mjs
 */
import { createClient } from '@supabase/supabase-js';

const url = process.env.SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const password = process.env.TRIMEXI_SEED_PASSWORD;

if (!url || !serviceKey || !password) {
  console.error('Faltan variables: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY y TRIMEXI_SEED_PASSWORD.');
  process.exit(1);
}

const supabase = createClient(url, serviceKey, {
  auth: { autoRefreshToken: false, persistSession: false }
});

const usuariosPrueba = [
  { id_usuario: '30000000-0000-0000-0000-000000000001', email: 'comprador@trimexi.test', nombre: 'Juan Pérez Martínez',    rol: 'Comprador' },
  { id_usuario: '30000000-0000-0000-0000-000000000002', email: 'proveedor@trimexi.test', nombre: 'María González López',   rol: 'Proveedor aprobado' },
  { id_usuario: '30000000-0000-0000-0000-000000000003', email: 'dual@trimexi.test',      nombre: 'Carlos Rodríguez Silva', rol: 'Rol dual (Comprador + Proveedor aprobado)' },
  { id_usuario: '30000000-0000-0000-0000-000000000004', email: 'pendiente@trimexi.test', nombre: 'Laura Méndez Torres',    rol: 'Proveedor pendiente' },
  { id_usuario: '30000000-0000-0000-0000-000000000006', email: 'rechazado@trimexi.test', nombre: 'Roberto Salinas Cruz',   rol: 'Proveedor rechazado' },
  { id_usuario: '30000000-0000-0000-0000-000000000005', email: 'admin@trimexi.test',     nombre: 'Administrador Trimexi',  rol: 'Administrador' }
];

for (const u of usuariosPrueba) {
  const { data: creado, error } = await supabase.auth.admin.createUser({
    email: u.email,
    password,
    email_confirm: true,
    user_metadata: { nombre: u.nombre, rol_demo: u.rol }
  });

  let authUserId = creado?.user?.id;
  if (error && !authUserId) {
    const { data: lista } = await supabase.auth.admin.listUsers();
    const existente = lista?.users?.find((item) => item.email === u.email);
    authUserId = existente?.id;
  }

  if (!authUserId) {
    console.error(`No se pudo crear/ubicar ${u.email}:`, error?.message);
    continue;
  }

  const { error: errLink } = await supabase
    .from('usuario')
    .update({ auth_user_id: authUserId })
    .eq('id_usuario', u.id_usuario);

  if (errLink) {
    console.error(`Error enlazando ${u.email}:`, errLink.message);
  } else {
    console.log(`OK [${u.rol}]: ${u.email} enlazado a public.usuario (${u.id_usuario})`);
  }
}
