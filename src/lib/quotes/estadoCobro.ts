import { sumar } from "@/lib/numeros";

export type CobroGuardado = {
  amount_eur: number | string | null;
  amount?: number | string | null;
  currency?: string | null;
};

/** El valor en euros de un cobro. Los viejos en EUR sin `amount_eur` valen su importe. */
export function eurosDeCobro(p: CobroGuardado): number {
  if (p.amount_eur != null) return Number(p.amount_eur) || 0;
  return p.currency === "EUR" ? Number(p.amount) || 0 : 0;
}

/** Lo cobrado, sumado en céntimos. La misma cuenta para todas las pantallas. */
export function cobradoEur(pagos: CobroGuardado[]): number {
  return sumar(pagos.map(eurosDeCobro));
}

/** Un céntimo de margen: el redondeo de una tasa no puede dejar un viaje pagado en "parcial". */
export function estaPagado(total: number, cobrado: number): boolean {
  return total > 0 && cobrado >= total - 0.011;
}

/**
 * A qué estado lleva el dinero, o `null` si no hay que moverlo.
 *
 * `cancelada` y `completada` los decide una persona y nunca se tocan. Sin nada cobrado solo se
 * mueve lo que afirmaba un pago que ya no existe, y vuelve a lo que sí es cierto: aceptada si
 * hay contrato firmado, enviada si no.
 */
export function estadoPorCobro(q: { status: string | null; total: number; cobrado: number; firmado: boolean }): string | null {
  if (q.status === "cancelada" || q.status === "completada") return null;
  let nuevo: string;
  if (q.cobrado > 0) nuevo = estaPagado(q.total, q.cobrado) ? "pago_completo" : "pago_parcial";
  else if (q.status === "pago_parcial" || q.status === "pago_completo") nuevo = q.firmado ? "aceptada" : "enviada";
  else return null;
  return nuevo === q.status ? null : nuevo;
}
