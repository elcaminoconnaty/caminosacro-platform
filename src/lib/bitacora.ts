import { eur, fechaCorta } from "@/lib/format";
import { statusLabel } from "@/lib/quoteStatus";

/** Una fila de `comercial.bitacora` (0062): la escribe la base, no la aplicación. */
export type Cambio = {
  id: number;
  cuando: string;
  user_id: string | null;
  tabla: string;
  accion: "insert" | "update" | "delete";
  antes: Record<string, unknown> | null;
  despues: Record<string, unknown> | null;
};

const COSA: Record<string, string> = {
  quotes: "la cotización",
  quote_lines: "un servicio",
  client_payments: "un pago del cliente",
  provider_payments: "un pago a Pilgrim",
  contracts: "un contrato",
  contract_signers: "una firma",
  quote_travelers: "un viajero",
};

/** Solo lo que a una persona le dice algo. Lo demás se cuenta como «otros datos». */
const CAMPO: Record<string, string> = {
  total_eur: "total", cost_eur: "costo", status: "estado", start_date: "salida", end_date: "regreso",
  people: "personas", route_name: "ruta", modality: "alojamiento", client_name: "cliente", client_email: "correo",
  client_phone: "teléfono", amount: "monto", amount_eur: "monto en euros", paid_at: "fecha de pago", account: "cuenta",
  description: "servicio", quantity: "cantidad", unit_price: "precio unitario", full_name: "nombre",
  document_number: "documento", signed_at: "firma", pilgrim_ref: "referencia Pilgrim", valid_until: "validez",
};
const EUROS = new Set(["total_eur", "cost_eur", "amount_eur", "unit_price"]);
const FECHAS = new Set(["start_date", "end_date", "paid_at", "valid_until", "signed_at"]);

function valor(campo: string, v: unknown): string {
  if (v === null || v === undefined || v === "") return "vacío";
  if (EUROS.has(campo)) return eur(Number(v));
  if (FECHAS.has(campo)) return fechaCorta(String(v));
  if (campo === "status") return statusLabel(String(v));
  return String(v);
}

/** El renglón que se lee: qué pasó y los valores de antes y después. */
export function describirCambio(c: Cambio): { titulo: string; detalles: string[] } {
  const cosa = COSA[c.tabla] ?? c.tabla;
  const verbo = c.accion === "insert" ? "Se agregó" : c.accion === "delete" ? "Se borró" : "Cambió";
  const fila = (c.accion === "delete" ? c.antes : c.despues) ?? {};
  const detalles: string[] = [];
  let otros = 0;
  for (const campo of Object.keys(fila)) {
    if (!CAMPO[campo]) {
      otros++;
      continue;
    }
    if (c.accion === "update") detalles.push(`${CAMPO[campo]}: ${valor(campo, c.antes?.[campo])} → ${valor(campo, c.despues?.[campo])}`);
    else if (fila[campo] !== null && fila[campo] !== "") detalles.push(`${CAMPO[campo]}: ${valor(campo, fila[campo])}`);
  }
  if (c.accion === "update" && detalles.length === 0 && otros > 0) detalles.push(otros === 1 ? "un dato interno" : `${otros} datos internos`);
  return { titulo: `${verbo} ${cosa}`, detalles };
}
