import "server-only";

import { detectSeason, DEFAULT_SEASON_SUPPLEMENTS, type SeasonResult, type SeasonSupplements } from "@/lib/seasons";
import { quoteYear, ratesForYear } from "@/lib/pricing/year";
import type { ComercialClient } from "@/lib/quotes/pdf";
import { etiquetaReparto, precioCamaExtra, repartoAutomatico } from "@/lib/quotes/precioPorPersona";

/**
 * El cálculo de una cotización de ruta, en un solo lugar.
 *
 * Antes vivía copiado en `agentQuote.ts` y en `webQuote.ts` con los mismos pasos y las
 * mismas reglas: leer las dos tarifas del año de SALIDA, repartir habitaciones, detectar
 * temporada y armar la etiqueta de modalidad. Dos copias del mismo dinero es exactamente
 * lo que no puede pasar: si Nico cambia una regla en la plataforma, BayMax y la web tienen
 * que quedar cambiados en el mismo movimiento.
 *
 * Lo que NO entra acá a propósito: qué ruta se busca (la web solo cotiza las publicadas,
 * el CRM todas), qué se inserta en `quotes`, el PDF y los correos. Eso es de cada flujo.
 *
 * `cotizar/actions.ts` (el cotizador público interno) sigue aparte: usa el fallback al año
 * anterior con aviso en pantalla, que es una decisión distinta de negocio. Y el Wizard es
 * cliente: ahí Nico teclea precios cuando el año no tiene tarifa.
 */

export type TipoAlojamiento = "pension" | "hotel";

/** Lo mínimo de `comercial.routes` que hace falta para tarifar. */
export type RutaTarifable = { id: string; name: string; days: number | null };

export type Peticion = {
  route: RutaTarifable;
  tipo: TipoAlojamiento;
  /** true = todo el grupo en individual; false = pares en doble y el impar en individual. */
  todosIndividuales: boolean;
  /**
   * true = en un grupo impar (3, 5…), la persona que sobra duerme en cama extra dentro de
   * una doble (−10 % sobre el precio por persona en doble) en vez de ir en individual.
   * Opcional: por defecto el impar va en individual.
   */
  camaExtra?: boolean;
  personas: number;
  /** Fecha de salida YYYY-MM-DD. Manda el año de la tarifa. */
  startDate: string;
};

export type Tarifacion = {
  year: number;
  tipo: TipoAlojamiento;
  todosIndividuales: boolean;
  personas: number;
  /** Reparto real de habitaciones. */
  dobles: number;
  enDoble: number;
  individuales: number;
  /** Personas en cama extra (0 o 1). */
  camaExtra: number;
  tarifaDoble: number;
  tarifaSingle: number;
  pilgrimDoble: number;
  pilgrimSingle: number;
  /** Precio por persona de la cama extra (doble −10 %). 0 si no hay cama extra. */
  tarifaCamaExtra: number;
  pilgrimCamaExtra: number;
  /** Ruta + alojamiento, sin suplemento ni opcionales. */
  baseEur: number;
  costBaseEur: number;
  season: SeasonResult;
  suplementoEur: number;
  suplementoCostEur: number;
  /** base + suplemento. Los opcionales los suma después `recompute_quote_money()`. */
  totalEur: number;
  costEur: number;
  endDate: string;
  modalityLabel: string;
  roomsJson: {
    tipo: TipoAlojamiento;
    dobles: number;
    individuales: number;
    tarifa_doble: number;
    tarifa_single: number;
    pilgrim_doble: number;
    pilgrim_single: number;
    /** Solo si hay cama extra: personas en cama extra y su precio por persona (venta y Pilgrim). */
    cama_extra?: number;
    tarifa_cama_extra?: number;
    pilgrim_cama_extra?: number;
  };
};

export type ErrorTarifa = {
  status: number;
  error: "ruta_sin_precio" | "sin_tarifas_ano";
  detalle: string;
};

export type ResultadoTarifa = { ok: true; tarifa: Tarifacion } | { ok: false } & ErrorTarifa;

export function sumarDias(iso: string, dias: number): string {
  const d = new Date(iso + "T00:00:00");
  d.setDate(d.getDate() + dias);
  return d.toISOString().slice(0, 10);
}

/** Etiqueta que refleja el reparto REAL de habitaciones, no la modalidad pedida. */
export function etiquetaModalidad(tipo: TipoAlojamiento, dobles: number, individuales: number, camaExtra = 0): string {
  return etiquetaReparto(tipo, dobles, individuales, camaExtra);
}

export async function tarifarRuta(supabase: ComercialClient, p: Peticion): Promise<ResultadoTarifa> {
  const modDoble = `${p.tipo}_doble`;
  const modSingle = `${p.tipo}_single`;

  const [{ data: precios }, { data: seasonSetting }] = await Promise.all([
    // Todos los años: abajo se exige el del viaje, sin caer al anterior.
    supabase
      .from("pricing")
      .select("modality,year,price_cs,price_pilgrim")
      .eq("route_id", p.route.id)
      .eq("season", "regular")
      .in("modality", [modDoble, modSingle]),
    supabase.from("settings").select("value").eq("key", "season_supplements").maybeSingle(),
  ]);

  // La tarifa es la del año de SALIDA, con coincidencia exacta y sin caer al año anterior:
  // cotizar 2027 con la tarifa de 2026 es cobrar de menos en silencio.
  const year = quoteYear(p.startDate);
  const todas = (precios || []) as Array<{ modality: string; year: number | null; price_cs: number | string | null; price_pilgrim: number | string | null }>;
  const rows = ratesForYear(todas, year);
  const fila = (m: string) => rows.find((r) => r.modality === m);

  const tarifaDoble = Number(fila(modDoble)?.price_cs) || 0;
  const tarifaSingle = Number(fila(modSingle)?.price_cs) || 0;
  // Reparto: pares en doble y el impar en individual (o en cama extra si se pidió), salvo
  // que se pida todo individual.
  const reparto = repartoAutomatico(p.personas, p.todosIndividuales, p.camaExtra === true);
  const { dobles, individuales, camaExtra } = reparto;
  const enDoble = dobles * 2;

  // Con todos en individual basta la tarifa single; con reparto automático hacen falta las
  // dos (un grupo impar deja a alguien en individual). Con cama extra basta la doble, pero
  // se sigue exigiendo la single para que la web pueda ofrecer las dos opciones.
  const falta = p.todosIndividuales ? tarifaSingle <= 0 : tarifaDoble <= 0 || tarifaSingle <= 0;
  if (falta) {
    const enOtroAno = todas.some((r) => (Number(r.price_cs) || 0) > 0);
    return enOtroAno
      ? { ok: false, status: 409, error: "sin_tarifas_ano", detalle: `La ruta no tiene tarifa ${p.tipo} cargada para ${year}.` }
      : { ok: false, status: 404, error: "ruta_sin_precio", detalle: `La ruta no tiene tarifa ${p.tipo} en ningún año.` };
  }

  // Temporada sobre el viaje completo (salida → último día).
  const seasonConfig = (seasonSetting?.value as SeasonSupplements | null) ?? DEFAULT_SEASON_SUPPLEMENTS;
  const endDate = p.route.days ? sumarDias(p.startDate, p.route.days - 1) : p.startDate;
  const season = detectSeason(p.startDate, endDate, seasonConfig);

  const tarifaCamaExtra = camaExtra > 0 ? precioCamaExtra(tarifaDoble) : 0;
  const baseEur = redondear(enDoble * tarifaDoble + individuales * tarifaSingle + camaExtra * tarifaCamaExtra);
  const suplementoEur = season.surcharge_per_person_cs * p.personas;

  const pilgrimDoble = Number(fila(modDoble)?.price_pilgrim) || 0;
  const pilgrimSingle = Number(fila(modSingle)?.price_pilgrim) || 0;
  const pilgrimCamaExtra = camaExtra > 0 ? precioCamaExtra(pilgrimDoble) : 0;
  const costBaseEur = redondear(enDoble * pilgrimDoble + individuales * pilgrimSingle + camaExtra * pilgrimCamaExtra);
  const suplementoCostEur = season.surcharge_per_person_pilgrim * p.personas;

  return {
    ok: true,
    tarifa: {
      year,
      tipo: p.tipo,
      todosIndividuales: p.todosIndividuales,
      personas: p.personas,
      dobles,
      enDoble,
      individuales,
      camaExtra,
      tarifaDoble,
      tarifaSingle,
      pilgrimDoble,
      pilgrimSingle,
      tarifaCamaExtra,
      pilgrimCamaExtra,
      baseEur,
      costBaseEur,
      season,
      suplementoEur,
      suplementoCostEur,
      totalEur: baseEur + suplementoEur,
      costEur: costBaseEur + suplementoCostEur,
      endDate,
      modalityLabel: etiquetaModalidad(p.tipo, dobles, individuales, camaExtra),
      roomsJson: {
        tipo: p.tipo,
        dobles,
        individuales,
        tarifa_doble: tarifaDoble,
        tarifa_single: tarifaSingle,
        // Costo Pilgrim por persona de cada habitación: el editor del expediente lo lee para
        // reabrir la cotización con su costo real (sin esto lo reparte a partes iguales).
        pilgrim_doble: pilgrimDoble,
        pilgrim_single: pilgrimSingle,
        ...(camaExtra > 0
          ? { cama_extra: camaExtra, tarifa_cama_extra: tarifaCamaExtra, pilgrim_cama_extra: pilgrimCamaExtra }
          : {}),
      },
    },
  };
}

function redondear(n: number): number {
  return Math.round(n * 100) / 100;
}
