/**
 * Freno de abuso en memoria del proceso (la plataforma corre en uno solo). Lo compartían, copiado,
 * cinco archivos, y los cinco hacían `hits.clear()` al llegar a 5000 claves: bastaba mandar 5000
 * peticiones con IP inventada para poner en cero el contador de todo el mundo. Aquí, al
 * llegar al techo, sale solo la clave más vieja.
 */
export type Regla = { max: number; windowMs: number };

export function crearLimite(techo = 5000) {
  const visitas = new Map<string, number[]>();
  return function superaLimite(clave: string, regla: Regla, ahora = Date.now()): boolean {
    const previas = (visitas.get(clave) ?? []).filter((t) => ahora - t < regla.windowMs);
    // Pasado el tope no hace falta seguir guardando: basta con saber que ya se pasó.
    if (previas.length <= regla.max) previas.push(ahora);
    visitas.delete(clave); // al reinsertar queda como la más reciente
    visitas.set(clave, previas);
    while (visitas.size > techo) visitas.delete(visitas.keys().next().value!);
    return previas.length > regla.max;
  };
}

export const superaLimite = crearLimite();
