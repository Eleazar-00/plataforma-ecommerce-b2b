# ==============================================================================
# Trimexi.com — Dockerfile Multi-etapa (Vite + HTML5/CSS3/JS puro)
# ==============================================================================
# Target `development`: servidor Vite en caliente en el puerto 5173.
# Target `production`:  compila MPA con Vite y sirve estáticos con Nginx.
# ==============================================================================

FROM node:20-alpine AS base
WORKDIR /app
COPY package.json package-lock.json* ./

# --- Etapa de desarrollo ---
FROM base AS development
RUN npm install
COPY . .
EXPOSE 5173
ENV CHOKIDAR_USEPOLLING=true
CMD ["npm", "run", "dev"]

# --- Etapa de compilación ---
FROM base AS builder
ARG VITE_SUPABASE_URL
ARG VITE_SUPABASE_PUBLISHABLE_KEY
ENV VITE_SUPABASE_URL=${VITE_SUPABASE_URL}
ENV VITE_SUPABASE_PUBLISHABLE_KEY=${VITE_SUPABASE_PUBLISHABLE_KEY}
RUN npm install
COPY . .
RUN npm run build

# --- Etapa de producción ---
FROM nginx:1.27-alpine AS production
COPY --from=builder /app/dist /usr/share/nginx/html
EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]
