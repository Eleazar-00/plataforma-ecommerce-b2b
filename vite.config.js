import { defineConfig } from 'vite';
import { resolve, relative } from 'node:path';
import { readdirSync, statSync } from 'node:fs';

/**
 * Descubre automáticamente index.html y todas las páginas HTML bajo paginas/
 * para construir la aplicación multipágina (MPA) sin frameworks frontend.
 */
function descubrirEntradasHtml(directorioRaiz) {
  const entradas = {
    main: resolve(directorioRaiz, 'index.html')
  };

  const carpetaPaginas = resolve(directorioRaiz, 'paginas');

  function recorrer(dirActual) {
    for (const elemento of readdirSync(dirActual)) {
      const rutaCompleta = resolve(dirActual, elemento);
      const info = statSync(rutaCompleta);
      if (info.isDirectory()) {
        recorrer(rutaCompleta);
      } else if (elemento.endsWith('.html')) {
        const clave = relative(directorioRaiz, rutaCompleta)
          .replace(/\\/g, '/')
          .replace(/\.html$/, '')
          .replace(/[^a-zA-Z0-9/_-]/g, '_');
        entradas[clave] = rutaCompleta;
      }
    }
  }

  recorrer(carpetaPaginas);
  return entradas;
}

export default defineConfig({
  root: '.',
  publicDir: 'public',
  server: {
    host: '0.0.0.0',
    port: 5173,
    strictPort: true,
    watch: {
      usePolling: process.env.CHOKIDAR_USEPOLLING === 'true'
    }
  },
  preview: {
    host: '0.0.0.0',
    port: 4173,
    strictPort: true
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    rollupOptions: {
      input: descubrirEntradasHtml(process.cwd())
    }
  }
});
