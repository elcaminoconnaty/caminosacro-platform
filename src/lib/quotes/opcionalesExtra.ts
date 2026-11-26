/**
 * Opcionales propios de UNA cotización que se ofrecen pero NO suman al total
 * (`condiciones_json.opcionales_extra`). El PDF los lista en "Servicios opcionales" bajo
 * "Servicios para este grupo". Caso típico: el vehículo de apoyo de un grupo, cuando el
 * cliente quiere ver la inversión sin él.
 *
 * Distinto de las líneas "a la medida" (`quote_lines` sin `reference_id`): esas SÍ suman.
 */
export type OpcionalExtra = {
  nombre: string;
  unidad: string;
  /** Precio de venta: el que sale en el PDF. */
  precio: number;
  /** Detalle que el PDF imprime debajo del nombre (qué incluye, cuántos días…). Opcional. */
  nota?: string;
  /** Costo Pilgrim. INTERNO: nunca se dibuja en el PDF del cliente. 0 = no consta. */
  costo_pilgrim?: number;
};

export const MAX_OPCIONALES_EXTRA = 10;

/** Lee y sanea la lista guardada en `condiciones_json`. */
export function opcionalesExtraDe(condiciones: unknown): OpcionalExtra[] {
  const lista = (condiciones as { opcionales_extra?: unknown } | null)?.opcionales_extra;
  if (!Array.isArray(lista)) return [];
  return lista
    .map((x) => {
      const o = (x ?? {}) as Record<string, unknown>;
      const nota = String(o.nota ?? "").trim();
      const costo = Number(o.costo_pilgrim) || 0;
      // Las claves opcionales solo se escriben si traen algo, para que una lista vieja
      // guardada y releída siga comparando igual en el editor.
      return {
        nombre: String(o.nombre ?? "").trim(),
        unidad: String(o.unidad ?? "").trim(),
        precio: Number(o.precio) || 0,
        ...(nota ? { nota } : {}),
        ...(costo > 0 ? { costo_pilgrim: costo } : {}),
      };
    })
    .filter((o) => o.nombre);
}
