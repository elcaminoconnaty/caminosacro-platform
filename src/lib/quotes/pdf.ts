import "server-only";

import { createCommercialClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { mensajeError } from "@/lib/errors";
import { detectSeason, DEFAULT_SEASON_SUPPLEMENTS, highSeasonMonths, mesesRotulo, mesesTexto, type SeasonSupplements } from "@/lib/seasons";
import { rutaCotizacion, sinBucket } from "@/lib/storage/paths";
import { optionalPricesForYear, quoteYear } from "@/lib/pricing/year";
import { opcionalesOfrecidos } from "@/lib/quotes/opcionalesOfrecidos";
import { leerFilasHabitacion, personasDeFila, roomRowLabel, roomRowSlug } from "@/lib/quotes/rooms";
import { extrasDeLineas, habitacionesDelGrupo, tipoAlojamientoDe } from "@/lib/quotes/extrasItinerario";
import { BIKE_COLUMNS, bikesForRouteYear, normalizeBike, normalizeBikePrice, type BikeRow } from "@/lib/bikes/catalog";

/**
 * Cliente del schema `comercial`: el de sesión (dashboard) o el admin (cotizador público,
 * que no tiene usuario logueado y por RLS no vería nada con la llave anónima).
 */
export type ComercialClient =
  | Awaited<ReturnType<typeof createCommercialClient>>
  | ReturnType<typeof createAdminClient>;

// El nombre y la ubicaci\u00f3n de los archivos viven en @/lib/storage/paths.
export { buildPdfFilename } from "@/lib/storage/paths";

/**
 * Opciones del render. Ambas existen para lo mismo: poder VER una cotización antes de que
 * salga. `soloRender` devuelve el PDF sin subirlo ni tocar `pdf_path`, y `condiciones`
 * permite probar unas condiciones particulares antes de guardarlas en la cotización.
 */
export type OpcionesQuotePdf = {
  /** Devuelve el buffer sin subir a storage ni actualizar la cotización. */
  soloRender?: boolean;
  /** Condiciones particulares a usar en vez de las guardadas (migración 0042). */
  condiciones?: unknown;
};

export async function renderAndStoreQuotePdf(
  supabase: ComercialClient,
  quoteId: string,
  opciones: OpcionesQuotePdf = {},
) {

  // Las líneas se traen de una sola vez para opcionales Y bicis (migración 0021). Antes se
  // filtraba `.eq("type","optional")`, así que una bici contratada existía en la BD, sumaba
  // al total... y no aparecía por ningún lado en el PDF. Se separan por `type` más abajo:
  // el resumen las pinta distinto y `itineraryExtras` solo mira las opcionales.
  const [{ data: quote, error: eQuote }, { data: optionalsRaw, error: eOpc }, { data: quoteLines, error: eLineas }, { data: seasonSetting, error: eTemp }] = await Promise.all([
    supabase.from("quotes").select("*").eq("id", quoteId).maybeSingle(),
    supabase
      .from("optional_services")
      .select("id,category,name,unit,optional_prices(year,price_pilgrim,price_cs)")
      .eq("active", true)
      .order("name"),
    supabase
      .from("quote_lines")
      .select("type,description,quantity,unit_price,total,reference_id")
      .eq("quote_id", quoteId)
      .in("type", ["optional", "bike"]),
    supabase.from("settings").select("value").eq("key", "season_supplements").maybeSingle(),
  ]);
  // Un PDF al que le faltan los opcionales no se nota hasta que el cliente reclama: o están
  // todos los datos, o no hay PDF.
  const fallo = eQuote || eOpc || eLineas || eTemp;
  if (fallo) return { error: `No se pudieron leer los datos de la cotización: ${fallo.message}` };
  if (!quote) return { error: "Cotización no encontrada" };

  // Lo pactado distinto con este cliente (migración 0042). Ausente = el texto y el
  // itinerario de siempre. Se resuelve acá arriba porque las etapas se usan más abajo.
  const condiciones = (opciones.condiciones ?? quote.condiciones_json ?? null) as
    | import("@/lib/quotePdf").CondicionesCotizacion
    | null;

  type QuoteLine = {
    type: string;
    description: string;
    quantity: number | string;
    unit_price: number | string;
    total: number | string;
    reference_id: string | null;
  };
  const allLines = (quoteLines || []) as QuoteLine[];
  // `selectedLines` sigue significando exactamente lo de antes (solo opcionales): de acá salen
  // el resumen de opcionales y los extras del itinerario. Si las bicis se colaran acá, una bici
  // aparecería como "Servicio opcional" en el resumen.
  const selectedLines = allLines.filter((l) => l.type === "optional");
  const bikeLines = allLines.filter((l) => l.type === "bike");

  const seasonConfig: SeasonSupplements = ((seasonSetting?.value as SeasonSupplements | null) ?? DEFAULT_SEASON_SUPPLEMENTS);

  // Resolver suplemento "efectivo" para los bloques de comparación.
  // Si la cotización es nueva (post-migración 0002), usa season_supplement_eur guardado.
  // Si es legacy (suplemento embebido en base_eur, season_supplement_eur=0), detecta desde fecha
  // para que ambos bloques (elegido vs no-elegido) muestren el mismo suplemento de comparación.
  const peopleCountForSeason = Math.max(1, Number(quote.people) || 1);
  const storedSuppPerPerson = (Number(quote.season_supplement_eur) || 0) / peopleCountForSeason;
  let effectiveSuppPerPerson = storedSuppPerPerson;
  // Precio puesto a mano con el suplemento ya adentro (migración 0061): no se detecta por
  // fecha, o las tarjetas lo sumarían dos veces.
  const suppIncluido = quote.season_supplement_included === true;
  if (effectiveSuppPerPerson === 0 && quote.start_date && !suppIncluido) {
    const detected = detectSeason(quote.start_date, quote.end_date, seasonConfig);
    if (detected.type !== "regular") {
      effectiveSuppPerPerson = detected.surcharge_per_person_cs;
    }
  }

  // Cargar metadata de la ruta y etapas
  let route: { days: number | null; nights: number | null; origin: string | null; destination: string | null; km: number | null; difficulty: string | null; modality: string | null } | null = null;
  let stages: Array<{ day: number; from_place: string | null; to_place: string | null; km: number | null; accommodation: string | null }> = [];

  // Precios de venta por persona que alimentan las tarjetas: del catálogo de la ruta,
  // salvo que la cotización traiga los suyos (ver el override de price_blocks más abajo).
  let routePricing: Array<{ modality: string; price_cs: number }> = [];
  let routeId: string | null = null;

  if (quote.route_name) {
    const { data: r, error: eRuta } = await supabase
      .from("routes")
      .select("id,days,nights,origin,destination,km,difficulty,modality")
      .eq("name", quote.route_name)
      .maybeSingle();
    if (eRuta) return { error: `No se pudo leer la ruta: ${eRuta.message}` };
    if (r) {
      routeId = r.id;
      route = {
        days: r.days,
        nights: r.nights,
        origin: r.origin,
        destination: r.destination,
        km: r.km != null ? Number(r.km) : null,
        difficulty: r.difficulty,
        modality: r.modality,
      };
      const { data: st, error: eEtapas } = await supabase
        .from("route_stages")
        .select("day,from_place,to_place,km,accommodation")
        .eq("route_id", r.id)
        .order("day");
      if (eEtapas) return { error: `No se pudo leer el itinerario: ${eEtapas.message}` };
      stages = ((st || []) as Array<{ day: number; from_place: string | null; to_place: string | null; km: number | string | null; accommodation: string | null }>).map((x) => ({
        ...x,
        km: x.km != null ? Number(x.km) : null,
      }));
      // Tarifas del año de salida (migración 0017): una salida 2027 no se compara contra
      // precios 2026. Sin tarifas del año no hay tarjeta comparativa, que es lo correcto.
      const { data: prc, error: ePrecios } = await supabase
        .from("pricing")
        .select("modality,price_cs")
        .eq("route_id", r.id)
        .eq("season", "regular")
        .eq("year", quoteYear(quote.start_date));
      if (ePrecios) return { error: `No se pudieron leer las tarifas: ${ePrecios.message}` };
      routePricing = ((prc || []) as Array<{ modality: string; price_cs: number | string | null }>)
        .map((p) => ({ modality: p.modality, price_cs: Number(p.price_cs) || 0 }))
        .filter((p) => p.price_cs > 0);
    }
  }

  // El itinerario pactado manda sobre el del catálogo: el catálogo describe la ruta genérica
  // y el operador puede confirmarle a un grupo otros pueblos, o una etapa más. Los km del
  // encabezado se recalculan con él, o el cuadro de stats diría los del catálogo mientras la
  // tabla de etapas debajo suma otra cosa.
  //
  // Va FUERA del bloque de la ruta a propósito: una cotización cuya ruta no está en el
  // catálogo —por un nombre escrito a mano— es justo la que más necesita su propio
  // itinerario, y adentro se lo perdía. Sin ruta, los días y los km salen igual de las
  // etapas (ver `stagesCount` en @/lib/quotePdf).
  if (condiciones?.etapas?.length) {
    stages = condiciones.etapas;
    const kmItinerario = stages.reduce((a, st) => a + (Number(st.km) || 0), 0);
    if (route) route.km = kmItinerario;
  }

  // Override por cotización (migración 0016): si la cotización trae precios propios —el caso
  // típico cuando no se cargaron del catálogo, porque la tarifa del año todavía no existe—,
  // esos son LOS precios del PDF: reemplazan al catálogo, no se mezclan. Así una cotización
  // vendida solo en pensión sale con una sola tarjeta en vez de una comparación inventada.
  const priceOverrides = (quote.price_blocks ?? null) as Record<string, number | string | null> | null;
  if (priceOverrides && Object.keys(priceOverrides).length > 0) {
    routePricing = Object.entries(priceOverrides)
      .map(([modality, v]) => ({ modality, price_cs: Number(v) || 0 }))
      .filter((p) => p.price_cs > 0);
  }

  // Determinar qué slug eligió el cliente y armar bloques.
  // Tipo y habitación se detectan por separado para cubrir tanto los labels viejos
  // ("Pensión doble") como los del reparto de habitaciones ("Pensión, habitación doble").
  // Un label mixto ("Pensión · 2 dobles + 1 individual") menciona ambas habitaciones
  // y no produce slug: ese caso lo cubre roomBreakdown más abajo.
  const m = (quote.modality || "").toLowerCase();
  const tipoAloj = m.includes("hotel") ? "hotel" : m.includes("pensión") || m.includes("pension") ? "pension" : null;
  const hasDoble = m.includes("doble");
  const hasSingle = m.includes("single") || m.includes("individual");
  // "· 1 doble + 3ª persona en cama extra" menciona solo la doble, pero no es una sola
  // habitación: lo cubre roomBreakdown, igual que el mixto.
  const hasCamaExtra = m.includes("cama extra");
  let chosenSlug: "pension_doble" | "pension_single" | "hotel_doble" | "hotel_single" | null = null;
  if (hasCamaExtra) chosenSlug = null;
  else if (tipoAloj && hasSingle && !hasDoble) chosenSlug = `${tipoAloj}_single`;
  else if (tipoAloj && hasDoble && !hasSingle) chosenSlug = `${tipoAloj}_doble`;

  type Block = { label: string; subLabel: string; pricePerPerson: number; isSelected: boolean };
  const priceBlocks: Block[] = [];
  const peopleCount = peopleCountForSeason;

  // Reparto a medida (dobles + triples + cuádruples, cada habitación con su precio): manda
  // sobre todo lo demás. No hay "elegido vs comparativa" porque no se está comparando nada —
  // cada tarjeta es lo que de verdad paga la gente de esa habitación. La destacada en verde
  // es la que más gente lleva, que es la que el cliente busca primero.
  const customRooms = leerFilasHabitacion(quote.rooms_json);
  const customRoomsConPrecio = customRooms.filter((r) => r.precio_cs > 0 && personasDeFila(r) > 0);
  const principalIdx = customRoomsConPrecio.reduce(
    (mejor, r, i, arr) => (personasDeFila(r) > personasDeFila(arr[mejor]) ? i : mejor),
    0,
  );
  // Nombre de cada habitación: el pactado con el cliente si lo hay ("Hotel doble twin").
  const etiquetas = condiciones?.etiquetas_habitacion ?? {};
  const etiquetaFila = (r: (typeof customRoomsConPrecio)[number]) =>
    etiquetas[roomRowSlug(r)]?.trim() || roomRowLabel(r);
  const customRoomsPdf = customRoomsConPrecio.map((r) => ({
    label: etiquetaFila(r),
    habitaciones: r.habitaciones,
    personas: personasDeFila(r),
    pricePerPerson: r.precio_cs,
  }));
  // Precio del bloque ELEGIDO = base / people. Si es legacy, base ya incluye suplemento embebido.
  // Si es nueva, base es puro y le sumamos el suplemento explícito guardado.
  const basePerPerson = (Number(quote.base_eur) || Number(quote.total_eur) || 0) / peopleCount;
  const actualPerPerson = basePerPerson + storedSuppPerPerson;

  if (customRoomsConPrecio.length > 0) {
    customRoomsConPrecio.forEach((r, i) => {
      priceBlocks.push({
        label: etiquetaFila(r).toUpperCase(),
        subLabel: "baño privado · por persona",
        pricePerPerson: r.precio_cs + effectiveSuppPerPerson,
        isSelected: i === principalIdx,
      });
    });
  } else if (chosenSlug) {
    const isSingle = chosenSlug.endsWith("single");
    const roomLabel = isSingle ? "INDIVIDUAL" : "DOBLE";
    const pensionSlug = `pension_${isSingle ? "single" : "doble"}` as const;
    const hotelSlug = `hotel_${isSingle ? "single" : "doble"}` as const;

    const pensionCat = routePricing.find((p) => p.modality === pensionSlug)?.price_cs ?? 0;
    const hotelCat = routePricing.find((p) => p.modality === hotelSlug)?.price_cs ?? 0;
    const chosenIsPension = chosenSlug === pensionSlug;
    const chosenIsHotel = chosenSlug === hotelSlug;

    // El bloque elegido refleja el precio REAL.
    // El bloque NO-elegido = catálogo + suplemento efectivo (resuelto: storedSupp si existe, o detectado por fecha si legacy).
    const pensionPrice = chosenIsPension ? actualPerPerson : (pensionCat > 0 ? pensionCat + effectiveSuppPerPerson : 0);
    const hotelPrice = chosenIsHotel ? actualPerPerson : (hotelCat > 0 ? hotelCat + effectiveSuppPerPerson : 0);

    if (pensionPrice > 0) {
      priceBlocks.push({
        label: `PENSIÓN ${roomLabel}`,
        subLabel: "baño privado · por persona",
        pricePerPerson: pensionPrice,
        isSelected: chosenIsPension,
      });
    }
    if (hotelPrice > 0) {
      priceBlocks.push({
        label: `HOTEL ${roomLabel}`,
        subLabel: "baño privado · por persona",
        pricePerPerson: hotelPrice,
        isSelected: chosenIsHotel,
      });
    }
  }

  // Reparto mixto del cotizador web (N dobles + 1 individual): sin chosenSlug único,
  // las tarjetas muestran la tarifa de cada tipo de habitación (guardada en rooms_json
  // al cotizar, para que el PDF no cambie si el catálogo cambia después).
  const rooms = (quote.rooms_json ?? null) as {
    tipo?: string;
    dobles?: number;
    individuales?: number;
    tarifa_doble?: number;
    tarifa_single?: number;
    cama_extra?: number;
    tarifa_cama_extra?: number;
  } | null;
  const roomBreakdown =
    rooms && (Number(rooms.dobles) || 0) > 0 && ((Number(rooms.individuales) || 0) > 0 || (Number(rooms.cama_extra) || 0) > 0)
      ? {
          tipo: (rooms.tipo === "hotel" ? "hotel" : "pension") as "pension" | "hotel",
          dobles: Number(rooms.dobles) || 0,
          individuales: Number(rooms.individuales) || 0,
          tarifa_doble: Number(rooms.tarifa_doble) || 0,
          tarifa_single: Number(rooms.tarifa_single) || 0,
          cama_extra: Number(rooms.cama_extra) || 0,
          tarifa_cama_extra: Number(rooms.tarifa_cama_extra) || 0,
        }
      : null;

  if (priceBlocks.length === 0 && roomBreakdown && roomBreakdown.cama_extra > 0 && roomBreakdown.tarifa_doble > 0 && roomBreakdown.tarifa_cama_extra > 0) {
    // Doble + 3ª persona en cama extra: las dos tarifas que de verdad se cobran.
    const tipoLabel = roomBreakdown.tipo === "hotel" ? "HOTEL" : "PENSIÓN";
    priceBlocks.push(
      {
        label: `${tipoLabel} DOBLE`,
        subLabel: "baño privado · por persona",
        pricePerPerson: roomBreakdown.tarifa_doble + effectiveSuppPerPerson,
        isSelected: true,
      },
      {
        label: "3ª PERSONA · CAMA EXTRA",
        subLabel: "en habitación doble · 10 % dto. · por persona",
        pricePerPerson: roomBreakdown.tarifa_cama_extra + effectiveSuppPerPerson,
        isSelected: false,
      },
    );
  }

  if (priceBlocks.length === 0 && roomBreakdown && roomBreakdown.individuales > 0 && roomBreakdown.tarifa_doble > 0 && roomBreakdown.tarifa_single > 0) {
    const tipoLabel = roomBreakdown.tipo === "hotel" ? "HOTEL" : "PENSIÓN";
    priceBlocks.push(
      {
        label: `${tipoLabel} DOBLE`,
        subLabel: "baño privado · por persona",
        pricePerPerson: roomBreakdown.tarifa_doble + effectiveSuppPerPerson,
        isSelected: true,
      },
      {
        label: `${tipoLabel} INDIVIDUAL`,
        subLabel: "baño privado · por persona",
        pricePerPerson: roomBreakdown.tarifa_single + effectiveSuppPerPerson,
        isSelected: false,
      },
    );
  }

  // Fallback: modalidad custom (Doble + Triple, Personalizada) o sin chosenSlug
  if (priceBlocks.length === 0) {
    priceBlocks.push({
      label: (quote.modality || "Precio").toUpperCase(),
      subLabel: "baño privado · por persona",
      pricePerPerson: actualPerPerson,
      isSelected: true,
    });
  }

  // Lista de opcionales que el PDF ofrece: al precio del año de salida, cayendo al año
  // cargado más reciente si ese todavía no existe (migración 0019).
  type OptionalRaw = {
    id: string;
    category: string;
    name: string;
    unit: string | null;
    optional_prices: Array<{ year: number; price_pilgrim: number | string | null; price_cs: number | string | null }> | null;
  };
  const optionalRows = (optionalsRaw || []) as OptionalRaw[];
  const optionalPrices = optionalPricesForYear(
    optionalRows.flatMap((o) => (o.optional_prices || []).map((p) => ({
      optional_id: o.id,
      year: Number(p.year),
      price_pilgrim: Number(p.price_pilgrim) || 0,
      price_cs: Number(p.price_cs) || 0,
    }))),
    quoteYear(quote.start_date),
  );
  const conPrecio = optionalRows.map((o) => ({
    id: o.id,
    category: o.category,
    name: o.name,
    unit: o.unit || "",
    price_cs: optionalPrices.get(o.id)?.price_cs ?? 0,
  })).filter((o) => o.price_cs > 0);
  // Solo los traslados de esta ruta y el tramo de anulación que le toca (ver opcionalesOfrecidos).
  const personasPdf = Math.max(1, Number(quote.people) || 1);
  const costoPorPersona = (Number(quote.cost_base_eur) || 0) / personasPdf;
  const optionals = opcionalesOfrecidos(conPrecio, {
    origen: route?.origin,
    destino: route?.destination,
    personas: personasPdf,
    importePorPersona: costoPorPersona > 0 ? costoPorPersona : (Number(quote.base_eur) || 0) / personasPdf,
    seleccionados: new Set(((quoteLines || []) as Array<{ type: string; reference_id: string | null }>)
      .filter((l) => l.type === "optional" && l.reference_id)
      .map((l) => l.reference_id as string)),
  }).map(({ id: _id, ...o }) => o);

  // Extras del itinerario: noches extra en Santiago y tours contratados, derivados de las
  // líneas opcionales seleccionadas. El componente los usa para extender el itinerario, el
  // conteo de días/noches y el rango de fechas del PDF.
  const categoryById = new Map<string, string>();
  for (const o of (optionalsRaw || []) as Array<{ id: string; category: string }>) {
    categoryById.set(o.id, o.category);
  }
  // Mismo cálculo que usa la carta de bienvenida (ver @/lib/quotes/extrasItinerario).
  const itineraryExtras = extrasDeLineas(
    (selectedLines || []) as Array<{ description: string; quantity: number | string; reference_id: string | null }>,
    categoryById,
    habitacionesDelGrupo(quote),
    quote.people,
    { noches: quote.noches_extra_incluidas, tipo: tipoAlojamientoDe(quote) },
  );

  // ===== Flota de bicicletas (migración 0021) =====
  // Se carga en las rutas en bici y, por si acaso, en cualquier cotización que ya tenga una
  // bici contratada (si a alguien le cambian la modalidad de la ruta después de cotizar, la
  // línea sigue existiendo y el resumen tiene que poder nombrarla).
  const bikeYear = quoteYear(quote.start_date);
  let bikeRows: BikeRow[] = [];
  let bikeFleet: Array<{
    bikeId: string;
    categoryLabel: string;
    name: string;
    tagline: string | null;
    sizes: string[];
    sizesNote: string | null;
    luggage: string | null;
    priceCs: number;
    days: number | null;
    electric: boolean;
  }> = [];
  if (routeId && (route?.modality === "bici" || bikeLines.length > 0)) {
    const [{ data: bikesRaw }, { data: bikePricesRaw }] = await Promise.all([
      supabase.from("bikes").select(BIKE_COLUMNS).eq("active", true).order("position"),
      supabase
        .from("bike_prices")
        .select("bike_id,route_id,year,days,price_pilgrim,price_cs")
        .eq("route_id", routeId)
        .eq("year", bikeYear),
    ]);
    bikeRows = ((bikesRaw || []) as Array<Record<string, unknown>>).map(normalizeBike);
    const bikePrices = ((bikePricesRaw || []) as Array<Record<string, unknown>>).map(normalizeBikePrice);
    // La flota va COMPLETA, también las gamas sin tarifa del año de salida (`priceCs: 0`).
    // Antes se filtraba con `soloConPrecio` para no inventar cifras, y el efecto real era
    // peor: sin tarifas 2027 cargadas el PDF de una ruta en bici salía sin flota, sin la
    // nota de que la bici no está incluida y sin las condiciones del alquiler — el peregrino
    // no se enteraba de que tenía que alquilarla. La regla de no inventar precios sigue
    // intacta: la gama sin tarifa se pinta como "Por confirmar", nunca con el precio de
    // otro año (misma regla de año exacto que `comercial.pricing`).
    bikeFleet = bikesForRouteYear(bikeRows, bikePrices, routeId, bikeYear).map((b) => ({
      bikeId: b.id,
      categoryLabel: b.category_label,
      name: b.name,
      tagline: b.tagline,
      sizes: b.sizes,
      sizesNote: b.sizes_note,
      luggage: b.luggage,
      priceCs: Number(b.price_cs) || 0,
      days: b.days,
      electric: b.electric,
    }));
  }

  // Bicis contratadas: la línea guardada manda en la plata (es lo que se le cobró), y la ficha
  // del catálogo solo aporta gama/modelo/días para nombrarla bien. Si la bici se desactivó o
  // se borró del catálogo, la descripción guardada en la línea sigue siendo suficiente.
  const bikeById = new Map(bikeRows.map((b) => [b.id, b]));
  const bikeDaysById = new Map(bikeFleet.map((b) => [b.bikeId, b.days]));
  const selectedBikes = bikeLines.map((l) => {
    const b = l.reference_id ? bikeById.get(l.reference_id) : undefined;
    return {
      description: l.description,
      categoryLabel: b?.category_label ?? null,
      name: b?.name ?? null,
      days: (l.reference_id ? bikeDaysById.get(l.reference_id) : null) ?? null,
      quantity: Number(l.quantity) || 1,
      unit_price: Number(l.unit_price) || 0,
      total: Number(l.total) || 0,
      bikeId: l.reference_id,
    };
  });

  // Cargar imagen de cover
  const fsMod = await import("node:fs");
  const pathMod = await import("node:path");
  const coverPath = pathMod.join(process.cwd(), "src/lib/cover.jpg");
  let coverImage: Buffer | undefined;
  try {
    coverImage = fsMod.readFileSync(coverPath);
  } catch {
    // sin foto, continúa sin cover
  }

  // Los meses de temporada alta cambian por año (2027: mayo, agosto y septiembre): el texto sale del año de salida.
  // Si el suplemento ya está dentro del precio, la frase "en caso de viajar en … se aplica un
  // suplemento" contradice la cotización: no se pinta.
  const mesesAlta = highSeasonMonths(seasonConfig, quoteYear(quote.start_date));
  const seasonNote = suppIncluido ? undefined : {
    high: seasonConfig.high_season?.price_cs ?? 80,
    easter: seasonConfig.easter?.price_cs ?? 40,
    meses: mesesTexto(mesesAlta),
  };

  // Render PDF
  const React = await import("react");
  const { renderToBuffer } = await import("@react-pdf/renderer");
  const { QuotePDF } = await import("@/lib/quotePdf");
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const element = React.createElement(QuotePDF as any, {
    quote: {
      code: quote.code,
      client_name: quote.client_name,
      client_phone: quote.client_phone,
      client_email: quote.client_email,
      route_name: quote.route_name,
      start_date: quote.start_date,
      end_date: quote.end_date,
      people: quote.people,
      modality: quote.modality,
      total_eur: Number(quote.total_eur) || 0,
      valid_until: quote.valid_until,
      notes: quote.notes,
    },
    route,
    stages,
    optionals,
    coverImage,
    seasonNote,
    priceNote: (quote.price_note as string | null) ?? null,
    priceBlocks,
    selectedOptionals: ((selectedLines || []) as Array<{ description: string; quantity: number | string; unit_price: number | string; total: number | string }>).map((l) => ({
      description: l.description,
      quantity: Number(l.quantity) || 1,
      unit_price: Number(l.unit_price) || 0,
      total: Number(l.total) || 0,
    })),
    bikeFleet,
    selectedBikes,
    esRutaBici: route?.modality === "bici",
    roomBreakdown,
    customRooms: customRoomsPdf,
    itineraryExtras,
    condiciones,
    baseEur: Number(quote.base_eur) || Number(quote.total_eur) || 0,
    seasonSupplement: {
      kind: (quote.season_kind === "high_season" || quote.season_kind === "easter" ? quote.season_kind : "regular") as "regular" | "high_season" | "easter",
      total: Number(quote.season_supplement_eur) || 0,
      perPerson: (Number(quote.season_supplement_eur) || 0) / Math.max(1, Number(quote.people) || 1),
      meses: mesesRotulo(mesesAlta),
    },
  });
  let buffer: Buffer;
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    buffer = await renderToBuffer(element as any);
  } catch (e) {
    console.error("[generateQuotePdf] render falló:", e);
    return { error: mensajeError(e as Error, "No se pudo generar el PDF de la cotización.") };
  }

  // Vista previa: el PDF sale por la puerta de atrás, sin tocar storage ni la cotización.
  if (opciones.soloRender) return { ok: true as const, buffer };

  const pdfPath = rutaCotizacion(quote.code, quote.client_name, quote.route_name);

  if (quote.pdf_path && quote.pdf_path !== pdfPath) {
    await supabase.storage.from("comercial-quotes").remove([sinBucket(quote.pdf_path)]).catch(() => {});
  }

  // cacheControl "0" —no "no-cache"—: la ruta del archivo es determinista (mismo nombre al
  // regenerar), así que sin esto la CDN seguiría sirviendo el PDF viejo.
  //
  // El valor importa. Supabase compone la cabecera como `max-age=<lo que le pases>`, así
  // que "no-cache" producía `max-age=no-cache`, que no es un número y por tanto no es una
  // cabecera válida: el objeto se quedaba cacheado igual. Se vio midiendo (21-sep-2026):
  // tras regenerar un PDF, `storage.download()` seguía devolviendo los bytes viejos
  // mientras la propia ficha del archivo ya declaraba el tamaño nuevo. Con "0" el borde se
  // revalida en cada lectura.
  const { error: upErr } = await supabase.storage
    .from("comercial-quotes")
    .upload(sinBucket(pdfPath), buffer, { contentType: "application/pdf", upsert: true, cacheControl: "0" });
  if (upErr) return { error: mensajeError(upErr) };

  const { error: dbErr } = await supabase.from("quotes").update({ pdf_path: pdfPath }).eq("id", quoteId);
  if (dbErr) return { error: mensajeError(dbErr) };

  return { ok: true };
}
