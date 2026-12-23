# Auditoría integral — diciembre 2026

Rama `mejora-integral-2026-12`. Una etapa = un commit, siempre con tipos, lint, pruebas y build en verde.
**Todas las etapas pesan igual: no se entrega hasta tenerlas todas.** Este archivo manda sobre el estado real.

| # | Etapa | Estado |
|---|---|---|
| 1 | Dependencias vulnerables (19, 3 críticas → solo `xlsx`, de scripts) | hecho |
| 2 | Pruebas automáticas del dinero y las fechas | hecho |
| 3 | Dinero y confiabilidad (H11–H23) | hecho |
| 4 | TRM (los dos proveedores estaban muertos) | hecho |
| 5 | Pantallas: inicio, finanzas con gráficos, seguimiento, errores, móvil | hecho |
| 6 | Lint en cero errores | hecho |
| 7 | Seguridad: sesión, cabeceras, límites, archivos, IP | hecho |
| 8 | Seguridad en la base: migración 0062 (equipo, RLS, permisos, bitácora) | hecho |
| 9 | Revisión final, guía y memoria | hecho |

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

**Encontrado al cerrar.** S13 `asistente_consulta` dejaba escalar a `service_role` (`set_config` + `query_to_xml`), inducible desde un
correo que leyera el asistente. S14 los intentos del código de firma se contaban después de comparar. S15 `saveTravelers` podía borrar
un contrato firmado si fallaba una lectura. S16 el worker hacía 53.000 llamadas diarias en vacío. H24 fechas de fin corridas un día al
cotizar desde España. H25 borrar una ruta con cotizaciones se llevaba sus etapas. H26 guardar itinerario o noches podía dejarlos vacíos.

La 0062 se probó en un Postgres local (dos pasadas seguidas y ataques como anónimo, intruso con sesión, equipo y servidor).

## Lo que solo puede hacer Nico
1. Correr la 0062 (incluye 0056 y 0057): `./scripts/migrar.sh 0062_seguridad.sql`.
2. Supabase → Authentication → Sign In / Providers: apagar «Allow new users to sign up» y activar MFA.
3. Rotar el secreto del webhook de n8n.
4. Encender FileVault: el respaldo corre solo desde el 23-dic (cada vez que alguien del equipo entra) y copia pasaportes.
5. Decidir si vuelven tres correos automáticos: aviso de saldo, seguimiento sin respuesta y confirmación de pago.
