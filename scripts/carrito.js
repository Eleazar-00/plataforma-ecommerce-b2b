/* ============================================================================
   CARRITO.JS — Enlace de la vista de carrito mayorista (M5)
   La persistencia real en Supabase (`carrito`, `carrito_item` y RPC
   `fn_confirmar_carrito_directo`) reside en `src/services/carritoService.js`.
   ============================================================================ */

'use strict';

document.addEventListener('DOMContentLoaded', () => {
  document.querySelectorAll('.carrito-item__cantidad').forEach((input) => {
    input.addEventListener('change', () => {
      const min = Number(input.getAttribute('min') || 1);
      if (Number(input.value) < min) {
        input.value = String(min);
      }
    });
  });
});
