/**
 * Huella de los datos que edita «Datos de la cotización».
 *
 * El editor guarda TODOS los campos a la vez. Si mientras alguien lo tiene abierto otra
 * persona —u otra tarjeta de la misma página— cambia una fecha o un precio, guardar pisaba ese
 * cambio en silencio. El formulario manda la huella con la que se abrió; si ya no coincide con
 * la de la base, no se guarda y se avisa.
 */
export const COLUMNAS_EDITOR = [
  "client_name", "client_phone", "client_email", "route_id", "route_name", "start_date", "end_date",
  "people", "modality", "base_eur", "season_supplement_eur", "season_kind", "season_supplement_included",
  "cost_base_eur", "season_supplement_cost_eur", "valid_until", "notes", "price_blocks", "rooms_json", "manual_price_note",
] as const;

function normal(v: unknown): unknown {
  if (v === undefined || v === null || v === "") return null;
  if (Array.isArray(v)) return v.map(normal);
  if (typeof v === "object") {
    return Object.entries(v as Record<string, unknown>)
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([k, x]) => [k, normal(x)]);
  }
  if (typeof v === "string" && /^-?\d+(\.\d+)?$/.test(v)) return Number(v);
  return v;
}

export function huellaCotizacion(q: Record<string, unknown>): string {
  const texto = JSON.stringify(COLUMNAS_EDITOR.map((c) => normal(q[c])));
  // FNV-1a de 53 bits: no es un secreto, solo detecta que algo cambió.
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < texto.length; i++) {
    const c = texto.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}
