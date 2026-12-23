import { hoyBogota } from "@/lib/fechas";

export function dayKey(d: Date | string): string {
  // El día en Bogotá: en Railway (UTC) un mensaje de las 8 de la noche caía en «mañana».
  return hoyBogota(typeof d === "string" ? new Date(d) : d);
}

export function dayLabel(key: string): string {
  const today = dayKey(new Date());
  const yesterday = dayKey(new Date(Date.now() - 24 * 60 * 60 * 1000));
  if (key === today) return "Hoy";
  if (key === yesterday) return "Ayer";
  const [y, m, d] = key.split("-").map(Number);
  const date = new Date(y, m - 1, d);
  return new Intl.DateTimeFormat("es-CO", { weekday: "long", day: "numeric", month: "long", year: "numeric" }).format(date);
}

export function groupByDay<T>(items: T[], dateOf: (t: T) => string | Date | null | undefined): { key: string; label: string; items: T[] }[] {
  const map = new Map<string, T[]>();
  for (const it of items) {
    const d = dateOf(it);
    if (!d) continue;
    const k = dayKey(d);
    if (!map.has(k)) map.set(k, []);
    map.get(k)!.push(it);
  }
  return [...map.entries()]
    .sort((a, b) => b[0].localeCompare(a[0])) // newest day first
    .map(([key, items]) => ({ key, label: dayLabel(key), items }));
}
