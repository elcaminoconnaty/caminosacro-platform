import { centimos } from "@/lib/numeros";
import type { FilaClasificable } from "@/lib/quotes/franjaHoy";
import type { Venta } from "./cifras";

/** Una venta del tablero, como la espera la franja «Hoy» del seguimiento. */
export const filaClasificable = (v: Venta): FilaClasificable => ({
  status: v.status,
  valid_until: v.valid_until,
  start_date: v.start_date,
  end_date: v.end_date,
  saldo: centimos(v.total - v.cobrado),
  cobrado: v.cobrado,
  sin_firmar: v.sinFirmar,
});
