import "server-only";
import { createCommercialClient } from "@/lib/supabase/server";
import type { createAdminClient } from "@/lib/supabase/admin";
import { diasEntre, hoyBogota } from "@/lib/fechas";
import { PROVEEDORES_TRM, tasaPlausible } from "@/lib/trmProveedores";

export type TRMRow = { date: string; eur_cop: number; source: string; fetched_at: string };

/** El dashboard pasa su cliente de sesión; el cotizador público pasa el admin (no hay usuario). */
type TRMClient =
  | Awaited<ReturnType<typeof createCommercialClient>>
  | ReturnType<typeof createAdminClient>;

const HORA = 60 * 60 * 1000;
/** Una tasa guardada de hace más de esto ya no sirve ni de referencia. */
const DIAS_VIGENTE = 7;
let cache: { valor: TRMRow | null; dia: string; hasta: number } | null = null;
let enCurso: Promise<TRMRow | null> | null = null;

async function pedirTasa(): Promise<{ rate: number; source: string } | null> {
  for (const p of PROVEEDORES_TRM) {
    try {
      const r = await fetch(p.url, { cache: "no-store", signal: AbortSignal.timeout(4000) });
      if (!r.ok) continue;
      const rate = p.leer(await r.json());
      if (tasaPlausible(rate)) return { rate, source: p.nombre };
      console.warn(`[trm] ${p.nombre} devolvió algo que no es una tasa`);
    } catch (e) {
      console.warn(`[trm] ${p.nombre} no respondió: ${e instanceof Error ? e.message : e}`);
    }
  }
  return null;
}

/**
 * Tasa EUR→COP del día (referencial). Una hora en memoria y una fila por día en
 * `comercial.trm_history`.
 *
 * Estuvo muerta desde el principio: los dos proveedores cerraron o cambiaron de dirección y,
 * como el fallo era silencioso, la tabla nunca tuvo ni una fila y todo decía «—».
 */
export async function getTRMHoy(client?: TRMClient): Promise<TRMRow | null> {
  const dia = hoyBogota();
  if (cache && cache.dia === dia && cache.hasta > Date.now()) return cache.valor;
  // Varias tarjetas la piden a la vez: que salga una sola petición.
  enCurso ??= resolver(dia, client).finally(() => { enCurso = null; });
  return enCurso;
}

async function resolver(dia: string, client?: TRMClient): Promise<TRMRow | null> {
  const recordar = (valor: TRMRow | null, ms: number) => {
    cache = { valor, dia, hasta: Date.now() + ms };
    return valor;
  };
  const supabase = client ?? (await createCommercialClient());
  const { data } = await supabase
    .from("trm_history")
    .select("date,eur_cop,source,fetched_at")
    .order("date", { ascending: false })
    .limit(1)
    .maybeSingle();
  const guardada = data ? ({ ...data, eur_cop: Number(data.eur_cop) } as TRMRow) : null;
  if (guardada?.date === dia) return recordar(guardada, HORA);

  const nueva = await pedirTasa();
  if (nueva) {
    const fila: TRMRow = { date: dia, eur_cop: nueva.rate, source: nueva.source, fetched_at: new Date().toISOString() };
    // Si no se puede guardar, la tasa sigue siendo buena: se usa igual.
    const { error } = await supabase.from("trm_history").upsert(fila);
    if (error) console.warn(`[trm] no se pudo guardar: ${error.message}`);
    return recordar(fila, HORA);
  }
  const sirve = guardada && diasEntre(guardada.date, dia) <= DIAS_VIGENTE ? guardada : null;
  return recordar(sirve, 5 * 60 * 1000);
}
