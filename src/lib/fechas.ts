/**
 * Fechas de calendario ("2027-05-03") sin zonas horarias de por medio.
 *
 * `new Date().toISOString().slice(0, 10)` da la fecha en UTC: después de las 7 de la noche en
 * Bogotá ya es mañana, y así un pago registrado de noche quedaba con la fecha del día
 * siguiente. «Hoy», en esta plataforma, es siempre hoy en Bogotá.
 */
export function hoyBogota(ahora: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Bogota", year: "numeric", month: "2-digit", day: "2-digit" }).format(ahora);
}

/** ¿Es una fecha real? "2027-02-30" no lo es, aunque tenga la forma. */
export function esFechaISO(v: unknown): v is string {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

export function sumarDias(fecha: string, dias: number): string {
  const d = new Date(`${fecha}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}

/** Días de `desde` a `hasta` (negativo si `hasta` es anterior). */
export function diasEntre(desde: string, hasta: string): number {
  return Math.round((Date.parse(`${hasta}T00:00:00Z`) - Date.parse(`${desde}T00:00:00Z`)) / 86_400_000);
}

/** La validez que nace con cada cotización: 30 días desde hoy en Bogotá. */
export function validezPorDefecto(ahora?: Date): string {
  return sumarDias(hoyBogota(ahora), 30);
}

/** El instante actual, para las pantallas de servidor que comparan contra «ahora». */
export function ahoraMs(): number {
  return Date.now();
}
