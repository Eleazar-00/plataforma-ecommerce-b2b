# Plantilla de Registro de Resultados de Pruebas — Trimexi.com

## Datos generales de la sesión de pruebas
- **Integrante que ejecuta las pruebas:** ____________________________
- **Fecha:** ____ / ____ / 2026
- **Modalidad utilizada:** [ ] Local (Docker + Supabase CLI)  [ ] Alojada (Docker + Supabase Cloud)
- **Navegador y resolución:** ____________________________

---

## Registro detallado de casos ejecutados

| ID | Módulo probado | Pantalla | Procedimiento ejecutado | Resultado esperado | Resultado obtenido | Evidencia (captura / log) | Error encontrado (Sí/No + severidad) | Observaciones |
|---|---|---|---|---|---|---|---|---|
| PF-01 | M1 Registro | `registro.html` | | | | | | |
| PF-02 | M1 Auth | `iniciar-sesion.html` | | | | | | |
| PF-03 | M1 / RBAC | `panel-admin.html` | | | | | | |
| PF-04 | M2 / RLS | `publicar-producto.html` | | | | | | |
| PF-05 | M2 / M10 | `publicar-producto.html` / `moderar-publicaciones.html` | | | | | | |
| PF-06 | M3 Búsqueda | `resultados-busqueda.html` | | | | | | |
| PF-07 | M4 Promociones | `carrito.html` | | | | | | |
| PF-08 | M5 Validaciones | `producto.html` | | | | | | |
| PF-09 | M5 / M6 Directa | `carrito.html` / `confirmacion-pedido.html` | | | | | | |
| PF-10 | M6 Cotizaciones | `comparar-cotizaciones.html` | | | | | | |
| PF-11 | M7 Pagos | `registrar-pago.html` / `conciliacion-pagos.html` | | | | | | |
| PF-12 | M6 / M8 Cancelación | `detalle-pedido.html` | | | | | | |
| PF-13 | M8 Entrega / Incidencias | `seguimiento-pedido.html` | | | | | | |
| PF-14 | M9 Fiscal | `perfil-fiscal.html` / `pedidos-recibidos.html` | | | | | | |
| PF-15 | Sec. 9 Firma ECDSA | `detalle-pedido.html` | | | | | | |
| PF-16 | M10 / M11 Admin | `verificar-proveedores.html` / `bitacora-auditoria.html` | | | | | | |
| PNF-01 | Usabilidad | Varias pantallas | | | | | | |
| PNF-02 | Seguridad RLS | SQL Editor (`rls_tests.sql`) | | | | | | |
| PNF-03 | Protección BD | Consola / Triggers `008` | | | | | | |
| PNF-04 | Storage privado | Buckets privados | | | | | | |

---

## Resumen de defectos reportados para Iteración 6
1. **Severidad (`Crítico` / `Alto` / `Medio` / `Bajo`):** Descripción breve, pasos para reproducir y pantalla afectada.
2. *(Agrega filas adicionales según los hallazgos encontrados.)*
