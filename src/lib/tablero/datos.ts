import "server-only";

import type { ComercialClient } from "@/lib/quotes/pdf";
import { hoyBogota } from "@/lib/fechas";
import { centimos } from "@/lib/numeros";
import { eurosDeCobro } from "@/lib/quotes/estadoCobro";
import type { Movimiento, Venta } from "./cifras";

const PAGINA = 1000;

/**
 * Supabase corta en 1000 filas y no avisa: una suma sobre una consulta sin paginar empieza a
 * quedarse corta en silencio el día que se pasa. Esto trae todas, o falla.
 */
export async function todas<T>(
  pagina: (desde: number, hasta: number) => PromiseLike<{ data: unknown[] | null; error: { message: string } | null }>,
): Promise<T[]> {
  const filas: T[] = [];
  for (let desde = 0; ; desde += PAGINA) {
    const { data, error } = await pagina(desde, desde + PAGINA - 1);
    if (error) throw new Error(error.message);
    filas.push(...((data ?? []) as T[]));
    if ((data?.length ?? 0) < PAGINA) return filas;
  }
}

export type CobroFila = { quote_id: string; amount: number; currency: string | null; amount_eur: number | null; account: string | null; paid_at: string | null };
export type PagoPilgrimFila = { quote_id: string; amount_eur: number; account: string | null; paid_at: string | null };

export type DatosTablero = { ventas: Venta[]; cobros: CobroFila[]; pagosPilgrim: PagoPilgrimFila[] };

type Cotizacion = {
  id: string; code: string; client_name: string | null; client_phone: string | null; client_email: string | null;
  route_name: string | null; start_date: string | null; end_date: string | null; people: number | null;
  status: string | null; source: string | null; valid_until: string | null; created_at: string;
  total_eur: number | null; cost_eur: number | null;
};

/** Cotizaciones con su dinero y sus firmas. Si CUALQUIER consulta falla, lanza: medio tablero mentiría. */
export async function cargarTablero(supabase: ComercialClient): Promise<DatosTablero> {
  const [quotes, cobros, pagosPilgrim, contratos] = await Promise.all([
    todas<Cotizacion>((a, b) =>
      supabase
        .from("quotes")
        .select("id,code,client_name,client_phone,client_email,route_name,start_date,end_date,people,status,source,valid_until,created_at,total_eur,cost_eur")
        .order("code", { ascending: false })
        .range(a, b),
    ),
    todas<CobroFila>((a, b) => supabase.from("client_payments").select("quote_id,amount,currency,amount_eur,account,paid_at").order("id").range(a, b)),
    todas<PagoPilgrimFila>((a, b) => supabase.from("provider_payments").select("quote_id,amount_eur,account,paid_at").order("id").range(a, b)),
    todas<{ quote_id: string; signed_at: string | null; kind: string | null }>((a, b) =>
      supabase.from("contracts").select("quote_id,signed_at,kind").order("id").range(a, b),
    ),
  ]);

  const acumula = <T extends { quote_id: string }>(filas: T[], valor: (f: T) => number) => {
    const m = new Map<string, number>();
    for (const f of filas) m.set(f.quote_id, centimos((m.get(f.quote_id) ?? 0) + valor(f)));
    return m;
  };
  const cobrado = acumula(cobros, eurosDeCobro);
  const pagado = acumula(pagosPilgrim, (p) => Number(p.amount_eur) || 0);

  const firmas = new Map<string, { total: number; sinFirmar: number; empresa: boolean; conjunto: boolean }>();
  for (const c of contratos) {
    const f = firmas.get(c.quote_id) ?? { total: 0, sinFirmar: 0, empresa: false, conjunto: false };
    f.total++;
    if (!c.signed_at) f.sinFirmar++;
    // Uno de empresa o conjunto cubre a todo el grupo: no se cuenta "1 de 1" por persona.
    if (c.kind === "empresa") f.empresa = true;
    if (c.kind === "conjunto") f.conjunto = true;
    firmas.set(c.quote_id, f);
  }

  const ventas = quotes.map(({ created_at, total_eur, cost_eur, ...q }): Venta => {
    const f = firmas.get(q.id);
    return {
      ...q,
      creada: hoyBogota(new Date(created_at)),
      total: Number(total_eur) || 0,
      costo: Number(cost_eur) || 0,
      cobrado: cobrado.get(q.id) ?? 0,
      pagadoPilgrim: pagado.get(q.id) ?? 0,
      contratos: f?.total ?? 0,
      sinFirmar: f?.sinFirmar ?? 0,
      contratoEmpresa: f?.empresa ?? false,
      contratoConjunto: f?.conjunto ?? false,
    };
  });
  return { ventas, cobros, pagosPilgrim };
}

export const movimientosDe = (d: DatosTablero): { entradas: Movimiento[]; salidas: Movimiento[] } => ({
  entradas: d.cobros.map((c) => ({ fecha: c.paid_at, eur: eurosDeCobro(c) })),
  salidas: d.pagosPilgrim.map((p) => ({ fecha: p.paid_at, eur: Number(p.amount_eur) || 0 })),
});
