#!/usr/bin/env bash
set -euo pipefail

echo "=== Trimexi.com — Inicio en modalidad LOCAL (Docker + Supabase CLI) ==="

if ! command -v docker >/dev/null 2>&1; then
  echo "Error: Docker no está instalado o no se encuentra en PATH."
  exit 1
fi

if ! command -v supabase >/dev/null 2>&1; then
  echo "Error: Supabase CLI no está instalado. Instálalo desde https://supabase.com/docs/guides/cli"
  exit 1
fi

if [ ! -f ".env.local" ]; then
  echo "Creando .env.local desde .env.example..."
  cp .env.example .env.local
  echo "Completa VITE_SUPABASE_URL y VITE_SUPABASE_PUBLISHABLE_KEY con los datos de 'supabase status'."
fi

echo "1. Iniciando servicios locales de Supabase (PostgreSQL, Auth, Storage, Studio)..."
supabase start

echo "2. Aplicando migraciones y datos de prueba locales..."
supabase db reset

echo "3. Levantando contenedor web de Trimexi.com (http://localhost:5173)..."
docker compose up --build
