#!/usr/bin/env bash
set -euo pipefail

echo "=== Trimexi.com — Inicio en modalidad ALOJADA (Docker + Supabase Cloud) ==="

if ! command -v docker >/dev/null 2>&1; then
  echo "Error: Docker no está instalado o no se encuentra en PATH."
  exit 1
fi

if [ ! -f ".env.local" ]; then
  echo "Error: No existe .env.local."
  echo "Copia .env.example a .env.local y configura VITE_SUPABASE_URL y VITE_SUPABASE_PUBLISHABLE_KEY."
  exit 1
fi

echo "Levantando contenedor web de Trimexi.com conectado a Supabase Cloud (http://localhost:5173)..."
docker compose up --build
