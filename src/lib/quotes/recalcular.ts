import "server-only";

import type { ComercialClient } from "@/lib/quotes/pdf";
import { cobradoEur, estadoPorCobro } from "@/lib/quotes/estadoCobro";
import { esEstadoVenta, registrarVentaMeta } from "@/lib/marketing/ventaMeta";

const FALLO_TOTAL =
  "El cambio se guardó, pero no se pudo recalcular el total de la cotización. Recarga y vuelve a guardar antes de enviarla.";

/**
 * Recalcula `total_eur` y `cost_eur` en la base y ajusta el estado a lo cobrado.
 *
 * Antes cada sitio llamaba a la función de la base sin mirar si fallaba: el total viejo se
 * quedaba puesto y nadie se enteraba. Y al cambiar el total nadie volvía a comparar con lo
 * cobrado, así que un viaje con un servicio de más seguía diciendo «pago completo».
 */
export async function recalcularCotizacion(supabase: ComercialClient, quoteId: string): Promise<{ error?: string }> {
  const { error } = await supabase.rpc("recompute_quote_total", { p_quote_id: quoteId });
  if (error) {
    console.error(`[recalcular] ${quoteId}: ${error.message}`);
    return { error: FALLO_TOTAL };
  }
  return sincronizarEstadoPorCobro(supabase, quoteId, { soloConCobros: true });
}

/**
 * Mueve el estado de la venta según lo cobrado. Se llama tras cada alta, edición o borrado de
 * un pago y cada vez que cambia el total.
 *
 * Si no se puede leer el dinero NO se toca el estado: con una consulta caída, «no hay pagos»
 * y «no pude leerlos» se ven igual, y la segunda no puede quitarle el pagado a nadie.
 *
 * `soloConCobros`: al cambiar el total de una venta sin pagos registrados no se retrocede un
 * estado que alguien puso a mano. Solo borrar un pago puede hacerlo.
 */
export async function sincronizarEstadoPorCobro(
  supabase: ComercialClient,
  quoteId: string,
  { soloConCobros = false }: { soloConCobros?: boolean } = {},
): Promise<{ error?: string }> {
  const [q, pagos, firmas] = await Promise.all([
    supabase.from("quotes").select("status,total_eur").eq("id", quoteId).maybeSingle(),
    supabase.from("client_payments").select("amount_eur,amount,currency").eq("quote_id", quoteId),
    supabase.from("contracts").select("id", { count: "exact", head: true }).eq("quote_id", quoteId).not("signed_at", "is", null),
  ]);
  const fallo = q.error ?? pagos.error ?? firmas.error;
  if (fallo) {
    console.error(`[estado] ${quoteId}: ${fallo.message}`);
    return { error: "Se guardó, pero no se pudo revisar el estado de la venta. Recarga y compruébalo." };
  }
  if (!q.data) return {};

  const cobrado = cobradoEur(pagos.data ?? []);
  if (soloConCobros && cobrado <= 0) return {};
  const anterior = q.data.status as string | null;
  const nuevo = estadoPorCobro({ status: anterior, total: Number(q.data.total_eur) || 0, cobrado, firmado: (firmas.count ?? 0) > 0 });
  if (!nuevo) return {};

  const { error } = await supabase.from("quotes").update({ status: nuevo }).eq("id", quoteId);
  if (error) {
    console.error(`[estado] ${quoteId}: ${error.message}`);
    return { error: "Se guardó, pero no se pudo actualizar el estado de la venta. Cámbialo a mano." };
  }
  // Un pago es una venta aunque nadie haya marcado "aceptada" antes.
  if (esEstadoVenta(nuevo) && cobrado > 0) await registrarVentaMeta(supabase, quoteId);
  return {};
}
