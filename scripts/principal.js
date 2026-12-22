/* ============================================================================
   PRINCIPAL.JS — Utilidades globales y gestión de tema visual Trimexi.com
   ============================================================================
   La autenticación, pedidos y pagos se administran exclusivamente en Supabase
   (src/app/trimexiApp.js y src/services/). localStorage se utiliza únicamente
   para la preferencia visual de tema (claro / oscuro).
   ============================================================================ */

'use strict';

const ROLES = {
  VISITANTE: 'visitante',
  COMPRADOR: 'comprador',
  PROVEEDOR: 'proveedor',
  ADMIN: 'admin'
};

const CLAVE_TEMA_UI = 'trimexi_tema';

function obtenerTemaGuardado() {
  try {
    const guardado = localStorage.getItem(CLAVE_TEMA_UI);
    if (guardado === 'oscuro' || guardado === 'claro') return guardado;
  } catch {}
  if (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) {
    return 'oscuro';
  }
  return 'claro';
}

function aplicarTema(tema) {
  const normalizado = tema === 'oscuro' ? 'oscuro' : 'claro';
  document.documentElement.setAttribute('data-tema', normalizado);
  try {
    localStorage.setItem(CLAVE_TEMA_UI, normalizado);
  } catch {}
  const btn = document.getElementById('boton-tema');
  if (btn) {
    btn.setAttribute('aria-pressed', String(normalizado === 'oscuro'));
    btn.innerHTML = normalizado === 'oscuro' ? '☀️ Claro' : '🌙 Oscuro';
    btn.title = normalizado === 'oscuro' ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro';
  }
  return normalizado;
}

function alternarTema() {
  const actual = document.documentElement.getAttribute('data-tema') || obtenerTemaGuardado();
  return aplicarTema(actual === 'oscuro' ? 'claro' : 'oscuro');
}

function inicializarBotonTema() {
  const btn = document.getElementById('boton-tema');
  if (btn && !btn.dataset.temaBound) {
    btn.dataset.temaBound = '1';
    btn.addEventListener('click', () => alternarTema());
  }
  aplicarTema(document.documentElement.getAttribute('data-tema') || obtenerTemaGuardado());
}

function inicializarValidacionBasicaCampos() {
  document.querySelectorAll('input[type="tel"], input[name="telefono"]').forEach((el) => {
    if (el.dataset.valBound) return;
    el.dataset.valBound = '1';
    el.setAttribute('maxlength', '10');
    el.setAttribute('inputmode', 'numeric');
    el.addEventListener('input', () => {
      const limpio = el.value.replace(/\D/g, '').slice(0, 10);
      if (el.value !== limpio) el.value = limpio;
    });
  });

  document.querySelectorAll('input[name="rfc"]').forEach((el) => {
    if (el.dataset.valBound) return;
    el.dataset.valBound = '1';
    el.setAttribute('maxlength', '13');
    el.addEventListener('input', () => {
      el.value = el.value.toUpperCase().replace(/[^A-ZÑ&0-9]/g, '').slice(0, 13);
    });
  });

  document.querySelectorAll('input[name="codigo_postal"]').forEach((el) => {
    if (el.dataset.valBound) return;
    el.dataset.valBound = '1';
    el.setAttribute('maxlength', '5');
    el.setAttribute('inputmode', 'numeric');
    el.addEventListener('input', () => {
      el.value = el.value.replace(/\D/g, '').slice(0, 5);
    });
  });

  document.querySelectorAll('input, textarea').forEach((el) => {
    if (el.type === 'hidden' || el.type === 'file' || el.type === 'checkbox' || el.type === 'radio') return;
    if (el.maxLength > 0 && !el.dataset.maxBound) {
      el.dataset.maxBound = '1';
      el.addEventListener('input', () => {
        if (el.value.length > el.maxLength) {
          el.value = el.value.slice(0, el.maxLength);
        }
      });
    }
    if (el.type === 'number' && el.max !== '' && !el.dataset.numMaxBound) {
      el.dataset.numMaxBound = '1';
      el.addEventListener('input', () => {
        const maxVal = Number(el.max);
        const num = Number(el.value);
        if (el.value !== '' && Number.isFinite(maxVal) && Number.isFinite(num) && num > maxVal) {
          el.setCustomValidity(`El valor máximo permitido es ${el.max}.`);
        } else {
          el.setCustomValidity('');
        }
      });
    }
  });
}

function inicializarLogosMarca() {
  const candidatos = [
    'logo.png',
    'logo.jpg',
    'logo.jpeg',
    'logo.webp',
    'logo.svg',
    'logo-trimexi.png',
    'logo-trimexi.jpg',
    'logo-trimexi.svg',
    'logo-trimexi.webp'
  ];

  document.querySelectorAll('img.logo__imagen[data-logo-base]').forEach((img) => {
    if (img.dataset.logoInit) return;
    img.dataset.logoInit = '1';
    const base = img.dataset.logoBase || `${obtenerRutaBase()}imagenes/logos/`;
    let idx = 0;

    const probarSiguiente = () => {
      if (idx >= candidatos.length) {
        img.style.display = 'none';
        return;
      }
      const ruta = `${base}${candidatos[idx++]}`;
      const probe = new Image();
      probe.onload = () => {
        img.src = ruta;
        img.style.display = 'inline-block';
      };
      probe.onerror = probarSiguiente;
      probe.src = ruta;
    };

    probarSiguiente();
  });
}

// Aplicar tema inmediatamente para evitar destello blanco
aplicarTema(obtenerTemaGuardado());

document.addEventListener('DOMContentLoaded', () => {
  inicializarBotonTema();
  inicializarMenuUsuario();
  inicializarValidacionBasicaCampos();
  inicializarLogosMarca();
});

function inicializarMenuUsuario() {
  const boton = document.getElementById('boton-menu-usuario');
  const desplegable = document.getElementById('desplegable-usuario');

  if (boton && desplegable) {
    boton.addEventListener('click', (e) => {
      e.stopPropagation();
      const estaAbierto = desplegable.classList.toggle('activo');
      boton.setAttribute('aria-expanded', String(estaAbierto));
    });

    document.addEventListener('click', (e) => {
      if (!desplegable.contains(e.target) && !boton.contains(e.target)) {
        desplegable.classList.remove('activo');
        boton.setAttribute('aria-expanded', 'false');
      }
    });
  }
}

function obtenerRutaBase() {
  const profundidad = window.location.pathname.split('/paginas/').length - 1;
  if (profundidad > 0) {
    return '../'.repeat(profundidad + 1);
  }
  return '';
}

function formatearMoneda(cantidad) {
  return new Intl.NumberFormat('es-MX', {
    style: 'currency',
    currency: 'MXN'
  }).format(Number(cantidad || 0));
}

function calcularIVA(subtotal, tasa = 16) {
  const iva = Number(subtotal || 0) * (tasa / 100);
  return {
    iva: Math.round(iva * 100) / 100,
    total: Math.round((Number(subtotal || 0) + iva) * 100) / 100
  };
}

const TrimexiUtils = {
  obtenerRutaBase,
  formatearMoneda,
  calcularIVA,
  obtenerTemaGuardado,
  aplicarTema,
  alternarTema,
  inicializarLogosMarca,
  ROLES
};

window.Trimexi = TrimexiUtils;
window.MayoreoMX = TrimexiUtils;
