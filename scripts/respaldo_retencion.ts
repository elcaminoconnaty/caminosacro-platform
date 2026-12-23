/** Las copias de la base se llaman "2026-12-23_0631.json.gz" (hora de Bogotá). */
const NOMBRE = /^(\d{4}-\d{2}-\d{2})_\d{4}\.json\.gz$/;

export function nombreDeCopia(ahora: Date): string {
  const p = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Bogota", dateStyle: "short", timeStyle: "short" }).format(ahora);
  return `${p.replace(" ", "_").replace(":", "")}.json.gz`;
}

/**
 * Cuáles se pueden borrar: se conservan todas las de los últimos 7 días con copia y, de ahí
 * hacia atrás, la última de cada día hasta 60 días con copia. Lo que no reconoce no lo toca.
 */
export function copiasQueSobran(nombres: string[]): string[] {
  const porDia = new Map<string, string[]>();
  for (const n of nombres.filter((x) => NOMBRE.test(x)).sort()) {
    const dia = n.match(NOMBRE)![1];
    porDia.set(dia, [...(porDia.get(dia) ?? []), n]);
  }
  return [...porDia.keys()].sort().reverse().flatMap((dia, i) => {
    const delDia = porDia.get(dia)!;
    return i < 7 ? [] : i < 60 ? delDia.slice(0, -1) : delDia;
  });
}
