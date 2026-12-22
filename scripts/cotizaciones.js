/* ============================================================================
   COTIZACIONES.JS — Enlace de vistas de cotizaciones y pedidos (M6)
   Las operaciones reales en Supabase (`solicitud_cotizacion`, `cotizacion`,
   RPC `fn_aceptar_cotizacion`, `fn_cancelar_pedido` y firma ECDSA) residen en
   `src/services/cotizacionesPedidosService.js`.
   ============================================================================ */

'use strict';

document.addEventListener('DOMContentLoaded', () => {
  const fechaInput = document.getElementById('rfq-fecha');
  if (fechaInput && !fechaInput.min) {
    fechaInput.min = new Date().toISOString().split('T')[0];
  }
});
