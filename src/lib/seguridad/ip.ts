import { isIP } from "node:net";

/**
 * La IP del visitante. `x-real-ip` la escribe el borde de Railway; el primer valor de
 * `x-forwarded-for` lo puede escribir el propio visitante, así que con él se burlaba el freno
 * por IP y —peor— se podía dejar una IP inventada en la evidencia de una firma.
 */
export function ipDe(h: Headers): string | null {
  const candidatas = [h.get("x-real-ip"), (h.get("x-forwarded-for") ?? "").split(",").at(-1)];
  for (const c of candidatas) {
    const ip = c?.trim();
    if (ip && isIP(ip)) return ip;
  }
  return null;
}
