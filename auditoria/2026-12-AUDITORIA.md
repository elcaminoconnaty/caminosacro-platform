# Auditoría integral — diciembre 2026

Rama `mejora-integral-2026-12`. Una etapa = un commit, siempre con tipos, lint, pruebas y build en verde.
**Todas las etapas pesan igual: no se entrega hasta tenerlas todas.** Este archivo manda sobre el estado real.

| # | Etapa | Estado |
|---|---|---|
| 1 | Dependencias vulnerables (19, 3 críticas → solo `xlsx`, de scripts) | hecho |
| 2 | Pruebas automáticas del dinero y las fechas | pendiente |
| 3 | Dinero y confiabilidad (H11–H23) | pendiente |
| 4 | TRM (los dos proveedores estaban muertos) | pendiente |
| 5 | Pantallas: inicio, finanzas con gráficos, seguimiento, errores, móvil | pendiente |
| 6 | Lint en cero errores | pendiente |
| 7 | Seguridad: sesión, cabeceras, límites, archivos, IP | pendiente |
| 8 | Seguridad en la base: migración 0062 (equipo, RLS, permisos, bitácora) | pendiente |
| 9 | Revisión final, guía y memoria | pendiente |

## Hallazgos

**Seguridad.** S1 registro abierto en Supabase + políticas `USING (true)` para cualquier sesión. S2 `public.conversations`/`messages`
abiertas a `anon`. S3 funciones `SECURITY DEFINER` ejecutables por `anon`. S4 permisos DML de `anon` en `comercial`. S5 Next vulnerable.
S6 acciones con `service_role` sin comprobar sesión. S7 redirección abierta en `/auth/callback`. S8 faltan HSTS, CSP, anti-iframe, nosniff.
S9 IP falsificable en la evidencia de firma. S10 límites de peticiones que un atacante podía reiniciar. S11 firma de cualquier ruta de
Storage. S12 archivos aceptados por su tipo declarado.

**Dinero.** H11 borrar el único pago no devuelve el estado. H12 borrar cotización falla abierto. H13 errores de `recompute_quote_total`
ignorados. H14 «1.250,00» se leía como 0. H15 el editor pisa estados. H16 borrados de pago sin acotar ni bitácora. H17 TRM muerta.
H18 el contrato olvida la cama extra. H19 recordatorios a viajes cancelados. H20 el cotizador público sobrescribe clientes.
H21 duplicar pierde las condiciones pactadas. H22 reagendar pierde noches extra. H23 clientes por teléfono exacto.
Fechas por defecto en UTC (tras las 7 p. m. en Bogotá salía mañana).

## Lo que solo puede hacer Nico
Ver el final de este archivo cuando la etapa 9 esté hecha.
