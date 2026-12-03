import { Document, Page, Text, View, StyleSheet, Image } from "@react-pdf/renderer";
import fs from "node:fs";
import path from "node:path";
// Fuentes, paleta y cabecera/pie de la marca. Importarlo registra las fuentes.
import { C, SERIF, SERIF_BOLD, SANS, SANS_BOLD, PageHeader, PageFooter } from "@/lib/pdfChrome";
import { FIANZA_POR_BICI_EUR } from "@/lib/bikes/catalog";
// Las condiciones del alquiler se importan del archivo de seed a propósito, no se copian:
// son texto que va firmado al cliente y tiene que decir LO MISMO acá, en el catálogo público
// y en el dossier de Pilgrim del que salieron. `data.ts` es datos puros —cero imports, ni
// supabase ni node—, así que traerlo no arrastra nada raro al bundle del PDF.
import { CONDICIONES_ALQUILER } from "@/lib/bikes/data";

const s = StyleSheet.create({
  // Layout base
  page: { fontFamily: SANS, fontSize: 9.5, color: C.txt, paddingTop: 70, paddingBottom: 44, paddingHorizontal: 32 },
  // La columna izquierda de la cabecera; la de páginas interiores vive en pdfChrome.
  hLeft: { flexDirection: "column" },

  // ===== COVER =====
  coverPage: { position: "relative", padding: 0, backgroundColor: C.verde, fontFamily: SANS },
  coverImg: { position: "absolute", top: 0, left: 0, width: "100%", height: "70%", objectFit: "cover" },
  coverImgTint: { position: "absolute", top: 0, left: 0, width: "100%", height: "70%", backgroundColor: "rgba(26, 58, 42, 0.25)" },
  coverTopTint: { position: "absolute", top: 0, left: 0, width: "100%", height: 130, backgroundColor: "rgba(15, 35, 25, 0.6)" },
  coverGreenBlock: { position: "absolute", bottom: 0, left: 0, width: "100%", height: "30%", backgroundColor: C.verde },

  coverTopHeader: {
    position: "absolute", top: 30, left: 32, right: 32,
    flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start",
  },
  coverBrand: { fontFamily: SERIF_BOLD, fontSize: 13, color: C.white },
  coverBrandSub: { fontFamily: SANS, fontSize: 7.5, color: "rgba(255,255,255,0.8)", marginTop: 4 },
  coverBrandLink: { fontFamily: SANS, fontSize: 7, color: C.oro, marginTop: 3 },
  coverRight: { alignItems: "flex-end" },
  coverRespaldo: { fontFamily: SANS, fontSize: 7.5, color: "rgba(255,255,255,0.7)", letterSpacing: 1 },
  coverRespaldoName: { fontFamily: SANS, fontSize: 8, color: "rgba(255,255,255,0.95)", marginTop: 4, letterSpacing: 0.5 },

  coverContent: { position: "absolute", left: 32, right: 32, bottom: 50 },
  coverEyebrow: { fontFamily: SANS, fontSize: 7, color: C.oro, letterSpacing: 3, marginBottom: 10 },
  coverSubtitle: { fontFamily: SANS, fontSize: 8, color: "rgba(255,255,255,0.6)", letterSpacing: 1.5, marginBottom: 8, textTransform: "uppercase" },
  coverTitle: { fontFamily: SERIF, fontSize: 30, color: C.white, lineHeight: 1.15, marginBottom: 14 },
  coverDate: { fontFamily: SANS, fontSize: 11, color: C.oro, marginBottom: 14 },
  coverDivider: { width: 60, height: 0.5, backgroundColor: "rgba(255,255,255,0.3)", marginBottom: 14 },
  coverInfoRow: { flexDirection: "row" },
  coverInfoCol: { flex: 1 },
  coverInfoLabel: { fontFamily: SANS, fontSize: 7, color: "rgba(255,255,255,0.4)", letterSpacing: 1.5, marginBottom: 4 },
  coverInfoValue: { fontFamily: SERIF_BOLD, fontSize: 13, color: C.white },
  coverInfoSub: { fontFamily: SANS, fontSize: 8, color: "rgba(255,255,255,0.55)", marginTop: 3 },

  // ===== DETAIL =====
  detailEyebrow: { fontFamily: SANS, fontSize: 8, color: C.oroH, letterSpacing: 1.5, marginBottom: 6 },
  detailTitle: { fontFamily: SERIF, fontSize: 24, color: C.verde, marginBottom: 6 },
  detailSubtitle: { fontFamily: SANS, fontSize: 9.5, color: C.sec, marginBottom: 18 },

  statsGrid: { flexDirection: "row", gap: 6, marginBottom: 14 },
  statBox: { flex: 1, borderWidth: 0.5, borderColor: C.borde, borderRadius: 5, paddingTop: 12, paddingBottom: 10, alignItems: "center", backgroundColor: C.white },
  statValue: { fontFamily: SERIF, fontSize: 22, color: C.verde },
  statSuffix: { fontFamily: SANS, fontSize: 8, color: C.sec, marginLeft: 1 },
  statLabel: { fontFamily: SANS, fontSize: 7.5, color: C.sec, letterSpacing: 0.5, marginTop: 6 },

  badgeRow: { flexDirection: "row", gap: 8, marginBottom: 14 },
  badge: { borderRadius: 11, paddingHorizontal: 12, paddingVertical: 5 },
  badgeMochila: { backgroundColor: C.greenL },
  badgeMochilaText: { fontFamily: SANS, fontSize: 8, color: C.verdeM },
  badgeSeason: { backgroundColor: "#FFF3CD" },
  badgeSeasonText: { fontFamily: SANS, fontSize: 8, color: "#856404" },

  priceRow: { flexDirection: "row", gap: 10, marginBottom: 8 },
  priceCard: { flex: 1, borderRadius: 6, paddingVertical: 14, paddingHorizontal: 10, alignItems: "center" },
  priceCardLight: { backgroundColor: C.gris, borderWidth: 0.5, borderColor: C.borde },
  priceCardDark: { backgroundColor: C.verde },
  priceLabel: { fontFamily: SANS, fontSize: 8, letterSpacing: 1, marginBottom: 2 },
  priceLabelLight: { color: C.sec },
  priceLabelDark: { color: "rgba(255,255,255,0.85)" },
  priceSubLabel: { fontFamily: SANS, fontSize: 7.5, marginBottom: 8 },
  priceSubLabelLight: { color: C.sec },
  priceSubLabelDark: { color: "rgba(255,255,255,0.6)" },
  priceMain: { flexDirection: "row", alignItems: "baseline", justifyContent: "center", marginBottom: 4 },
  priceNum: { fontFamily: SERIF, fontSize: 32 },
  priceNumLight: { color: C.verde },
  priceNumDark: { color: C.white },
  priceCurr: { fontFamily: SERIF, fontSize: 16, marginLeft: 2 },
  priceCurrLight: { color: C.oroH },
  priceCurrDark: { color: C.oro },
  priceFooter: { fontFamily: SANS, fontSize: 7.5 },
  priceFooterLight: { color: C.sec },
  priceFooterDark: { color: "rgba(255,255,255,0.7)" },

  seasonNote: { fontFamily: SANS, fontSize: 8, color: C.sec, fontStyle: "italic", marginBottom: 14, marginTop: 4 },

  infoRow: { flexDirection: "row", gap: 10, marginBottom: 18 },
  infoCol: { flex: 1, borderWidth: 0.5, borderColor: C.borde, borderRadius: 5, paddingHorizontal: 10, paddingVertical: 8 },
  infoLabel: { fontFamily: SANS, fontSize: 7, color: C.sec, letterSpacing: 1, marginBottom: 3 },
  infoValue: { fontFamily: SANS_BOLD, fontSize: 9, color: C.txt },

  h2: { fontFamily: SERIF, fontSize: 18, color: C.verde, marginBottom: 8 },

  // Itinerario table
  itinTableHead: { flexDirection: "row", borderBottomWidth: 0.5, borderBottomColor: C.borde, paddingVertical: 6, marginBottom: 2 },
  itinTH: { fontFamily: SANS_BOLD, fontSize: 8, color: C.sec, letterSpacing: 0.5 },
  itinTHDay: { width: 30 },
  itinTHFecha: { width: 50 },
  itinTHEtapa: { flex: 1 },
  itinTHAloj: { width: 150, textAlign: "right" },
  itinRow: { flexDirection: "row", paddingVertical: 5, borderBottomWidth: 0.25, borderBottomColor: C.borde },
  itinDay: { width: 30, fontFamily: SANS_BOLD, fontSize: 9, color: C.oroH },
  itinFecha: { width: 50, fontFamily: SANS, fontSize: 8.5, color: C.sec },
  itinEtapa: { flex: 1, fontFamily: SANS, fontSize: 9, color: C.txt },
  itinAloj: { width: 150, fontFamily: SANS, fontSize: 9, color: C.sec, textAlign: "right" },

  // Servicios incluidos / no incluidos
  servicesRow: { flexDirection: "row", gap: 12, marginBottom: 18 },
  serviceBox: { flex: 1, borderRadius: 6, padding: 14 },
  serviceBoxIn: { backgroundColor: C.greenL },
  serviceBoxOut: { backgroundColor: C.pinkL },
  serviceTitle: { fontFamily: SANS_BOLD, fontSize: 9.5, marginBottom: 8 },
  serviceTitleIn: { color: C.verdeM },
  serviceTitleOut: { color: C.pinkT },
  serviceItem: { flexDirection: "row", marginBottom: 5 },
  serviceBullet: { width: 10, fontFamily: SANS, fontSize: 9 },
  serviceBulletIn: { color: C.verdeM },
  serviceBulletOut: { color: C.pinkT },
  serviceText: { flex: 1, fontFamily: SANS, fontSize: 8.5, lineHeight: 1.45 },

  // Opcionales
  optTable: { marginBottom: 14 },
  optGroupRow: { borderBottomWidth: 0.5, borderBottomColor: C.borde, paddingVertical: 5, marginTop: 4 },
  optGroupTitle: { fontFamily: SANS_BOLD, fontSize: 8, color: C.txt, letterSpacing: 0.5 },
  optRow: { flexDirection: "row", borderBottomWidth: 0.25, borderBottomColor: C.borde, paddingVertical: 4 },
  optName: { flex: 1, fontFamily: SANS, fontSize: 8.5 },
  optUnit: { width: 100, fontFamily: SANS, fontSize: 8.5, color: C.sec },
  optPrice: { width: 60, fontFamily: SANS_BOLD, fontSize: 9, textAlign: "right" },
  optHeadRow: { flexDirection: "row", borderBottomWidth: 0.5, borderBottomColor: C.borde, paddingVertical: 4 },
  optHead: { fontFamily: SANS_BOLD, fontSize: 7.5, color: C.sec, letterSpacing: 0.5 },

  // Alquiler de bicicletas (solo rutas en bici). Comparte la retícula de la tabla de
  // opcionales para que se lea como una sección más del mismo bloque, pero cada fila lleva
  // dos líneas por columna (gama/modelo, tallas/alforjas, precio/días).
  bikeIntro: { fontFamily: SANS, fontSize: 8.5, color: C.sec, lineHeight: 1.45, marginBottom: 8 },
  bikeRow: { flexDirection: "row", borderBottomWidth: 0.25, borderBottomColor: C.borde, paddingVertical: 5, alignItems: "flex-start" },
  bikeCat: { fontFamily: SANS_BOLD, fontSize: 8.5, color: C.txt },
  bikeModel: { fontFamily: SANS, fontSize: 7.5, color: C.sec, marginTop: 1.5, lineHeight: 1.35 },
  bikeSpec: { fontFamily: SANS, fontSize: 7.5, color: C.sec, lineHeight: 1.35 },
  bikePrice: { fontFamily: SANS_BOLD, fontSize: 9.5, color: C.verde, textAlign: "right" },
  bikeDays: { fontFamily: SANS, fontSize: 7, color: C.sec, textAlign: "right", marginTop: 1.5 },
  bikeChosen: { fontFamily: SANS_BOLD, fontSize: 7, color: C.verdeM, marginTop: 3 },
  bikeNoteBox: { backgroundColor: C.gris, borderRadius: 5, paddingHorizontal: 12, paddingVertical: 10, marginBottom: 14 },
  bikeNoteTitle: { fontFamily: SANS_BOLD, fontSize: 8, color: C.txt, letterSpacing: 0.5, marginBottom: 6 },
  bikeNoteItem: { flexDirection: "row", marginBottom: 4 },
  bikeNoteBullet: { width: 9, fontFamily: SANS, fontSize: 7.5, color: C.oroH },
  bikeNoteText: { flex: 1, fontFamily: SANS, fontSize: 7.5, color: C.sec, lineHeight: 1.45 },
  // Gama sin tarifa del año de salida: ocupa el lugar del precio sin fingir que hay uno.
  bikePriceTBD: { fontFamily: SANS, fontSize: 7.5, color: C.sec, textAlign: "right", lineHeight: 1.3 },
  // Caja del "no está incluida + así funciona". Va en ámbar (el mismo oro de la marca) para
  // que se lea como un aviso y no se confunda con la caja gris de condiciones de abajo.
  bikeAvisoBox: {
    backgroundColor: "#FDF8EE", borderLeftWidth: 2.5, borderLeftColor: C.oroH,
    borderRadius: 4, paddingHorizontal: 12, paddingVertical: 10, marginBottom: 12,
  },
  bikeAvisoTitle: { fontFamily: SANS_BOLD, fontSize: 8, color: C.txt, letterSpacing: 0.5, marginBottom: 3 },
  bikeAvisoLead: { fontFamily: SANS, fontSize: 7.5, color: C.sec, lineHeight: 1.45, marginBottom: 7 },
  bikeStepNum: { width: 12, fontFamily: SANS_BOLD, fontSize: 7.5, color: C.oroH },

  // Fianza: va FUERA del recuadro del resumen, porque no es parte del total.
  fianzaBox: { backgroundColor: C.amberL, borderRadius: 5, padding: 10, marginBottom: 14 },
  fianzaTitle: { fontFamily: SANS_BOLD, fontSize: 9, color: C.amberT, marginBottom: 3 },
  fianzaText: { fontFamily: SANS, fontSize: 8.5, color: C.amberT, lineHeight: 1.4 },

  // Resumen
  resumenBox: { backgroundColor: C.gris, borderRadius: 6, padding: 16, marginBottom: 14 },
  resumenTable: { marginBottom: 8 },
  resumenHeadRow: { flexDirection: "row", borderBottomWidth: 0.5, borderBottomColor: C.borde, paddingBottom: 5, marginBottom: 5 },
  resumenHead: { fontFamily: SANS_BOLD, fontSize: 8, color: C.sec, letterSpacing: 0.5 },
  resumenConcept: { flex: 2 },
  resumenUnit: { width: 70, textAlign: "right" },
  resumenPpl: { width: 50, textAlign: "right" },
  resumenTotal: { width: 70, textAlign: "right" },
  resumenLine: { flexDirection: "row", paddingVertical: 6, alignItems: "flex-start" },
  resumenLineConcept: { flex: 2 },
  resumenLineConceptName: { fontFamily: SANS_BOLD, fontSize: 9.5, color: C.txt },
  resumenLineConceptSub: { fontFamily: SANS, fontSize: 7.5, color: C.sec, marginTop: 2 },
  resumenLineCell: { fontFamily: SANS, fontSize: 9, textAlign: "right" },
  resumenTotalBlock: { flexDirection: "row", justifyContent: "space-between", alignItems: "baseline", marginTop: 8, paddingTop: 8, borderTopWidth: 0.5, borderTopColor: C.borde },
  resumenTotalLabel: { fontFamily: SANS_BOLD, fontSize: 11, color: C.txt },
  resumenTotalNum: { fontFamily: SERIF, fontSize: 30, color: C.verde },
  resumenTotalCurr: { fontFamily: SERIF, fontSize: 16, color: C.oroH },
  resumenNote: { fontFamily: SANS, fontSize: 7.5, color: C.sec, fontStyle: "italic", textAlign: "center", marginTop: 6 },

  // Condiciones
  condTitle: { fontFamily: SERIF, fontSize: 14, color: C.verde, marginTop: 14, marginBottom: 6, paddingBottom: 4, borderBottomWidth: 0.5, borderBottomColor: C.borde },
  condText: { fontFamily: SANS, fontSize: 8.5, color: C.txt, lineHeight: 1.5, marginBottom: 6 },
  condSubtitle: { fontFamily: SANS_BOLD, fontSize: 9, color: C.txt, marginTop: 6, marginBottom: 2 },

  // CTA
  ctaBox: { backgroundColor: C.verde, borderRadius: 8, padding: 22, marginTop: 14, marginBottom: 14 },
  ctaEyebrow: { fontFamily: SANS, fontSize: 8, color: C.oro, letterSpacing: 2, marginBottom: 6 },
  ctaTitle: { fontFamily: SERIF, fontSize: 20, color: C.white, marginBottom: 8 },
  ctaText: { fontFamily: SANS, fontSize: 9.5, color: "rgba(255,255,255,0.85)", marginBottom: 14 },
  ctaContacts: { flexDirection: "row", gap: 30 },
  ctaContact: { flex: 1 },
  ctaContactLabel: { fontFamily: SANS, fontSize: 7, color: "rgba(255,255,255,0.6)", letterSpacing: 1, marginBottom: 4 },
  ctaContactValue: { fontFamily: SANS_BOLD, fontSize: 11, color: C.white },

  // CTA secundario: salidas grupales con Naty (cierra todos los PDFs)
  ctaAltBox: { backgroundColor: C.greenL, borderRadius: 8, padding: 18, marginBottom: 14, borderWidth: 0.5, borderColor: C.borde },
  ctaAltEyebrow: { fontFamily: SANS, fontSize: 8, color: C.oroH, letterSpacing: 2, marginBottom: 6 },
  ctaAltTitle: { fontFamily: SERIF, fontSize: 16, color: C.verde, marginBottom: 6 },
  ctaAltText: { fontFamily: SANS, fontSize: 9, color: C.verdeM, marginBottom: 12, lineHeight: 1.5 },
  ctaAltContactLabel: { fontFamily: SANS, fontSize: 7, color: C.sec, letterSpacing: 1, marginBottom: 4 },
  ctaAltContactValue: { fontFamily: SANS_BOLD, fontSize: 11, color: C.verde },

  validityWarn: { backgroundColor: C.amberL, borderRadius: 5, padding: 10, marginBottom: 14 },
  validityWarnTitle: { fontFamily: SANS_BOLD, fontSize: 9, color: C.amberT, marginBottom: 3 },
  validityWarnText: { fontFamily: SANS, fontSize: 8.5, color: C.amberT, lineHeight: 1.4 },

});

// =============== TYPES ===============
export type QuotePDFProps = {
  quote: {
    code: string;
    client_name: string | null;
    client_phone: string | null;
    client_email: string | null;
    route_name: string | null;
    start_date: string | null;
    end_date: string | null;
    people: number | null;
    modality: string | null;
    total_eur: number;
    valid_until: string | null;
    notes: string | null;
  };
  route?: {
    days: number | null;
    nights: number | null;
    origin: string | null;
    destination: string | null;
    km: number | null;
    difficulty: string | null;
    modality: string | null;
  } | null;
  stages?: Array<{ day: number; from_place: string | null; to_place: string | null; km: number | null; accommodation: string | null }>;
  optionals?: Array<{ category: string; name: string; unit: string; price_cs: number }>;
  trm?: { eur_cop: number; date: string } | null;
  generatedAt?: Date;
  /** Buffer del cover photo (cargar con fs.readFileSync en server action) */
  coverImage?: Buffer | string;
  /** Suplementos para la nota debajo de los precios */
  seasonNote?: { high: number; easter: number; meses?: string };
  /**
   * Aclaración bajo las tarjetas de precio. La usa el cotizador público cuando la tarifa
   * es de un año anterior al de la salida ("precio de referencia, sujeto a confirmación").
   */
  priceNote?: string | null;
  /** Bloques de precio a mostrar (1 = solo pensión u hotel, 2 = ambos) */
  priceBlocks?: Array<{
    label: string;
    subLabel: string;
    pricePerPerson: number;
    isSelected: boolean;
  }>;
  /** Líneas de opcionales contratadas en esta cotización (van al resumen, sumadas al total) */
  selectedOptionals?: Array<{ description: string; quantity: number; unit_price: number; total: number }>;
  /**
   * Flota de alquiler a ofrecer en la página de opcionales (rutas en bici).
   * Llega COMPLETA, con tarifa o sin ella: la gama sin tarifa del año de salida viene con
   * `priceCs: 0` y se pinta como "Por confirmar". No se inventa una cifra en un documento
   * que va al cliente, pero tampoco se le esconde que la ruta necesita bicicleta.
   * Nada de esto suma al total; lo que se contrata viaja en `selectedBikes`.
   */
  bikeFleet?: Array<{
    bikeId: string;
    /** Gama: es lo que de verdad se contrata (el proveedor garantiza gama, no modelo). */
    categoryLabel: string;
    /** Modelo concreto, a título de referencia. */
    name: string;
    tagline: string | null;
    sizes: string[];
    sizesNote: string | null;
    luggage: string | null;
    /** Precio de venta Camino Sacro, por bicicleta y por toda la ruta. 0 = tarifa sin cargar. */
    priceCs: number;
    /** Días de alquiler que cubre esa tarifa. */
    days: number | null;
  }>;
  /**
   * Bicicletas ya contratadas en esta cotización (líneas `type='bike'`). Van al resumen de
   * inversión, sumadas al total igual que los opcionales, y disparan la nota de la fianza y
   * la política de cancelación propia del alquiler.
   * `categoryLabel`/`name` pueden venir en null si la bici salió del catálogo: ahí manda
   * `description`, que es el texto congelado en la línea al cotizar.
   */
  selectedBikes?: Array<{
    description: string;
    categoryLabel: string | null;
    name: string | null;
    days: number | null;
    quantity: number;
    unit_price: number;
    total: number;
    bikeId?: string | null;
  }>;
  /**
   * La ruta es en bici. Enciende el bloque del alquiler aunque no haya ni una tarifa
   * cargada ni una bici contratada: en una ruta en bici, que el documento no mencione la
   * bicicleta es el peor de los resultados posibles.
   */
  esRutaBici?: boolean;
  /** Base = ruta + alojamiento (sin opcionales). Si no se pasa, se asume = total_eur */
  baseEur?: number;
  /** Suplemento de temporada aplicado (alta o Semana Santa). Aparece como línea propia en el resumen. */
  seasonSupplement?: { kind: "regular" | "high_season" | "easter"; total: number; perPerson: number; /** "Mayo · Agosto · Septiembre" — los meses cambian por año. */ meses?: string };
  /**
   * Desglose de habitaciones para grupos con reparto mixto (cotizador web:
   * pares en doble + el impar en individual). Si viene, el resumen de inversión
   * pinta una línea por tipo de habitación en vez de la línea única por persona.
   * Tarifas por persona en EUR.
   */
  roomBreakdown?: {
    tipo: "pension" | "hotel";
    dobles: number;
    individuales: number;
    tarifa_doble: number;
    tarifa_single: number;
    /** Personas en cama extra dentro de una doble (3ª persona, −10 % sobre la doble). */
    cama_extra?: number;
    tarifa_cama_extra?: number;
  } | null;
  /**
   * Reparto de habitaciones tecleado a mano (dobles + triples + cuádruples, cada una con su
   * precio). Es el caso del grupo que llega repartido y no cabe en el reparto automático.
   * Si viene, el resumen de inversión pinta una línea por habitación y sustituye tanto a la
   * línea única como al desglose mixto de `roomBreakdown`.
   * `pricePerPerson` es el precio de venta SIN suplemento de temporada, que va en su
   * propia línea del resumen.
   */
  customRooms?: Array<{
    label: string;
    habitaciones: number;
    personas: number;
    pricePerPerson: number;
  }>;
  /**
   * Extras contratados que personalizan el itinerario: noches extra en Santiago y tours.
   * Extienden el itinerario, el conteo de días/noches y el rango de fechas del PDF.
   */
  itineraryExtras?: {
    extraNights: number;
    extraNightTipo: "pension" | "hotel";
    tours: string[];
  } | null;
  /**
   * Lo que se pactó DISTINTO con este cliente. Ausente = el texto de siempre, palabra
   * por palabra. Ver `CondicionesCotizacion` y la migración 0042.
   */
  condiciones?: CondicionesCotizacion | null;
};

/**
 * Condiciones particulares de UNA cotización.
 *
 * La cotización entra al contrato como Anexo No. 1, así que las dos tienen que decir lo
 * mismo. Cuando no lo dicen, el cliente lo nota: CS-2026-080 (Colegiatura, sep-2026)
 * devolvió el contrato sin firmar pidiendo unificar cancelación, modificaciones y plazos
 * de pago. Cada campo reemplaza un bloque del texto estándar; lo que no se nombra sigue
 * intacto. Ver el gemelo `CondicionesParticulares` en `@/lib/contracts/template`.
 */
export type CondicionesCotizacion = {
  /**
   * Itinerario realmente reservado, cuando no es el del catálogo de la ruta.
   *
   * El catálogo describe la ruta genérica; lo que el operador confirma para un grupo
   * concreto puede variar de pueblo (el Costero desde Baiona duerme en Redondela en el
   * catálogo, y este grupo duerme en Arcade). Sin esto, la cotización promete un pueblo
   * y la reserva es en otro — que es lo que Colegiatura pidió aclarar.
   */
  etapas?: Array<{
    day: number;
    from_place: string | null;
    to_place: string | null;
    km: number | null;
    accommodation: string | null;
  }>;
  /** Reemplaza la lista de "Incluye". Ausente = la estándar según número de noches. */
  incluido?: string[];
  /** Reemplaza la lista de "No incluye". */
  no_incluido?: string[];
  /** Reemplaza el párrafo de validez del presupuesto. */
  validez?: string;
  /** Reemplaza la nota de "los servicios opcionales no se incluyen por defecto". */
  opcionales_nota?: string;
  /** Reemplaza el párrafo de "Para confirmar el viaje es necesario abonar el 30%…". */
  confirmacion_pago?: string;
  /** Reemplaza el párrafo del cargo por modificación de la reserva. */
  modificaciones?: string;
  /**
   * Reemplaza la sección "Plazos de pago según antelación de reserva" completa. Lista
   * vacía = la sección no se imprime, que es lo correcto cuando el plan ya está pagado
   * y esos escalones solo confundirían.
   */
  plazos_pago?: { titulo?: string; items: { subtitulo?: string; texto: string }[] };
  /**
   * Rótulo bajo cada opcional ya contratado en el resumen de inversión. Ausente =
   * "Servicio opcional", que para algo que YA está dentro del total se lee como si no
   * lo estuviera — es justo lo que preguntó Colegiatura sobre el traslado de 612 €.
   */
  opcional_rotulo?: string;
  /**
   * Opcionales propios de esta cotización que no están en el catálogo (p. ej. el vehículo
   * de apoyo de un grupo). Se listan en "Servicios opcionales" y NO suman al total.
   */
  opcionales_extra?: { nombre: string; unidad: string; precio: number; nota?: string; costo_pilgrim?: number }[];
  /**
   * Solo tarifas por persona, sin total de grupo. Para el cliente que pide "cuánto cuesta
   * por persona en doble y en individual" sin saber aún cuántos viajan (Colegiatura 2027):
   * las habitaciones a medida se guardan con una de cada tipo solo para que la base tenga
   * cifra, pero el PDF no muestra cantidades, ni total, ni número de personas. Ausente =
   * el resumen de inversión de siempre. Al confirmar el grupo se quita y se ponen las
   * habitaciones reales.
   */
  solo_precio_por_persona?: boolean;
  /**
   * Nombre a mostrar por tipo de habitación, por slug (`hotel_doble` → "Hotel doble twin").
   * Ausente = la etiqueta estándar de `roomRowLabel`.
   */
  etiquetas_habitacion?: Record<string, string>;
};

// =============== HELPERS ===============
const fmtEur = (n: number) =>
  new Intl.NumberFormat("es-ES", { maximumFractionDigits: 0 }).format(n);

const MES_NUM_TO_ES: Record<number, string> = {
  1: "Enero", 2: "Febrero", 3: "Marzo", 4: "Abril", 5: "Mayo", 6: "Junio",
  7: "Julio", 8: "Agosto", 9: "Septiembre", 10: "Octubre", 11: "Noviembre", 12: "Diciembre",
};

function fechaLargaCustom(d: string | null): string {
  if (!d) return "—";
  const dt = new Date(d + "T00:00:00");
  return `${dt.getDate()} de ${MES_NUM_TO_ES[dt.getMonth() + 1]} ${dt.getFullYear()}`;
}

function fechaCorta(d: string | null): string {
  if (!d) return "";
  const dt = new Date(d + "T00:00:00");
  return `${String(dt.getDate()).padStart(2, "0")}`;
}

const MES_ABBR = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];

// Fecha del día N del itinerario (día 1 = fecha de inicio). Formato corto "28 sep".
function fechaDia(start: string | null, dayOffset: number): string {
  if (!start) return "";
  const d = new Date(start + "T00:00:00");
  d.setDate(d.getDate() + dayOffset);
  return `${d.getDate()} ${MES_ABBR[d.getMonth()]}`;
}

// Suma días a una fecha ISO y devuelve ISO (para el rango de portada con noches extra).
function sumarDiasIso(start: string | null, dias: number): string | null {
  if (!start) return null;
  const d = new Date(start + "T00:00:00");
  d.setDate(d.getDate() + dias);
  return d.toISOString().slice(0, 10);
}

function buildDateLine(start: string | null, end: string | null): string {
  if (!start) return "";
  const ds = new Date(start + "T00:00:00");
  if (!end) {
    return `${ds.getDate()} de ${MES_NUM_TO_ES[ds.getMonth() + 1]} ${ds.getFullYear()}`;
  }
  const de = new Date(end + "T00:00:00");
  if (ds.getMonth() === de.getMonth() && ds.getFullYear() === de.getFullYear()) {
    return `${ds.getDate()} – ${de.getDate()} de ${MES_NUM_TO_ES[ds.getMonth() + 1]} ${ds.getFullYear()}`;
  }
  if (ds.getFullYear() === de.getFullYear()) {
    return `${ds.getDate()} de ${MES_NUM_TO_ES[ds.getMonth() + 1]} – ${de.getDate()} de ${MES_NUM_TO_ES[de.getMonth() + 1]} ${ds.getFullYear()}`;
  }
  return `${fechaLargaCustom(start)} – ${fechaLargaCustom(end)}`;
}

function parseModality(modality: string | null): { tipoAlojamiento: string; habitacion: string; regimen: string; acomodacion: string } {
  const m = (modality || "").toLowerCase();
  let tipoAlojamiento = "Pensión";
  let habitacion = "Doble";
  if (m.includes("hotel")) tipoAlojamiento = "Hotel";
  if (m.includes("single") || m.includes("individual")) habitacion = "Individual";
  if (m.includes("triple")) habitacion = "Triple";
  return {
    tipoAlojamiento,
    habitacion,
    // Grupos a medida con cenas (p. ej. Colegiatura 2027): la modalidad lo dice en texto.
    regimen: m.includes("media pensi") ? "Media pensión" : "Aloj. + Desayuno",
    acomodacion: "Privada",
  };
}

function buildItinerarioStages(
  stages: QuotePDFProps["stages"],
  tipoAlojamiento: string,
  origin: string,
  destination: string,
  startDate: string | null,
  extras: QuotePDFProps["itineraryExtras"],
): Array<{ day: number; fecha: string; etapa: string; alojamiento: string }> {
  if (!stages || stages.length === 0) return [];
  const walking = [...stages]
    .filter((st) => (Number(st.km) || 0) > 0)
    .sort((a, b) => a.day - b.day);
  if (walking.length === 0) return [];

  const firstOrigin = origin || walking[0].from_place || "—";
  const lastDest = destination || walking[walking.length - 1].to_place || "Santiago de Compostela";

  const rows: Array<{ day: number; fecha: string; etapa: string; alojamiento: string }> = [];
  const push = (day: number, etapa: string, alojamiento: string) =>
    rows.push({ day, fecha: fechaDia(startDate, day - 1), etapa, alojamiento });

  push(1, `Llegada a ${firstOrigin}`, `${tipoAlojamiento} ${firstOrigin}`);

  walking.forEach((st, idx) => {
    const km = Number(st.km) || 0;
    const tramo = st.from_place && st.to_place
      ? `${st.from_place} → ${st.to_place}`
      : (st.to_place || st.from_place || "—");
    push(
      idx + 2,
      `${tramo} (${Math.round(km)} km)`,
      st.accommodation || (st.to_place ? `${tipoAlojamiento} ${st.to_place}` : "—"),
    );
  });

  // Noches extra en Santiago: una fila por noche. Los tours contratados ocupan esos días
  // libres; si sobran tours, se agrupan en la última fila libre.
  const extraNights = extras?.extraNights ?? 0;
  const tours = extras?.tours ?? [];
  const extraLabel = extras?.extraNightTipo === "hotel" ? "Hotel" : "Pensión";
  const destCorto = destination || lastDest;
  for (let i = 0; i < extraNights; i++) {
    let etapa: string;
    if (i < extraNights - 1) {
      etapa = tours[i] || `Día libre en ${destCorto}`;
    } else {
      const resto = tours.slice(i);
      etapa = resto.length > 0 ? resto.join(" · ") : `Día libre en ${destCorto}`;
    }
    push(walking.length + 2 + i, etapa, `${extraLabel} ${destCorto}`);
  }

  // Fin de servicios. Si hay tours pero ninguna noche extra (0 días libres), se anexan
  // al texto del Fin para no inventar días de estadía.
  const finDay = walking.length + 2 + extraNights;
  const finEtapa = extraNights === 0 && tours.length > 0
    ? `Fin de servicios en ${lastDest} · ${tours.join(" · ")}`
    : `Fin de servicios en ${lastDest}`;
  push(finDay, finEtapa, "—");

  return rows;
}

export const INCLUIDO_DEFAULT = (n: number) => [
  `${n} noches en acomodación privada con baño privado (doble o individual según opción)`,
  `${n} desayunos incluidos`,
  "Traslado de mochilas entre etapas — máx. 15 kg por persona, exclusivamente en las etapas del itinerario",
  "Credencial del peregrino",
  "Asistencia telefónica 24h durante el Camino",
  "Seguro de viaje — coberturas médicas y de responsabilidad civil",
  "Guía del Camino en PDF y mapas",
  "Guía del peregrino",
];
// `porContratar`: en una ruta en bici sin bicicleta contratada, el alquiler es la ausencia
// más cara de la lista y tiene que estar nombrada acá, no solo en el bloque de más abajo.
// La columna "NO INCLUIDO" es lo que el peregrino revisa cuando compara cotizaciones.
export const NO_INCLUIDO_DEFAULT = (porContratar = false) => [
  ...(porContratar
    ? [`Alquiler de la bicicleta y su fianza de ${FIANZA_POR_BICI_EUR} € — se contrata aparte (ver "Alquiler de bicicletas")`]
    : []),
  "Traslado desde y hasta tu lugar de origen",
  "Traslado hasta el punto de inicio del Camino",
  "Cualquier servicio no especificado en servicios incluidos",
  "Tasas turísticas vigentes — pago directo en el alojamiento según población y categoría",
];

/**
 * Cómo se contrata la bicicleta, en el orden en que le pasa al peregrino. Los datos duros
 * (fianza, plazos, entrega, devolución) son los mismos de CONDICIONES_ALQUILER; acá se
 * cuentan como proceso, no como cláusulas, porque es lo primero que pregunta quien recibe
 * una cotización de una ruta en bici.
 */
const PASOS_ALQUILER = [
  "Nos dices qué gama prefieres y te confirmamos por escrito la disponibilidad y el precio exacto de la bicicleta para tus fechas.",
  "Necesitamos tu estatura para asignar la talla, y que nos digas si quieres casco (por higiene no va incluido: se compra nuevo a estrenar y viaja con la bici) y si prefieres pedales de cala en vez de los de plataforma.",
  "El alquiler se confirma con un mínimo de 5 días laborables de antelación (10 si el Camino empieza en Francia) y se paga junto con el viaje.",
  `Aparte del precio va una fianza de ${FIANZA_POR_BICI_EUR} € por bicicleta, reembolsable: se abona al menos 30 días antes de la salida y se devuelve en un máximo de 20 días tras la entrega, revisado el estado de la bici.`,
  "Te enviamos la bicicleta al primer alojamiento de tu Camino, con unas 48 horas de antelación. Llega montada; solo hay que ajustar manillar y sillín.",
  "La devuelves en Santiago de Compostela, en el punto que indica tu documentación de viaje. Terminar en otra población tiene suplemento por entrega fuera de plaza.",
];

const CAT_TITLE: Record<string, string> = {
  seguro: "SEGUROS",
  noche_extra: "ALOJAMIENTO EXTRA EN SANTIAGO",
  meal: "COMIDAS",
  transfer: "TRASLADOS PRIVADOS (PRECIO POR VEHÍCULO)",
  tour: "TOURS Y EXPERIENCIAS",
  gift: "RECUERDOS Y EXPERIENCIAS GASTRONÓMICAS",
};
const CAT_ORDER = ["seguro", "noche_extra", "meal", "transfer", "tour", "gift"];

// =============== COMPONENT ===============
export function QuotePDF({ quote, route, stages, optionals, trm, generatedAt = new Date(), coverImage, seasonNote, priceNote, priceBlocks, selectedOptionals, bikeFleet, selectedBikes, esRutaBici, baseEur, seasonSupplement, roomBreakdown, customRooms, itineraryExtras, condiciones }: QuotePDFProps) {
  /** Lo pactado distinto con este cliente. Vacío = el texto de siempre. */
  const cond = condiciones ?? {};
  const total = Number(quote.total_eur) || 0;
  const base = Number(baseEur) || total;
  const people = quote.people || 1;
  const perPerson = base / Math.max(1, people); // unitario de la ruta sin opcionales
  const modInfo = parseModality(quote.modality);
  const optionalsLines = selectedOptionals || [];
  const optionalsSum = optionalsLines.reduce((s, l) => s + (Number(l.total) || 0), 0);

  // Bicis: la flota que se ofrece y las que ya se contrataron.
  const fleet = bikeFleet || [];
  const bikeLines = selectedBikes || [];
  const bikesSum = bikeLines.reduce((s, l) => s + (Number(l.total) || 0), 0);
  // Unidades de bici = fianzas. La fianza es POR BICICLETA, no por línea ni por persona.
  const bikeUnits = bikeLines.reduce((s, l) => s + (Number(l.quantity) || 0), 0);
  const fianzaTotal = bikeUnits * FIANZA_POR_BICI_EUR;
  const chosenBikeIds = new Set(bikeLines.map((l) => l.bikeId).filter(Boolean) as string[]);
  // Cualquier rastro de bici (ruta en bici, flota ofrecida o bici contratada) enciende el
  // bloque del alquiler y sus condiciones en la última página: quien todavía está eligiendo
  // también necesita conocerlas antes de decidir, porque la cancelación del alquiler no la
  // cubre el seguro de anulación.
  const conBici = Boolean(esRutaBici) || fleet.length > 0 || bikeLines.length > 0;
  // Sin bici contratada, el alquiler NO está en el total: hay que decirlo con todas las
  // letras y explicar cómo se contrata. Con bici contratada, ya está sumado en el resumen.
  const biciPorContratar = conBici && bikeLines.length === 0;

  const origin = route?.origin || "";
  const destination = route?.destination || "Santiago de Compostela";
  // Etapas caminadas = filas con km > 0 (excluye filas Llegada/Fin que pudieran estar en DB)
  const stagesCount = (stages || []).filter((s) => (Number(s.km) || 0) > 0).length;
  // El itinerario mostrado tiene N+2 filas (Llegada + N etapas + Fin). DÍAS y NOCHES se calculan
  // desde stagesCount para que el cuadro de stats coincida con la tabla de itinerario del PDF.
  // Las noches extra en Santiago suman a ambos conteos.
  const extraNights = itineraryExtras?.extraNights ?? 0;
  const days = (stagesCount > 0 ? stagesCount + 2 : (route?.days ?? 0)) + extraNights;
  const nights = (stagesCount > 0 ? stagesCount + 1 : (route?.nights ?? 0)) + extraNights;
  const km = route?.km || (stages || []).reduce((a, b) => a + (Number(b.km) || 0), 0);
  const difficulty = route?.difficulty || "Media";
  const modalityKind = (route?.modality === "bici") ? "EN BICI" : "A PIE";

  // El rango de fechas se calcula desde la duración mostrada (con noches extra), no desde
  // la end_date guardada, que no incluye las noches extra. No muta el dato en la BD.
  const displayEndDate = quote.start_date && days > 0
    ? sumarDiasIso(quote.start_date, days - 1)
    : quote.end_date;
  const dateLine = buildDateLine(quote.start_date, displayEndDate);
  const subtituloRuta = "CAMINO DE SANTIAGO";

  // Desglose mixto solo cuando de verdad hay dobles E individuales; con un solo
  // tipo de habitación la línea única de siempre dice exactamente lo mismo.
  const mixto =
    roomBreakdown && roomBreakdown.dobles > 0 && (roomBreakdown.individuales > 0 || (roomBreakdown.cama_extra ?? 0) > 0)
      ? roomBreakdown
      : null;
  const camaExtraMixto = mixto?.cama_extra ?? 0;
  const tipoAlojMixto = mixto?.tipo === "hotel" ? "hotel" : "pensión";
  // Reparto a medida: una línea por habitación. Manda sobre el mixto y sobre la línea única.
  const habsAMedida = (customRooms || []).filter((r) => r.personas > 0);
  // Solo tarifas por persona (ver CondicionesCotizacion): necesita las filas a medida, que
  // son las que traen el precio de cada habitación; sin ellas no hay qué listar.
  const soloPorPersona = cond.solo_precio_por_persona === true && habsAMedida.length > 0;

  const itin = buildItinerarioStages(stages, modInfo.tipoAlojamiento, origin, destination, quote.start_date, itineraryExtras);

  // Optionals agrupados
  const optsByCat = new Map<string, NonNullable<typeof optionals>>();
  for (const o of optionals || []) {
    if (!optsByCat.has(o.category)) optsByCat.set(o.category, []);
    optsByCat.get(o.category)!.push(o);
  }

  const validezTexto = fechaLargaCustom(quote.valid_until);

  return (
    <Document author="Camino Sacro" title={`Cotización ${quote.code}`} subject={quote.route_name || "Camino de Santiago"}>
      {/* ============ COVER ============ */}
      <Page size="A4" style={s.coverPage}>
        {coverImage && <Image src={coverImage as unknown as string} style={s.coverImg} />}
        <View style={s.coverImgTint} />
        <View style={s.coverTopTint} />
        <View style={s.coverGreenBlock} />

        <View style={s.coverTopHeader}>
          <View style={s.hLeft}>
            <Text style={s.coverBrand}>Camino Sacro</Text>
            <Text style={s.coverBrandSub}>Viajes y peregrinaciones al Camino de Santiago</Text>
            <Text style={s.coverBrandLink}>www.caminosacro.com</Text>
          </View>
          <View style={s.coverRight}>
            <Text style={s.coverRespaldo}>RESPALDADO POR</Text>
            <Text style={s.coverRespaldoName}>EL CAMINO CON NATY</Text>
            <Text style={s.coverBrandLink}>www.elcaminoconnaty.com</Text>
          </View>
        </View>

        <View style={s.coverContent}>
          <Text style={s.coverEyebrow}>{`COTIZACIÓN DE VIAJE · ${quote.code}`}</Text>
          <Text style={s.coverSubtitle}>{subtituloRuta}</Text>
          <Text style={s.coverTitle}>{quote.route_name || "Camino de Santiago"}</Text>
          {dateLine ? <Text style={s.coverDate}>{dateLine}</Text> : null}
          <View style={s.coverDivider} />
          <View style={s.coverInfoRow}>
            <View style={s.coverInfoCol}>
              <Text style={s.coverInfoLabel}>PEREGRINO</Text>
              <Text style={s.coverInfoValue}>{quote.client_name || "—"}</Text>
              {quote.client_phone ? <Text style={s.coverInfoSub}>{quote.client_phone}</Text> : null}
            </View>
            <View style={s.coverInfoCol}>
              <Text style={s.coverInfoLabel}>VÁLIDA HASTA</Text>
              <Text style={s.coverInfoValue}>{validezTexto}</Text>
            </View>
          </View>
        </View>
      </Page>

      {/* ============ DETAIL ============ */}
      <Page size="A4" style={s.page}>
        <PageHeader />
        <PageFooter referencia={quote.code} />

        <Text style={s.detailEyebrow}>{subtituloRuta}</Text>
        <Text style={s.detailTitle}>{quote.route_name}</Text>
        <Text style={s.detailSubtitle}>
          {origin && destination ? `${origin} → ${destination}` : (quote.route_name || "")}
          {dateLine ? `  ·  ${dateLine}` : ""}
        </Text>

        {/* Stats grid */}
        <View style={s.statsGrid}>
          <Stat value={String(days || "—")} suffix="días" label={`${nights} NOCHES`} />
          <Stat value={km ? String(Math.round(km)) : "—"} suffix="km" label={modalityKind} />
          <Stat value={String(stagesCount || "—")} label="ETAPAS" />
          <Stat value={difficulty} label="DIFICULTAD" />
        </View>

        <View style={s.badgeRow}>
          <View style={[s.badge, s.badgeMochila]}>
            <Text style={s.badgeMochilaText}>{"✓  TRASLADO MOCHILA"}</Text>
          </View>
        </View>

        {/* Price boxes — dinámicos: 1 o 2 según haya en catálogo. El elegido va en verde. */}
        {priceBlocks && priceBlocks.length > 0 && (
          <View style={[s.priceRow, priceBlocks.length > 2 ? { gap: 6 } : {}]}>
            {/* Bloque único: espaciadores flex a los lados centran la tarjeta al ~60%.
                (Usar width:"%" sobre un hijo flex rompe el layout de react-pdf y corrompe
                los recuadros de stats/info de esta página.) */}
            {priceBlocks.length === 1 && <View style={{ flex: 1 }} />}
            {priceBlocks.map((b, i) => {
              const isDark = b.isSelected;
              // Con 3 o 4 tarjetas (reparto a medida: dobles + triples + cuádruples) el ancho
              // por tarjeta baja de ~250 pt a ~120 pt: sin achicar la tipografía, "PENSIÓN
              // CUÁDRUPLE" y la cifra se parten en dos renglones y la fila queda ilegible.
              const apretado = priceBlocks.length > 2;
              const cardStyle = [
                s.priceCard,
                isDark ? s.priceCardDark : s.priceCardLight,
                ...(apretado ? [{ paddingHorizontal: 5, paddingVertical: 11 }] : []),
                ...(priceBlocks.length === 1 ? [{ flex: 3 }] : []),
              ];
              return (
                <View key={i} style={cardStyle}>
                  <Text style={[s.priceLabel, isDark ? s.priceLabelDark : s.priceLabelLight, ...(apretado ? [{ fontSize: 7, letterSpacing: 0.4 }] : [])]}>{b.label}</Text>
                  <Text style={[s.priceSubLabel, isDark ? s.priceSubLabelDark : s.priceSubLabelLight, ...(apretado ? [{ fontSize: 6.5, marginBottom: 6 }] : [])]}>{b.subLabel}</Text>
                  <View style={s.priceMain}>
                    <Text style={[s.priceNum, isDark ? s.priceNumDark : s.priceNumLight, ...(apretado ? [{ fontSize: 23 }] : [])]}>{fmtEur(b.pricePerPerson)}</Text>
                    <Text style={[s.priceCurr, isDark ? s.priceCurrDark : s.priceCurrLight, ...(apretado ? [{ fontSize: 12 }] : [])]}>€</Text>
                  </View>
                  <Text style={[s.priceFooter, isDark ? s.priceFooterDark : s.priceFooterLight, ...(apretado ? [{ fontSize: 6.5 }] : [])]}>precio por persona</Text>
                </View>
              );
            })}
            {priceBlocks.length === 1 && <View style={{ flex: 1 }} />}
          </View>
        )}

        {priceNote && <Text style={s.seasonNote}>{priceNote}</Text>}

        {seasonNote && (
          <Text style={s.seasonNote}>
            En caso de viajar en {seasonNote.meses || "julio, agosto o septiembre"} se aplica un suplemento de +{seasonNote.high} €/persona. En Semana Santa: +{seasonNote.easter} €/persona.
          </Text>
        )}

        {/* Info row */}
        <View style={s.infoRow}>
          <View style={s.infoCol}><Text style={s.infoLabel}>ALOJAMIENTO</Text><Text style={s.infoValue}>{modInfo.tipoAlojamiento}</Text></View>
          <View style={s.infoCol}><Text style={s.infoLabel}>RÉGIMEN</Text><Text style={s.infoValue}>{modInfo.regimen}</Text></View>
          <View style={s.infoCol}><Text style={s.infoLabel}>ACOMODACIÓN</Text><Text style={s.infoValue}>{modInfo.acomodacion}</Text></View>
          <View style={s.infoCol}><Text style={s.infoLabel}>PERSONAS</Text><Text style={s.infoValue}>{soloPorPersona ? "Por definir" : people}</Text></View>
        </View>

        {/* Itinerario */}
        <Text style={s.h2}>Itinerario</Text>
        {itin.length > 0 ? (
          <>
            <View style={s.itinTableHead}>
              <Text style={[s.itinTH, s.itinTHDay]}>DÍA</Text>
              <Text style={[s.itinTH, s.itinTHFecha]}>FECHA</Text>
              <Text style={[s.itinTH, s.itinTHEtapa]}>ETAPA</Text>
              <Text style={[s.itinTH, s.itinTHAloj]}>ALOJAMIENTO</Text>
            </View>
            {itin.map((row) => (
              <View key={row.day} style={s.itinRow} wrap={false}>
                <Text style={s.itinDay}>{row.day}</Text>
                <Text style={s.itinFecha}>{row.fecha}</Text>
                <Text style={s.itinEtapa}>{row.etapa}</Text>
                <Text style={s.itinAloj}>{row.alojamiento}</Text>
              </View>
            ))}
          </>
        ) : (
          <Text style={s.seasonNote}>Itinerario detallado en preparación. Te lo enviamos confirmado al reservar.</Text>
        )}
        <Text style={[s.seasonNote, { marginTop: 8 }]}>
          <Text style={{ fontFamily: SANS_BOLD, fontStyle: "normal" }}>Nota:</Text> esta cotización es informativa. Las etapas pueden ajustarse al momento de la reserva según la disponibilidad de alojamientos en cada localidad.
        </Text>
      </Page>

      {/* ============ SERVICIOS + RESUMEN + CONDICIONES ============ */}
      <Page size="A4" style={s.page}>
        <PageHeader />
        <PageFooter referencia={quote.code} />

        <Text style={s.h2}>Servicios incluidos y no incluidos</Text>
        <View style={s.servicesRow} wrap={false}>
          <View style={[s.serviceBox, s.serviceBoxIn]}>
            <Text style={[s.serviceTitle, s.serviceTitleIn]}>{`✓ ${nights} INCLUIDO`}</Text>
            {(cond.incluido ?? INCLUIDO_DEFAULT(nights)).map((t, i) => (
              <View key={i} style={s.serviceItem}>
                <Text style={[s.serviceBullet, s.serviceBulletIn]}>•</Text>
                <Text style={s.serviceText}>{t}</Text>
              </View>
            ))}
          </View>
          <View style={[s.serviceBox, s.serviceBoxOut]}>
            <Text style={[s.serviceTitle, s.serviceTitleOut]}>✗ NO INCLUIDO</Text>
            {(cond.no_incluido ?? NO_INCLUIDO_DEFAULT(biciPorContratar)).map((t, i) => (
              <View key={i} style={s.serviceItem}>
                <Text style={[s.serviceBullet, s.serviceBulletOut]}>•</Text>
                <Text style={s.serviceText}>{t}</Text>
              </View>
            ))}
          </View>
        </View>

        {/* Alquiler de bicicletas ANTES de la tabla de opcionales genérica: en una ruta en bici
            es la única decisión que el peregrino tiene que tomar sí o sí, y la que más mueve el
            total. Detrás de seis categorías de seguros, tours y traslados se perdería. Además
            así la nota de cierre de los opcionales ("indícanos cuáles deseas al confirmar")
            queda al final cubriendo también a las bicis. */}
        {conBici && (
          <>
            <Text style={s.h2}>Alquiler de bicicletas</Text>
            <Text style={s.bikeIntro}>
              {bikeLines.length > 0
                ? "El precio es por bicicleta y cubre toda la ruta, con el equipamiento completo: portabultos, alforjas impermeables, kit de herramientas, bomba, cámara de repuesto y candado. La gama que ya contrataste aparece marcada y sumada en el resumen de inversión; el resto de la flota queda como referencia por si prefieres cambiarla antes de confirmar."
                : "El precio es por bicicleta y cubre toda la ruta, con el equipamiento completo: portabultos, alforjas impermeables, kit de herramientas, bomba, cámara de repuesto y candado."}
            </Text>

            {/* El aviso va ANTES de la tabla: primero que quede claro que la bicicleta no
                está en el precio de arriba y cómo se contrata, y después los modelos. Al
                revés, el peregrino lee una tabla de precios y asume que ya los está pagando. */}
            {biciPorContratar && (
              <View style={s.bikeAvisoBox} wrap={false}>
                <Text style={s.bikeAvisoTitle}>LA BICICLETA NO ESTÁ INCLUIDA EN ESTE PRECIO</Text>
                <Text style={s.bikeAvisoLead}>
                  El precio por persona de esta cotización cubre el alojamiento, los desayunos y los servicios del
                  Camino. El alquiler de la bicicleta se contrata aparte y así funciona:
                </Text>
                {PASOS_ALQUILER.map((t, i) => (
                  <View key={i} style={s.bikeNoteItem}>
                    <Text style={s.bikeStepNum}>{`${i + 1}.`}</Text>
                    <Text style={s.bikeNoteText}>{t}</Text>
                  </View>
                ))}
              </View>
            )}

            {fleet.length > 0 && (
            <View style={s.optTable}>
              <View style={s.optHeadRow}>
                <Text style={[s.optHead, { flex: 1 }]}>GAMA Y MODELO</Text>
                <Text style={[s.optHead, { width: 130 }]}>TALLAS · EQUIPAJE</Text>
                <Text style={[s.optHead, { width: 70, textAlign: "right" }]}>PRECIO</Text>
              </View>
              {fleet.map((b) => {
                const elegida = chosenBikeIds.has(b.bikeId);
                return (
                  <View key={b.bikeId} style={s.bikeRow} wrap={false}>
                    <View style={{ flex: 1, paddingRight: 8 }}>
                      <Text style={s.bikeCat}>{b.categoryLabel}</Text>
                      <Text style={s.bikeModel}>{b.tagline ? `${b.name} · ${b.tagline}` : b.name}</Text>
                      {elegida ? <Text style={s.bikeChosen}>✓ GAMA CONTRATADA EN ESTA COTIZACIÓN</Text> : null}
                    </View>
                    <View style={{ width: 130, paddingRight: 8 }}>
                      <Text style={s.bikeSpec}>
                        {b.sizes.length > 0 ? `Tallas ${b.sizes.join(" · ")}` : "Tallas según disponibilidad"}
                        {b.sizesNote ? ` (${b.sizesNote})` : ""}
                      </Text>
                      {b.luggage ? <Text style={s.bikeSpec}>{b.luggage}</Text> : null}
                    </View>
                    <View style={{ width: 70 }}>
                      {b.priceCs > 0 ? (
                        <>
                          <Text style={s.bikePrice}>{fmtEur(b.priceCs)} €</Text>
                          <Text style={s.bikeDays}>{b.days && b.days > 0 ? `${b.days} días de alquiler` : "por bicicleta"}</Text>
                        </>
                      ) : (
                        // Tarifa del año de salida sin cargar: se dice, no se rellena con la
                        // del año anterior. El precio se lo confirma el asesor por escrito.
                        <Text style={s.bikePriceTBD}>Por confirmar{"\n"}para tus fechas</Text>
                      )}
                    </View>
                  </View>
                );
              })}
            </View>
            )}

            {/* Estas cinco condiciones no son decorativas: la fianza es plata que el peregrino
                tiene que anticipar, y talla/casco/pedales cambian lo que recibe. Los textos
                salen de CONDICIONES_ALQUILER (dossier de Pilgrim), no se reescriben acá. */}
            {/* `wrap={false}`: sin esto la caja se parte al final de la página y el resto cae
                en la siguiente sin el título y con el fondo gris cortado, flotando encima de
                "Servicios opcionales". Prefiero un hueco al pie antes que una caja rota. */}
            <View style={s.bikeNoteBox} wrap={false}>
              <Text style={s.bikeNoteTitle}>CONDICIONES DEL ALQUILER</Text>
              {(biciPorContratar
                // Con los pasos del alquiler arriba, fianza/casco/talla/pedales ya están
                // contados ahí: repetirlos acá alarga la página y le quita peso a lo que
                // todavía no se dijo (qué se garantiza exactamente y qué seguro trae).
                ? [CONDICIONES_ALQUILER.modelo, CONDICIONES_ALQUILER.seguro]
                : [
                    CONDICIONES_ALQUILER.fianza,
                    CONDICIONES_ALQUILER.casco,
                    CONDICIONES_ALQUILER.talla,
                    CONDICIONES_ALQUILER.modelo,
                    CONDICIONES_ALQUILER.pedales,
                  ]
              ).map((t, i) => (
                <View key={i} style={s.bikeNoteItem}>
                  <Text style={s.bikeNoteBullet}>•</Text>
                  <Text style={s.bikeNoteText}>{t}</Text>
                </View>
              ))}
            </View>
          </>
        )}

        {(optionals && optionals.length > 0) && (
          <>
            <Text style={s.h2}>Servicios opcionales</Text>
            <View style={s.optTable}>
              <View style={s.optHeadRow}>
                <Text style={[s.optHead, { flex: 1 }]}>SERVICIO</Text>
                <Text style={[s.optHead, { width: 100 }]}>UNIDAD</Text>
                <Text style={[s.optHead, { width: 60, textAlign: "right" }]}>PRECIO</Text>
              </View>
              {(cond.opcionales_extra?.length ?? 0) > 0 && (
                <View wrap={false}>
                  <View style={s.optGroupRow}>
                    <Text style={s.optGroupTitle}>SERVICIOS PARA ESTE GRUPO</Text>
                  </View>
                  {cond.opcionales_extra!.map((it, idx) => (
                    <View key={`extra-${idx}`} style={s.optRow}>
                      {it.nota ? (
                        <View style={{ flex: 1, paddingRight: 8 }}>
                          {/* Sin s.optName: su flex 1 en una columna aplasta el alto y las
                              dos líneas se montan una sobre otra. */}
                          <Text style={{ fontFamily: SANS_BOLD, fontSize: 8.5 }}>{it.nombre}</Text>
                          <Text style={{ fontFamily: SANS, fontSize: 7.5, color: C.sec, marginTop: 2, lineHeight: 1.35 }}>{it.nota}</Text>
                        </View>
                      ) : (
                        <Text style={s.optName}>{it.nombre}</Text>
                      )}
                      <Text style={s.optUnit}>{it.unidad}</Text>
                      <Text style={s.optPrice}>{fmtEur(Number(it.precio) || 0)} €</Text>
                    </View>
                  ))}
                </View>
              )}
              {CAT_ORDER.map((cat) => {
                const items = optsByCat.get(cat);
                if (!items || items.length === 0) return null;
                return (
                  <View key={cat} wrap={false}>
                    <View style={s.optGroupRow}>
                      <Text style={s.optGroupTitle}>{CAT_TITLE[cat] || cat.toUpperCase()}</Text>
                    </View>
                    {items.map((it, idx) => (
                      <View key={idx} style={s.optRow}>
                        <Text style={s.optName}>{it.name}</Text>
                        <Text style={s.optUnit}>{it.unit}</Text>
                        <Text style={s.optPrice}>{fmtEur(Number(it.price_cs) || 0)} €</Text>
                      </View>
                    ))}
                  </View>
                );
              })}
            </View>
            <Text style={s.resumenNote}>Los servicios opcionales no están incluidos por defecto. Indícanos cuáles deseas al confirmar el viaje.</Text>
          </>
        )}

        {/* Resumen de inversión */}
        <Text style={s.h2}>Resumen de inversión</Text>
        {soloPorPersona ? (
          <View style={s.resumenBox}>
            <View style={s.resumenTable}>
              <View style={s.resumenHeadRow}>
                <Text style={[s.resumenHead, s.resumenConcept]}>Tipo de habitación</Text>
                <Text style={[s.resumenHead, { width: 110, textAlign: "right" }]}>Precio por persona</Text>
              </View>
              {habsAMedida.map((h, i) => (
                <View key={i} style={s.resumenLine}>
                  <View style={s.resumenLineConcept}>
                    <Text style={s.resumenLineConceptName}>{h.label}</Text>
                    <Text style={s.resumenLineConceptSub}>{quote.route_name} · {modInfo.regimen}</Text>
                  </View>
                  <Text style={[s.resumenLineCell, { width: 110, textAlign: "right", fontFamily: SANS_BOLD }]}>
                    {fmtEur(h.pricePerPerson + (seasonSupplement && seasonSupplement.kind !== "regular" ? seasonSupplement.perPerson : 0))} €
                  </Text>
                </View>
              ))}
            </View>
            <Text style={s.resumenNote}>
              Precios por persona. El valor total se calcula al confirmar el número de viajeros y el reparto de habitaciones. Los servicios opcionales no están incluidos.
            </Text>
          </View>
        ) : (
        <View style={s.resumenBox}>
          <View style={s.resumenTable}>
            <View style={s.resumenHeadRow}>
              <Text style={[s.resumenHead, s.resumenConcept]}>Concepto</Text>
              <Text style={[s.resumenHead, s.resumenUnit]}>Precio unit.</Text>
              <Text style={[s.resumenHead, s.resumenPpl]}>Cant.</Text>
              <Text style={[s.resumenHead, s.resumenTotal]}>Total</Text>
            </View>
            {habsAMedida.length > 0 ? (
              <>
                {/* Reparto a medida: una línea por habitación, con su precio por persona.
                    La primera lleva el nombre de la ruta; las demás, el de la habitación,
                    para que la columna de concepto no repita la ruta cuatro veces. */}
                {habsAMedida.map((h, i) => (
                  <View key={i} style={s.resumenLine}>
                    <View style={s.resumenLineConcept}>
                      <Text style={s.resumenLineConceptName}>{i === 0 ? quote.route_name : h.label}</Text>
                      <Text style={s.resumenLineConceptSub}>
                        {h.habitaciones} hab. {h.label.toLowerCase()} ({h.personas} {h.personas === 1 ? "persona" : "personas"}) · {modInfo.regimen}
                      </Text>
                    </View>
                    <Text style={[s.resumenLineCell, s.resumenUnit]}>{fmtEur(h.pricePerPerson)} €</Text>
                    <Text style={[s.resumenLineCell, s.resumenPpl]}>×{h.personas}</Text>
                    <Text style={[s.resumenLineCell, s.resumenTotal, { fontFamily: SANS_BOLD }]}>
                      {fmtEur(h.personas * h.pricePerPerson)} €
                    </Text>
                  </View>
                ))}
              </>
            ) : mixto ? (
              <>
                {/* Reparto mixto (cotizador web): una línea por tipo de habitación. */}
                <View style={s.resumenLine}>
                  <View style={s.resumenLineConcept}>
                    <Text style={s.resumenLineConceptName}>{quote.route_name}</Text>
                    <Text style={s.resumenLineConceptSub}>
                      {mixto.dobles} hab. {mixto.dobles === 1 ? "doble" : "dobles"} {tipoAlojMixto} ({mixto.dobles * 2} personas) · {modInfo.regimen}
                    </Text>
                  </View>
                  <Text style={[s.resumenLineCell, s.resumenUnit]}>{fmtEur(mixto.tarifa_doble)} €</Text>
                  <Text style={[s.resumenLineCell, s.resumenPpl]}>×{mixto.dobles * 2}</Text>
                  <Text style={[s.resumenLineCell, s.resumenTotal, { fontFamily: SANS_BOLD }]}>{fmtEur(mixto.dobles * 2 * mixto.tarifa_doble)} €</Text>
                </View>
                {camaExtraMixto > 0 && (
                <View style={s.resumenLine}>
                  <View style={s.resumenLineConcept}>
                    <Text style={s.resumenLineConceptName}>3ª persona en cama extra</Text>
                    <Text style={s.resumenLineConceptSub}>
                      En habitación doble {tipoAlojMixto} · 10 % de descuento sobre la doble · {modInfo.regimen}
                    </Text>
                  </View>
                  <Text style={[s.resumenLineCell, s.resumenUnit]}>{fmtEur(mixto.tarifa_cama_extra ?? 0)} €</Text>
                  <Text style={[s.resumenLineCell, s.resumenPpl]}>×{camaExtraMixto}</Text>
                  <Text style={[s.resumenLineCell, s.resumenTotal, { fontFamily: SANS_BOLD }]}>{fmtEur(camaExtraMixto * (mixto.tarifa_cama_extra ?? 0))} €</Text>
                </View>
                )}
                {mixto.individuales > 0 && (
                <View style={s.resumenLine}>
                  <View style={s.resumenLineConcept}>
                    <Text style={s.resumenLineConceptName}>Habitación individual</Text>
                    <Text style={s.resumenLineConceptSub}>
                      {mixto.individuales} hab. individual {tipoAlojMixto} · {modInfo.regimen}
                    </Text>
                  </View>
                  <Text style={[s.resumenLineCell, s.resumenUnit]}>{fmtEur(mixto.tarifa_single)} €</Text>
                  <Text style={[s.resumenLineCell, s.resumenPpl]}>×{mixto.individuales}</Text>
                  <Text style={[s.resumenLineCell, s.resumenTotal, { fontFamily: SANS_BOLD }]}>{fmtEur(mixto.individuales * mixto.tarifa_single)} €</Text>
                </View>
                )}
              </>
            ) : (
              <View style={s.resumenLine}>
                <View style={s.resumenLineConcept}>
                  <Text style={s.resumenLineConceptName}>{quote.route_name}</Text>
                  <Text style={s.resumenLineConceptSub}>
                    Hab. {modInfo.habitacion.toLowerCase()} {modInfo.tipoAlojamiento.toLowerCase()} · {modInfo.regimen}
                  </Text>
                </View>
                <Text style={[s.resumenLineCell, s.resumenUnit]}>{fmtEur(perPerson)} €</Text>
                <Text style={[s.resumenLineCell, s.resumenPpl]}>×{people}</Text>
                <Text style={[s.resumenLineCell, s.resumenTotal, { fontFamily: SANS_BOLD }]}>{fmtEur(base)} €</Text>
              </View>
            )}
            {seasonSupplement && seasonSupplement.kind !== "regular" && seasonSupplement.total > 0 && (
              <View style={s.resumenLine}>
                <View style={s.resumenLineConcept}>
                  <Text style={s.resumenLineConceptName}>
                    {seasonSupplement.kind === "easter" ? "Suplemento Semana Santa" : "Suplemento temporada alta"}
                  </Text>
                  <Text style={s.resumenLineConceptSub}>
                    {seasonSupplement.kind === "easter" ? "Domingo de Ramos a Lunes de Pascua" : (seasonSupplement.meses || "Julio · Agosto · Septiembre")}
                  </Text>
                </View>
                <Text style={[s.resumenLineCell, s.resumenUnit]}>{fmtEur(seasonSupplement.perPerson)} €</Text>
                <Text style={[s.resumenLineCell, s.resumenPpl]}>×{people}</Text>
                <Text style={[s.resumenLineCell, s.resumenTotal, { fontFamily: SANS_BOLD }]}>{fmtEur(seasonSupplement.total)} €</Text>
              </View>
            )}
            {/* Bicis antes que los opcionales: es el servicio grande de una ruta en bici, no un
                extra menor. El subtítulo dice "Bicicleta seleccionada" y no "Servicio opcional"
                para que quede claro que ESA es la que se contrató y ya está dentro del total. */}
            {bikeLines.map((l, i) => (
              <View key={`bike-${i}`} style={s.resumenLine}>
                <View style={s.resumenLineConcept}>
                  <Text style={s.resumenLineConceptName}>
                    {l.categoryLabel ? `${l.categoryLabel} — ${l.name || ""}`.replace(/ — $/, "") : l.description}
                  </Text>
                  <Text style={s.resumenLineConceptSub}>
                    Bicicleta seleccionada{l.days && l.days > 0 ? ` · ${l.days} días de alquiler` : ""} · equipamiento incluido
                  </Text>
                </View>
                <Text style={[s.resumenLineCell, s.resumenUnit]}>{fmtEur(Number(l.unit_price) || 0)} €</Text>
                <Text style={[s.resumenLineCell, s.resumenPpl]}>×{Number(l.quantity) || 1}</Text>
                <Text style={[s.resumenLineCell, s.resumenTotal, { fontFamily: SANS_BOLD }]}>{fmtEur(Number(l.total) || 0)} €</Text>
              </View>
            ))}
            {optionalsLines.map((l, i) => (
              <View key={i} style={s.resumenLine}>
                <View style={s.resumenLineConcept}>
                  <Text style={s.resumenLineConceptName}>{l.description}</Text>
                  <Text style={s.resumenLineConceptSub}>{cond.opcional_rotulo ?? "Servicio opcional"}</Text>
                </View>
                <Text style={[s.resumenLineCell, s.resumenUnit]}>{fmtEur(Number(l.unit_price) || 0)} €</Text>
                <Text style={[s.resumenLineCell, s.resumenPpl]}>×{Number(l.quantity) || 1}</Text>
                <Text style={[s.resumenLineCell, s.resumenTotal, { fontFamily: SANS_BOLD }]}>{fmtEur(Number(l.total) || 0)} €</Text>
              </View>
            ))}
          </View>
          <View style={s.resumenTotalBlock}>
            <Text style={s.resumenTotalLabel}>Total cotización</Text>
            <View style={{ flexDirection: "row", alignItems: "baseline" }}>
              <Text style={s.resumenTotalNum}>{fmtEur(total)}</Text>
              <Text style={s.resumenTotalCurr}> €</Text>
            </View>
          </View>
          {/* La nota enumera lo que se agregó al total. Con bicis y opcionales a la vez se
              listan los dos conceptos ("Total incluye 2 bicicletas por X € y 3 servicios
              opcionales por Y €") en vez de mentir contando solo los opcionales. */}
          {bikeLines.length === 0 && optionalsLines.length === 0 ? (
            <Text style={s.resumenNote}>Los servicios opcionales no están incluidos. Indícanos cuáles deseas al confirmar.</Text>
          ) : (
            <Text style={s.resumenNote}>
              Total incluye {[
                bikeUnits > 0 ? `${bikeUnits} ${bikeUnits === 1 ? "bicicleta" : "bicicletas"} de alquiler por ${fmtEur(bikesSum)} €` : null,
                optionalsLines.length > 0 ? `${optionalsLines.length} ${optionalsLines.length === 1 ? "servicio opcional" : "servicios opcionales"} por ${fmtEur(optionalsSum)} €` : null,
              ].filter(Boolean).join(" y ")}.
            </Text>
          )}
        </View>
        )}

        {/* La fianza va FUERA del recuadro del total y con fondo ámbar: es plata que el
            peregrino tiene que anticipar pero que NO es parte del precio del viaje. Meterla
            dentro del total sería cobrarle de más; no avisarla sería una sorpresa en la salida. */}
        {bikeUnits > 0 && (
          <View style={s.fianzaBox} wrap={false}>
            <Text style={s.fianzaTitle}>
              Fianza del alquiler: {bikeUnits} × {fmtEur(FIANZA_POR_BICI_EUR)} € = {fmtEur(fianzaTotal)} € — adicional al total y reembolsable
            </Text>
            <Text style={s.fianzaText}>{CONDICIONES_ALQUILER.fianza}</Text>
          </View>
        )}

        {/* Condiciones */}
        <Text style={s.condTitle}>Condiciones generales</Text>
        <Text style={s.condText}>La reserva y contratación de cualquiera de los viajes ofrecidos por CAMINO SACRO supone la aceptación total de las condiciones generales de contratación.</Text>
        <Text style={s.condText}>{cond.validez ?? "La validez de los presupuestos realizados a los clientes es de 30 días desde la fecha de envío de la cotización, excepto en promociones temporales con fechas de finalización especificadas a través de la propia cotización, email o por vía telefónica, o en aquellas cotizaciones especiales donde se indique lo contrario por cuestiones de disponibilidad de alojamientos o de alguno de los servicios solicitados."}</Text>
        <Text style={s.condText}>{cond.opcionales_nota ?? "Los servicios opcionales no se incluyen por defecto en el precio total indicado, y será el cliente quien deba indicar expresamente los que desea contratar a la hora de confirmar el viaje."}</Text>
        <Text style={s.condText}>Tras haber realizado todas las gestiones necesarias para su ruta, le enviaremos su documentación de viaje por email acompañada de su póliza de seguro de viaje. El período estimado para el envío de su documentación es de 30 días antes de la salida de su viaje. Hasta que haya sido confirmado el 100% del pago de su reserva (en el caso de pago fraccionado, hasta que recibamos el abono del 70% correspondiente a la segunda cuota), no recibirá en su email la documentación de viaje.</Text>
      </Page>

      {/* ============ CONDICIONES (cont) + CTA ============ */}
      <Page size="A4" style={s.page}>
        <PageHeader />
        <PageFooter referencia={quote.code} />

        <Text style={s.condTitle}>Confirmación y gestión de la reserva</Text>
        <Text style={s.condText}>En el momento de planificación del viaje no se gestionan reservas con los alojamientos; quedan sujetos a disponibilidad hasta que se realice el pago inicial.</Text>
        <Text style={s.condText}>{cond.confirmacion_pago ?? "Para confirmar el viaje es necesario abonar el 30% de la reserva (mínimo 150€ por persona — no reembolsables) en un plazo máximo de 7 días desde la confirmación. El importe restante deberá estar abonado 60 días antes de la fecha de inicio."}</Text>
        <Text style={s.condText}>El titular deberá aportar los siguientes documentos de cada integrante del viaje: foto o copia del pasaporte, nombre completo, número de identidad y número de teléfono de contacto.</Text>

        <Text style={s.condTitle}>Modificación de la reserva</Text>
        <Text style={s.condText}>{cond.modificaciones ?? "Cualquier modificación que altere el itinerario o las fechas una vez formalizada la reserva tendrá un coste de 100€ por persona en concepto de gastos de gestión, más la diferencia de precio entre la reserva original y la nueva opción."}</Text>

        <Text style={s.condTitle}>Política de cancelación</Text>
        <Text style={[s.condText, { fontFamily: SANS_BOLD }]}>Con 60 o más días de antelación: reembolso excepto gastos de gestión de 150€ por persona (IVA incluido).</Text>
        <Text style={s.condText}>Sin cobertura de anulación contratada:</Text>
        <Text style={s.condText}>· 5% si la anulación es con más de 16 días de antelación</Text>
        <Text style={s.condText}>· 30% entre 15 y 11 días previos</Text>
        <Text style={s.condText}>· 50% entre 10 y 6 días previos</Text>
        <Text style={s.condText}>· Sin devolución dentro de los 5 días anteriores al inicio</Text>
        <Text style={s.condText}>· Sin devolución por no presentación o abandono durante el viaje</Text>

        {/* El alquiler de bici cancela con SUS plazos y el seguro de anulación no lo cubre.
            Va pegado a la política de cancelación del viaje para que se lea la diferencia, y
            solo cuando hay bici de por medio (ofrecida o contratada). */}
        {conBici && (
          <>
            <Text style={s.condSubtitle}>Cancelación del alquiler de bicicleta</Text>
            <Text style={s.condText}>{CONDICIONES_ALQUILER.cancelacion}</Text>
          </>
        )}

        {/* Con condiciones particulares, esta sección se reemplaza entera: una cotización ya
            pagada no puede seguir anunciando escalones de pago según la antelación, y era
            justo acá donde el texto estándar se contradecía con el párrafo de confirmación
            («el saldo 60 días antes» arriba, «el 70% antes de los 30 días previos» acá). */}
        {(() => {
          const pp = cond.plazos_pago;
          const items = pp?.items ?? [
            { subtitulo: "Más de 30 días antes del inicio:", texto: "30% del importe en un plazo máximo de 7 días desde la confirmación de reserva, y el 70% restante antes de los 30 días previos a la salida del viaje." },
            { subtitulo: "Entre 30 y 11 días de antelación:", texto: "100% del importe en las siguientes 72 horas al envío de la confirmación." },
            { subtitulo: "Entre 10 y 4 días antes del inicio:", texto: "Pago total obligatorio mediante tarjeta de crédito, débito o PayPal en las siguientes 24 horas al envío de la confirmación." },
            { subtitulo: "Reservas con menos de 72 horas:", texto: "Se contemplan como reservas de última hora, sujetas a disponibilidad y a las condiciones estipuladas para este supuesto." },
          ];
          if (items.length === 0) return null;
          return (
            <>
              <Text style={s.condTitle}>{pp?.titulo ?? "Plazos de pago según antelación de reserva"}</Text>
              {/* Plano, sin Fragment: este archivo no importa React y un View de más
                  cambiaría cómo parte la página. */}
              {items.flatMap((it, i) => [
                it.subtitulo ? <Text key={`sub-${i}`} style={s.condSubtitle}>{it.subtitulo}</Text> : null,
                <Text key={`txt-${i}`} style={s.condText}>{it.texto}</Text>,
              ])}
            </>
          );
        })()}

        {/* CTA */}
        <View style={s.ctaBox} wrap={false}>
          <Text style={s.ctaEyebrow}>SIGUIENTE PASO</Text>
          <Text style={s.ctaTitle}>¿Listo para confirmar tu Camino?</Text>
          <Text style={s.ctaText}>Escríbele a Naty directamente — ella confirma disponibilidad y te guía.</Text>
          <View style={s.ctaContacts}>
            <View style={s.ctaContact}>
              <Text style={s.ctaContactLabel}>WHATSAPP</Text>
              <Text style={s.ctaContactValue}>+57 301 431 4296</Text>
            </View>
            <View style={s.ctaContact}>
              <Text style={s.ctaContactLabel}>WEB</Text>
              <Text style={s.ctaContactValue}>caminosacro.com</Text>
            </View>
          </View>
        </View>

        <View style={s.validityWarn} wrap={false}>
          <Text style={s.validityWarnTitle}>Validez de esta cotización: hasta el {validezTexto}</Text>
          <Text style={s.validityWarnText}>Pasada esa fecha los precios pueden cambiar según disponibilidad. Te enviaremos la documentación de viaje y la póliza de seguro aproximadamente 30 días antes de la salida, una vez confirmado el 100% del pago.</Text>
          <Text style={[s.validityWarnText, { marginTop: 4 }]}>La asignación definitiva de alojamientos se entrega aproximadamente 1 mes antes de la fecha de inicio del viaje.</Text>
        </View>

        {/* CTA de cierre: salidas grupales con Naty */}
        <View style={s.ctaAltBox} wrap={false}>
          <Text style={s.ctaAltEyebrow}>OTRA FORMA DE VIVIRLO</Text>
          <Text style={s.ctaAltTitle}>¿Quieres hacerlo en grupo y con guía terapéutica?</Text>
          <Text style={s.ctaAltText}>Naty organiza salidas grupales del Camino de Santiago con acompañamiento terapéutico durante toda la ruta: caminas acompañado, a tu ritmo y con un propósito.</Text>
          <View style={s.ctaContacts}>
            <View style={s.ctaContact}>
              <Text style={s.ctaAltContactLabel}>WEB</Text>
              <Text style={s.ctaAltContactValue}>elcaminoconnaty.com</Text>
            </View>
            <View style={s.ctaContact}>
              <Text style={s.ctaAltContactLabel}>WHATSAPP DE NATY</Text>
              <Text style={s.ctaAltContactValue}>+57 301 431 4296</Text>
            </View>
          </View>
        </View>
      </Page>
    </Document>
  );
}

function Stat({ value, suffix, label }: { value: string; suffix?: string; label: string }) {
  return (
    <View style={s.statBox}>
      <View style={{ flexDirection: "row", alignItems: "baseline" }}>
        <Text style={s.statValue}>{value}</Text>
        {suffix ? <Text style={s.statSuffix}> {suffix}</Text> : null}
      </View>
      <Text style={s.statLabel}>{label}</Text>
    </View>
  );
}
