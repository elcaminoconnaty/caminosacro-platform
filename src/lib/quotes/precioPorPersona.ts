/**
 * Precio POR PERSONA: la única forma de teclear plata a mano en una cotización.
 *
 * Pilgrim cotiza siempre por pasajero, y Nico pone su precio también por pasajero. Hasta
 * ahora el asistente y el editor tenían dos campos —"Base ruta + alojamiento" y "Costo
 * Pilgrim"— que eran TOTALES DEL GRUPO y se tecleaban a mano cuando el catálogo no
 * alcanzaba. Un 520 tecleado ahí para cuatro personas quedaba como 520 € por todo el
 * grupo, y nadie que abriera el expediente después podía saber si esa cifra era por
 * persona o por grupo.
 *
 * Desde acá, la regla es una sola y vale en las dos pantallas:
 *
 *   1. Lo que se teclea es POR PERSONA, siempre. La base del grupo y el costo Pilgrim se
 *      calculan solos: personas de cada habitación × precio por persona.
 *   2. Cuando el precio no salió del catálogo, la cotización guarda una NOTA interna
 *      (`quotes.manual_price_note`) que dice, en palabras, qué precio por persona se puso y
 *      cómo se llegó al total. Es la misma nota que Pilgrim pone en sus cotizaciones para
 *      que los demás comerciales lo sepan.
 *
 * Este módulo vive fuera de "server-only" a propósito: lo usan el asistente y el editor
 * (componentes de cliente) y las actions que guardan.
 */

import { leerNumeroDeCampo } from "@/lib/numeros";
import { MODALITY_LABELS, type ModalitySlug } from "@/lib/pricing/year";
import { leerFilasHabitacion, personasDeFila, roomRowLabel, type RoomRow } from "@/lib/quotes/rooms";

export type TipoAlojamiento = "pension" | "hotel";

/** Un renglón del precio por persona: qué habitación, cuánta gente y los dos precios. */
export type RenglonPersona = {
  /** "Pensión doble", "Hotel individual", "Pensión triple"… */
  etiqueta: string;
  personas: number;
  /** Mi precio por persona (el que ve el cliente). */
  cs: number;
  /** Costo Pilgrim por persona (interno). 0 = todavía sin dato. */
  pilgrim: number;
};

export type TotalesGrupo = {
  personas: number;
  /** Ruta + alojamiento, sin suplemento de temporada ni opcionales. */
  baseEur: number;
  costBaseEur: number;
};

/** La plata del grupo: personas × precio por persona, renglón por renglón. */
export function totalesDeRenglones(renglones: RenglonPersona[]): TotalesGrupo {
  let personas = 0;
  let baseEur = 0;
  let costBaseEur = 0;
  for (const r of renglones) {
    const p = Math.max(0, Math.round(r.personas) || 0);
    personas += p;
    baseEur += p * (Number(r.cs) || 0);
    costBaseEur += p * (Number(r.pilgrim) || 0);
  }
  return { personas, baseEur: redondear(baseEur), costBaseEur: redondear(costBaseEur) };
}

function redondear(n: number): number {
  return Math.round(n * 100) / 100;
}

/**
 * 3ª persona en cama extra (opcional de Pilgrim, catálogo 2027): en un grupo impar, la
 * persona que sobra puede dormir en una cama extra dentro de una habitación doble en vez de
 * pagar una individual. Pilgrim la cobra con un 10 % de descuento sobre el precio por
 * persona en doble.
 *
 * El descuento se aplica IGUAL a nuestro precio de venta y al costo Pilgrim: así el margen
 * porcentual es exactamente el mismo que el de la doble (decisión de Nico, 2026-12-03).
 *
 * Por defecto el impar sigue yendo en individual; la cama extra es una opción que el
 * viajero (o Nico) elige.
 */
export const CAMA_EXTRA_DESCUENTO = 0.1;

/** Precio por persona de la 3ª persona en cama extra: el de la doble con el 10 % de descuento. */
export function precioCamaExtra(precioDoblePorPersona: number): number {
  return redondear((Number(precioDoblePorPersona) || 0) * (1 - CAMA_EXTRA_DESCUENTO));
}

/** ¿Se puede ofrecer la cama extra? Solo con grupo impar de 3 o más y con al menos una doble. */
export function admiteCamaExtra(personas: number): boolean {
  const gente = Math.max(0, Math.round(personas) || 0);
  return gente >= 3 && gente % 2 === 1;
}

/**
 * Reparto automático (el de `tarifar.ts` y el cotizador web): pares en doble y el impar
 * en individual, salvo que todo el grupo vaya en individual. Con `camaExtra` (y grupo
 * impar de 3 o más) el impar no va en individual: duerme en cama extra en una doble.
 */
export function repartoAutomatico(
  personas: number,
  todosIndividuales = false,
  camaExtra = false,
): { dobles: number; individuales: number; camaExtra: number } {
  const gente = Math.max(0, Math.round(personas) || 0);
  const dobles = todosIndividuales ? 0 : Math.floor(gente / 2);
  const sobran = gente - dobles * 2;
  if (!todosIndividuales && camaExtra && admiteCamaExtra(gente)) {
    return { dobles, individuales: 0, camaExtra: sobran };
  }
  return { dobles, individuales: sobran, camaExtra: 0 };
}

/** Etiqueta que refleja el reparto REAL de habitaciones, no la modalidad pedida. */
export function etiquetaReparto(tipo: TipoAlojamiento, dobles: number, individuales: number, camaExtra = 0): string {
  const tipoNombre = tipo === "hotel" ? "Hotel" : "Pensión";
  if (camaExtra > 0 && dobles > 0) {
    // "cama extra" en la etiqueta es la marca que leen el PDF y la documentación de viaje.
    return `${tipoNombre} · ${dobles} ${dobles === 1 ? "doble" : "dobles"} + 3ª persona en cama extra`;
  }
  if (individuales === 0) return `${tipoNombre}, habitación doble`;
  if (dobles === 0) return `${tipoNombre}, habitación individual`;
  return `${tipoNombre} · ${dobles} ${dobles === 1 ? "doble" : "dobles"} + ${individuales} individual${individuales === 1 ? "" : "es"}`;
}

/** Texto para el viajero: "1 habitación doble + 3ª persona en cama extra". */
export function textoReparto(dobles: number, individuales: number, camaExtra = 0): string {
  const partes: string[] = [];
  if (dobles) partes.push(dobles === 1 ? "1 habitación doble" : `${dobles} habitaciones dobles`);
  if (camaExtra) partes.push("3ª persona en cama extra");
  if (individuales) partes.push(individuales === 1 ? "1 habitación individual" : `${individuales} habitaciones individuales`);
  return partes.join(" + ") || "—";
}

/**
 * La acomodación guardada en `rooms_json`, en palabras: "1 habitación doble + 3ª persona en
 * cama extra" o "2 pensión doble (4 personas) + 1 pensión triple (3 personas)". Cadena vacía
 * si la cotización no trae reparto.
 *
 * Contrato y pedido a Pilgrim leían `dobles` e `individuales` cada uno por su cuenta y ninguno
 * miraba la cama extra: a un grupo de 3 el contrato le prometía —y a Pilgrim se le pedía— una
 * sola doble.
 */
export function textoRoomsJson(roomsJson: unknown): string {
  const filas = leerFilasHabitacion(roomsJson);
  if (filas.length > 0) {
    return filas.map((f) => `${f.habitaciones} ${roomRowLabel(f).toLowerCase()} (${personasDeFila(f)} ${personasDeFila(f) === 1 ? "persona" : "personas"})`).join(" + ");
  }
  const r = (roomsJson ?? {}) as { dobles?: unknown; individuales?: unknown; cama_extra?: unknown };
  const [d, i, c] = [r.dobles, r.individuales, r.cama_extra].map((v) => Math.max(0, Number(v) || 0));
  return d + i > 0 ? textoReparto(d, i, c) : "";
}

/** Slugs que un reparto automático necesita tarifados, en orden doble → individual. */
export function slotsDelReparto(tipo: TipoAlojamiento, dobles: number, individuales: number): ModalitySlug[] {
  const out: ModalitySlug[] = [];
  if (dobles > 0) out.push(`${tipo}_doble`);
  if (individuales > 0) out.push(`${tipo}_single`);
  return out;
}

/**
 * Los renglones del reparto automático, leyendo los precios por persona tecleados (o
 * autocargados) por slug. Un slot sin precio de venta sale con `cs: 0`: quien llama decide
 * si eso es un error (al guardar) o solo un aviso (mientras se teclea).
 */
export function renglonesDelReparto(
  tipo: TipoAlojamiento,
  dobles: number,
  individuales: number,
  cs: Record<string, number | string | null | undefined>,
  pilgrim: Record<string, number | string | null | undefined>,
  camaExtra = 0,
): RenglonPersona[] {
  const num = (v: unknown) => {
    const n = leerNumeroDeCampo(v) ?? 0;
    return n > 0 ? n : 0;
  };
  const out: RenglonPersona[] = [];
  if (dobles > 0) {
    const slug: ModalitySlug = `${tipo}_doble`;
    out.push({ etiqueta: MODALITY_LABELS[slug], personas: dobles * 2, cs: num(cs[slug]), pilgrim: num(pilgrim[slug]) });
  }
  if (camaExtra > 0 && dobles > 0) {
    // Sale del precio de la doble: sin precio de doble no hay cama extra que cobrar.
    const slug: ModalitySlug = `${tipo}_doble`;
    const csDoble = num(cs[slug]);
    const pilDoble = num(pilgrim[slug]);
    out.push({
      etiqueta: `${MODALITY_LABELS[slug]} · 3ª persona en cama extra (−10 %)`,
      personas: camaExtra,
      cs: csDoble > 0 ? precioCamaExtra(csDoble) : 0,
      pilgrim: pilDoble > 0 ? precioCamaExtra(pilDoble) : 0,
    });
  }
  if (individuales > 0) {
    const slug: ModalitySlug = `${tipo}_single`;
    out.push({ etiqueta: MODALITY_LABELS[slug], personas: individuales, cs: num(cs[slug]), pilgrim: num(pilgrim[slug]) });
  }
  return out;
}

/** Los renglones de un reparto a medida (ver @/lib/quotes/rooms). */
export function renglonesDeFilas(filas: RoomRow[]): RenglonPersona[] {
  return filas
    .filter((f) => personasDeFila(f) > 0)
    .map((f) => ({
      etiqueta: roomRowLabel(f),
      personas: personasDeFila(f),
      cs: Number(f.precio_cs) || 0,
      pilgrim: Number(f.precio_pilgrim) || 0,
    }));
}

/** Un solo precio para todo el grupo (alojamiento de texto libre: "Doble + Triple", "Personalizada"). */
export function renglonLibre(etiqueta: string, personas: number, cs: number, pilgrim: number): RenglonPersona[] {
  return [{ etiqueta: etiqueta || "Alojamiento", personas, cs: Number(cs) || 0, pilgrim: Number(pilgrim) || 0 }];
}

/** "520,00 €" — con decimales siempre, porque acá se cuadra plata. */
export function eurPP(n: number): string {
  return new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR", minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(n) || 0);
}

export type OrigenPrecio =
  /** Reparto automático con precios tecleados (o corregidos) a mano. */
  | "a_mano"
  /** Reparto de habitaciones a medida: cada habitación con su precio. */
  | "a_medida"
  /** Alojamiento de texto libre con un solo precio por persona para todo el grupo. */
  | "libre";

/**
 * La nota interna que se guarda en `quotes.manual_price_note`.
 *
 * Se escribe en palabras y con las cifras completas a propósito: la lee alguien que abre
 * el expediente meses después (o BayMax, que la devuelve tal cual), y tiene que entender
 * sin abrir nada más que el precio que está viendo es POR PERSONA y cómo se llegó a la base.
 * El suplemento de temporada y los opcionales quedan fuera porque se suman aparte y ya
 * salen desglosados en el resumen.
 */
export function notaPrecioPorPersona(opts: { renglones: RenglonPersona[]; origen: OrigenPrecio; year: number }): string {
  const vivos = opts.renglones.filter((r) => r.personas > 0 && r.cs > 0);
  const tot = totalesDeRenglones(vivos);
  const cabeza =
    opts.origen === "a_medida"
      ? "PRECIO POR PERSONA — reparto de habitaciones a medida, tecleado a mano."
      : `PRECIO PUESTO A MANO, POR PERSONA — no sale del catálogo ${opts.year}.`;
  const renglones = vivos.map((r) => {
    const pilgrim = r.pilgrim > 0 ? `Pilgrim ${eurPP(r.pilgrim)}/persona` : "Pilgrim sin dato";
    return `${r.etiqueta}: ${eurPP(r.cs)}/persona (${pilgrim}) × ${r.personas} ${r.personas === 1 ? "persona" : "personas"}`;
  });
  const cierre = `Base del grupo ${eurPP(tot.baseEur)} · costo Pilgrim ${eurPP(tot.costBaseEur)} (${tot.personas} ${tot.personas === 1 ? "persona" : "personas"}). Suplemento de temporada y opcionales van aparte.`;
  return [cabeza, renglones.join("; ") + ".", cierre].join(" ");
}
