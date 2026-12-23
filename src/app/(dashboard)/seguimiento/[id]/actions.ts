"use server";

import { documentoFirmable } from "@/lib/seguridad/rutas";
import { COMPROBANTE, SOLO_PDF, leerArchivo, type ArchivoLeido } from "@/lib/seguridad/archivos";
import { exigirEquipo } from "@/lib/seguridad/equipo";
import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { createCommercialClient } from "@/lib/supabase/server";
import { mensajeError } from "@/lib/errors";
import { congelarEntrega } from "@/lib/quotes/entregas";
import { upsertCompany, companyDeFormData } from "@/lib/quotes/company";
import { isQuoteStatus } from "@/lib/quoteStatus";
import { renderAndStoreQuotePdf } from "@/lib/quotes/pdf";
import { rutaComprobantePago, rutaCotizacion, rutaDocumentoPilgrim, rutaRecibo, sinBucket } from "@/lib/storage/paths";
import {
  agregarOpcionalLibre,
  alternarOpcional,
  cambiarCantidadOpcional,
  editarOpcionalLibre,
  eliminarOpcionalLibre,
} from "@/lib/quotes/optionals";
import type { OpcionalLibre } from "@/lib/quotes/opcionalLibre";
import { enviarCorreoCliente } from "@/lib/quotes/clientEmail";
import { enviarCorreoAPilgrim } from "@/lib/quotes/sendPilgrimEmail";
import { getPilgrimSettings } from "@/lib/quotes/pilgrimEmail";
import { buscarHilos, outlookConfigurado } from "@/lib/email/outlook";
import { duplicarCotizacion } from "@/lib/quotes/duplicar";
import { MAX_OPCIONALES_EXTRA, opcionalesExtraDe, type OpcionalExtra } from "@/lib/quotes/opcionalesExtra";
import { esEstadoVenta, registrarVentaMeta } from "@/lib/marketing/ventaMeta";
import { leerNumeroDeCampo } from "@/lib/numeros";
import { diasEntre, esFechaISO, hoyBogota } from "@/lib/fechas";
import { recalcularCotizacion, sincronizarEstadoPorCobro } from "@/lib/quotes/recalcular";
import { cobradoEur } from "@/lib/quotes/estadoCobro";
import { COLUMNAS_EDITOR, huellaCotizacion } from "@/lib/quotes/huella";
import { resolverPagoCliente, esMonedaPago, type MonedaPago } from "@/lib/quotes/pagoCliente";
import {
  etapasCaminadas,
  fechaFinDeItinerario,
  resumenItinerario,
  type EtapaItinerario,
} from "@/lib/quotes/itinerario";

// Borra un archivo de Storage a partir de su ruta "bucket/archivo".
async function removeStoragePath(
  supabase: Awaited<ReturnType<typeof createCommercialClient>>,
  storagePath: string | null | undefined,
) {
  if (!storagePath) return;
  const [bucket, ...rest] = storagePath.split("/");
  const filePath = rest.join("/");
  if (!bucket || !filePath) return;
  await supabase.storage.from(bucket).remove([filePath]).catch(() => {});
}

const num = leerNumeroDeCampo;

/** La fecha del formulario, o hoy en Bogotá (nunca en UTC: de noche ya sería mañana). */
const fechaDePago = (v: FormDataEntryValue | null) => {
  const s = str(v);
  return s && esFechaISO(s) ? s : hoyBogota();
};

const str = (v: FormDataEntryValue | null) => {
  if (v == null) return null;
  const s = String(v).trim();
  return s === "" ? null : s;
};

/**
 * ¿Estos dos valores dicen lo mismo, vengan de donde vengan?
 *
 * Hace falta porque los dos lados llegan en formatos distintos: Postgres devuelve los
 * `numeric` como cadena ("585.00") y las fechas como "2026-10-19", mientras el formulario
 * manda números y cadenas ya normalizados. Sin esto, comparar 585 con "585.00" diría que
 * cambió el precio en cada guardado y no serviría de nada.
 */
function mismoValor(a: unknown, b: unknown): boolean {
  const vacio = (v: unknown) => v == null || v === "";
  if (vacio(a) && vacio(b)) return true;
  if (vacio(a) !== vacio(b)) return false;
  if (typeof a === "object" || typeof b === "object") {
    // `price_blocks` y `rooms_json`: se comparan por contenido con las claves ordenadas,
    // porque el orden en que Postgres devuelve un jsonb no es el que armó el formulario.
    const orden = (v: unknown): unknown => {
      if (Array.isArray(v)) return v.map(orden);
      if (v && typeof v === "object") {
        return Object.fromEntries(
          Object.entries(v as Record<string, unknown>).sort(([x], [y]) => x.localeCompare(y)).map(([k, val]) => [k, orden(val)]),
        );
      }
      return v;
    };
    return JSON.stringify(orden(a)) === JSON.stringify(orden(b));
  }
  const na = Number(a);
  const nb = Number(b);
  if (Number.isFinite(na) && Number.isFinite(nb)) return na === nb;
  return String(a) === String(b);
}

/**
 * Regenera el PDF DESPUÉS de responder.
 *
 * Armar el PDF (react-pdf + subida a Storage) tarda varios segundos, y antes se esperaba
 * dentro de cada guardado: cambiar una fecha o marcar un opcional dejaba la pantalla
 * colgada. Ahora el guardado responde enseguida y el PDF se rehace detrás. Si falla, queda
 * en el log del servidor y el botón «Regenerar PDF» de la tarjeta lo vuelve a intentar.
 */
function regenerarPdfDespues(supabase: Awaited<ReturnType<typeof createCommercialClient>>, quoteId: string) {
  after(async () => {
    try {
      const r = await renderAndStoreQuotePdf(supabase, quoteId);
      if ("error" in r && r.error) console.error(`[pdf] ${quoteId}: ${r.error}`);
    } catch (e) {
      console.error(`[pdf] ${quoteId}:`, e);
    }
  });
}

export async function updateQuote(id: string, formData: FormData) {
  await exigirEquipo();
  const supabase = await createCommercialClient();
  // Cómo está ahora, para saber después si de verdad cambió algo (ver más abajo).
  const { data: antesRaw, error: leerErr } = await supabase
    .from("quotes")
    .select([...COLUMNAS_EDITOR, "pdf_path", "status"].join(","))
    .eq("id", id)
    .maybeSingle();
  if (leerErr) return { error: mensajeError(leerErr) };
  if (!antesRaw) return { error: "Esa cotización ya no existe." };
  const antes = antesRaw as unknown as Record<string, unknown>;

  // Alguien cambió la cotización mientras este formulario estaba abierto (ver huella.ts).
  const huella = str(formData.get("huella"));
  if (huella && huella !== huellaCotizacion(antes)) {
    return {
      error:
        "La cotización cambió mientras la editabas (otra persona, u otra tarjeta de esta página). " +
        "No se guardó nada para no pisar ese cambio: recarga la página y vuelve a hacer el tuyo.",
    };
  }

  // Lo que no puede entrar a una cotización con plata detrás.
  const gente = num(formData.get("people"));
  if (gente == null || !Number.isInteger(gente) || gente < 1) return { error: "El número de personas tiene que ser 1 o más." };
  for (const [campo, nombre] of [["total_eur", "La base"], ["cost_base_eur", "El costo Pilgrim"], ["season_supplement_eur", "El suplemento"], ["season_supplement_cost_eur", "El suplemento de Pilgrim"]] as const) {
    const crudo = str(formData.get(campo));
    const v = num(crudo);
    if (crudo && v == null) return { error: `${nombre} no se entiende como número: «${crudo}».` };
    if (v != null && v < 0) return { error: `${nombre} no puede ser negativa.` };
  }
  const inicio = str(formData.get("start_date"));
  const fin = str(formData.get("end_date"));
  for (const f of [inicio, fin, str(formData.get("valid_until"))]) if (f && !esFechaISO(f)) return { error: `La fecha «${f}» no existe.` };
  if (inicio && fin && diasEntre(inicio, fin) < 0) return { error: "La fecha de fin es anterior a la de salida." };

  // El estado solo se escribe si la persona lo cambió EN este formulario: si un pago lo movió
  // desde otra pestaña, guardar un teléfono no puede devolverlo a como estaba al abrir.
  const estadoElegido = str(formData.get("status"));
  const estadoAlAbrir = str(formData.get("status_previo"));
  if (estadoElegido && !isQuoteStatus(estadoElegido)) return { error: "Estado inválido." };
  const cambiaEstado = !!estadoElegido && estadoElegido !== (estadoAlAbrir ?? antes.status);
  const newBase = num(formData.get("total_eur"));
  const seasonKindRaw = str(formData.get("season_kind"));
  const seasonKind = (seasonKindRaw === "high_season" || seasonKindRaw === "easter") ? seasonKindRaw : "regular";
  // Precios por persona de las tarjetas del PDF (migración 0016). Campo vacío = null =
  // el PDF vuelve a sacarlos del catálogo.
  let priceBlocks: unknown = null;
  const blocksRaw = str(formData.get("price_blocks"));
  if (blocksRaw) {
    try { priceBlocks = JSON.parse(blocksRaw); } catch { priceBlocks = null; }
  }
  // Reparto de habitaciones a medida. Se escribe SOLO si el formulario lo mandó: el editor
  // omite el campo cuando la cotización no está en ese modo, y ahí `rooms_json` tiene que
  // quedar como está (una cotización del cotizador web trae ahí su reparto automático, y
  // pisarlo con null le borraría el desglose mixto del PDF).
  const roomsRaw = formData.get("rooms_json");
  let roomsJson: unknown;
  if (roomsRaw != null) {
    const t = String(roomsRaw).trim();
    if (t === "") roomsJson = null;
    else {
      try { roomsJson = JSON.parse(t); } catch { roomsJson = null; }
    }
  }
  const patch = {
    client_name: str(formData.get("client_name")),
    client_phone: str(formData.get("client_phone")),
    client_email: str(formData.get("client_email")),
    route_name: str(formData.get("route_name")),
    // La ruta del catálogo detrás del nombre. Se escribe SIEMPRE que el editor la mande: sin
    // esto, cambiar la ruta cambiaba solo el nombre y la cotización seguía atada a la ruta
    // vieja por `route_id` —que es por donde la resuelven las bicis, el correo a Pilgrim, la
    // documentación de viaje y el estado que le devuelve BayMax—.
    ...(formData.has("route_id") ? { route_id: str(formData.get("route_id")) } : {}),
    start_date: str(formData.get("start_date")),
    end_date: str(formData.get("end_date")),
    people: gente,
    modality: str(formData.get("modality")),
    base_eur: newBase, // base = ruta + alojamiento (sin suplemento ni opcionales)
    season_supplement_eur: num(formData.get("season_supplement_eur")) ?? 0,
    season_kind: seasonKind,
    // Precio a mano que ya trae el suplemento adentro (migración 0061): el suplemento va en 0.
    season_supplement_included: formData.get("season_supplement_included") === "1",
    // Lado Pilgrim, espejo del lado cliente. `cost_eur` NO se escribe: es derivado.
    cost_base_eur: num(formData.get("cost_base_eur")),
    season_supplement_cost_eur: num(formData.get("season_supplement_cost_eur")) ?? 0,
    ...(cambiaEstado ? { status: estadoElegido } : {}),
    valid_until: str(formData.get("valid_until")),
    notes: str(formData.get("notes")),
    price_blocks: priceBlocks,
    ...(roomsRaw != null ? { rooms_json: roomsJson } : {}),
    // Nota interna de "precio POR PERSONA puesto a mano" (migración 0038). El editor la
    // manda siempre: vacía cuando el precio salió del catálogo.
    manual_price_note: str(formData.get("manual_price_note")),
  };
  const { error } = await supabase.from("quotes").update(patch).eq("id", id);
  if (error) return { error: mensajeError(error) };

  // La empresa contratante va APARTE del `patch` a propósito: ese objeto alimenta la
  // comparación `cambiaElPdf` de más abajo, y la empresa no sale en el PDF comercial.
  // Meterla ahí regeneraría el PDF que el cliente ya tiene en su correo sin motivo.
  let avisoEmpresa: string | null = null;
  if (formData.has("company_legal_name") || formData.has("company_nit")) {
    // El editor sí muestra los datos que ya tiene la empresa, así que acá una casilla
    // vacía es una orden de borrar y se respeta.
    const r = await upsertCompany(supabase, companyDeFormData(formData), { formularioPrecargado: true });
    if (r && "error" in r) {
      avisoEmpresa = r.error;
    } else {
      // Sin datos (`r === null`) la cotización vuelve a ser de persona natural. Se limpia
      // el vínculo pero NO se borra la empresa: puede estar en otras cotizaciones.
      const { error: errEmpresa } = await supabase
        .from("quotes")
        .update({ company_id: r ? r.id : null })
        .eq("id", id);
      if (errEmpresa) avisoEmpresa = mensajeError(errEmpresa);
    }
  }

  // Recalcula total_eur y cost_eur: base + suplemento + opcionales de cada lado.
  const recalculo = await recalcularCotizacion(supabase, id);
  if (cambiaEstado && esEstadoVenta(estadoElegido)) await registrarVentaMeta(supabase, id);

  // El PDF se regenera SOLO si cambió algo que sale en él.
  //
  // Antes se regeneraba en cada guardado, aunque no se hubiera tocado nada (§2.4): abrir un
  // expediente y pulsar Guardar por costumbre pisaba el PDF que el cliente ya tenía en su
  // correo, y con él se quemaba el único rastro que quedaba de la versión anterior. Como el
  // archivo se sobrescribe en la misma ruta de Storage, eso no se puede deshacer.
  //
  // `status` queda fuera de la comparación a propósito: no aparece en el documento. El
  // resto del parche sí, y `pdf_path` vacío fuerza la generación —una cotización sin PDF
  // todavía siempre lo necesita—.
  const cambiaElPdf =
    !antes.pdf_path ||
    (Object.keys(patch) as Array<keyof typeof patch>).some(
      // `manual_price_note` tampoco: es interna y no se dibuja en el documento.
      (k) => k !== "status" && k !== "manual_price_note" && !mismoValor(antes[k], patch[k]),
    );

  if (cambiaElPdf) regenerarPdfDespues(supabase, id);
  revalidatePath(`/seguimiento/${id}`);
  revalidatePath("/seguimiento");
  revalidatePath("/calendario");
  revalidatePath("/finanzas");
  const aviso = [recalculo.error, avisoEmpresa].filter(Boolean).join(" ");
  return aviso ? { ok: true as const, aviso } : { ok: true as const };
}

// Cambio rápido de estado desde el listado (sin entrar a editar).
/**
 * Crea una copia de esta cotización y devuelve a dónde ir.
 *
 * Existe porque volver a cotizarle a alguien lo mismo con dos noches más —o armarle a otro
 * cliente lo que ya se armó una vez— obligaba a rehacer el asistente entero y a re-marcar
 * los opcionales uno por uno. El detalle de qué se copia y qué no está en `duplicar.ts`.
 */
export async function duplicateQuote(id: string) {
  await exigirEquipo();
  const supabase = await createCommercialClient();
  const r = await duplicarCotizacion(supabase, id);
  if (!r.ok) return { error: r.error };
  revalidatePath("/seguimiento");
  revalidatePath("/calendario");
  return { ok: true as const, id: r.id, code: r.code };
}

export async function updateQuoteStatus(id: string, status: string) {
  await exigirEquipo();
  if (!isQuoteStatus(status)) return { error: "Estado inválido" };
  const supabase = await createCommercialClient();
  const { error } = await supabase.from("quotes").update({ status }).eq("id", id);
  if (error) return { error: mensajeError(error) };
  // La venta le vuelve a Meta (Purchase por CAPI) la primera vez que entra a un estado de venta.
  if (esEstadoVenta(status)) await registrarVentaMeta(supabase, id);
  revalidatePath("/seguimiento");
  revalidatePath(`/seguimiento/${id}`);
  revalidatePath("/calendario");
  return { ok: true };
}

/**
 * Borra una cotización por completo (incluye sus PDFs en Storage).
 * Las tablas hijas (quote_lines, client_payments, provider_payments, quote_hotels)
 * se borran solas por ON DELETE CASCADE.
 *
 * **Se niega si hay un contrato firmado o dinero registrado.** Antes no comprobaba nada:
 * borraba igual una venta con contrato firmado, pagos y documentación enviada, tras un
 * «¿seguro?» genérico que no mencionaba ni una cosa ni la otra. Y borrar es rutina —se han
 * emitido 84 códigos y quedan 44 cotizaciones—, así que el accidente era cuestión de
 * tiempo. Lo peor es lo que SÍ sobrevivía: los archivos quedaban sueltos en el
 * almacenamiento (hay dos pasaportes de cotizaciones borradas, `CS-2026-048` y
 * `CS-2026-044`), o sea que se perdía el registro y se conservaba el dato personal,
 * exactamente al revés de lo deseable.
 *
 * Para eso está `cancelada`, que ya existe en los estados: conserva el rastro y saca la
 * venta de en medio. Mientras no haya copia de seguridad, esta guarda es la única red que
 * hay debajo de un error irreversible.
 */
export async function deleteQuote(id: string) {
  await exigirEquipo();
  const supabase = await createCommercialClient();

  const [firmadosR, clienteR, proveedorR] = await Promise.all([
    supabase.from("contracts").select("id").eq("quote_id", id).not("signed_at", "is", null),
    supabase.from("client_payments").select("id").eq("quote_id", id),
    supabase.from("provider_payments").select("id").eq("quote_id", id),
  ]);

  // Si no se pudo comprobar, no se borra: «no hay pagos» y «no pude leer los pagos» no son lo mismo.
  const fallo = firmadosR.error ?? clienteR.error ?? proveedorR.error;
  if (fallo) return { error: "No se pudo comprobar si hay contratos o pagos, así que no se borró nada. Inténtalo de nuevo." };

  const nFirmados = firmadosR.data?.length ?? 0;
  const nPagos = (clienteR.data?.length ?? 0) + (proveedorR.data?.length ?? 0);
  if (nFirmados > 0 || nPagos > 0) {
    // El motivo se dice con las cifras concretas: un "no se puede" a secas invita a buscar
    // la forma de saltárselo, y aquí la alternativa buena es real.
    const partes = [
      nFirmados > 0 ? `${nFirmados} contrato${nFirmados === 1 ? "" : "s"} firmado${nFirmados === 1 ? "" : "s"}` : null,
      nPagos > 0 ? `${nPagos} pago${nPagos === 1 ? "" : "s"} registrado${nPagos === 1 ? "" : "s"}` : null,
    ].filter(Boolean);
    return {
      error:
        `No se puede borrar: esta cotización tiene ${partes.join(" y ")}. ` +
        `Borrarla se llevaría la prueba de la firma y el rastro del dinero, y no hay vuelta atrás. ` +
        `Si la venta se cayó, cámbiale el estado a «Cancelada»: se queda fuera de en medio y el registro se conserva.`,
    };
  }

  // Los archivos se apuntan ANTES (el borrado en cascada se lleva las filas que dicen dónde
  // están) y se quitan DESPUÉS: si el borrado falla, la cotización conserva sus documentos.
  const [q, viajeros, contratos, documentos, dePilgrim, entregas] = await Promise.all([
    supabase.from("quotes").select("pdf_path,hotels_pdf_path").eq("id", id).maybeSingle(),
    supabase.from("quote_travelers").select("passport_path").eq("quote_id", id),
    supabase.from("contracts").select("pdf_path,passport_path").eq("quote_id", id),
    supabase.from("travel_docs").select("doc_pdf_path,insurance_pdf_path,luggage_tag_pdf_path,luggage_tag_original_path").eq("quote_id", id),
    supabase.from("quote_pilgrim_files").select("storage_path").eq("quote_id", id),
    supabase.from("quote_deliveries").select("pdf_path").eq("quote_id", id),
  ]);
  const errorLista = q.error ?? viajeros.error ?? contratos.error ?? documentos.error ?? dePilgrim.error ?? entregas.error;
  if (errorLista) return { error: "No se pudo leer qué documentos tiene, así que no se borró nada. Inténtalo de nuevo." };
  const rutas = [q.data, ...(viajeros.data ?? []), ...(contratos.data ?? []), ...(documentos.data ?? []), ...(dePilgrim.data ?? []), ...(entregas.data ?? [])]
    .flatMap((fila) => Object.values((fila ?? {}) as Record<string, string | null>))
    .filter((r): r is string => !!r);

  const { data: borrada, error } = await supabase.from("quotes").delete().eq("id", id).select("id");
  if (error) return { error: mensajeError(error) };
  if (!borrada?.length) return { error: "Esa cotización ya no existe." };
  for (const r of new Set(rutas)) await removeStoragePath(supabase, r);
  revalidatePath("/seguimiento");
  revalidatePath("/calendario");
  return { ok: true };
}

export async function toggleQuoteOptional(quoteId: string, optionalId: string, on: boolean, peopleHint?: number | null) {
  await exigirEquipo();
  const supabase = await createCommercialClient();
  const r = await alternarOpcional(supabase, quoteId, optionalId, on, peopleHint);
  if (r.error) return { error: r.error };
  // El PDF lleva el resumen con los opcionales y el itinerario (noches extra, tours).
  regenerarPdfDespues(supabase, quoteId);
  revalidatePath(`/seguimiento/${quoteId}`);
  revalidatePath("/seguimiento");
  return { ok: true };
}

/**
 * Servicio opcional a la medida de esta cotización: descripción, cantidad, mi precio y el
 * de Pilgrim. Vive solo acá — no se agrega al catálogo — y suma al total y al costo como
 * cualquier otro opcional. Ver la cabecera del bloque en @/lib/quotes/optionals.
 */
export async function addCustomOptional(quoteId: string, datos: OpcionalLibre) {
  await exigirEquipo();
  const supabase = await createCommercialClient();
  const r = await agregarOpcionalLibre(supabase, quoteId, datos);
  if (r.error) return { error: r.error };
  // El PDF lleva el resumen con los opcionales y el itinerario (noches extra, tours).
  regenerarPdfDespues(supabase, quoteId);
  revalidatePath(`/seguimiento/${quoteId}`);
  revalidatePath("/seguimiento");
  return { ok: true };
}

export async function updateCustomOptional(quoteId: string, lineId: string, datos: OpcionalLibre) {
  await exigirEquipo();
  const supabase = await createCommercialClient();
  const r = await editarOpcionalLibre(supabase, quoteId, lineId, datos);
  if (r.error) return { error: r.error };
  // El PDF lleva el resumen con los opcionales y el itinerario (noches extra, tours).
  regenerarPdfDespues(supabase, quoteId);
  revalidatePath(`/seguimiento/${quoteId}`);
  revalidatePath("/seguimiento");
  return { ok: true };
}

export async function deleteCustomOptional(quoteId: string, lineId: string) {
  await exigirEquipo();
  const supabase = await createCommercialClient();
  const r = await eliminarOpcionalLibre(supabase, quoteId, lineId);
  if (r.error) return { error: r.error };
  // El PDF lleva el resumen con los opcionales y el itinerario (noches extra, tours).
  regenerarPdfDespues(supabase, quoteId);
  revalidatePath(`/seguimiento/${quoteId}`);
  revalidatePath("/seguimiento");
  return { ok: true };
}

export async function updateQuoteLineQuantity(quoteId: string, lineId: string, quantity: number) {
  await exigirEquipo();
  const supabase = await createCommercialClient();
  const r = await cambiarCantidadOpcional(supabase, quoteId, lineId, quantity);
  if (r.error) return { error: r.error };
  // El PDF lleva el resumen con los opcionales y el itinerario (noches extra, tours).
  regenerarPdfDespues(supabase, quoteId);
  revalidatePath(`/seguimiento/${quoteId}`);
  revalidatePath("/seguimiento");
  return { ok: true };
}

// ---------------- COMPROBANTES DE PAGO ----------------
//
// El pantallazo o PDF que soporta un pago: el que nos manda el cliente (client_payments.
// proof_path, 0057) o el de lo que le pagamos a Pilgrim (provider_payments.receipt_path).
// Llega en el mismo formulario del pago, campo "comprobante"; si viene vacío, el que había
// se conserva, y "quitar_comprobante=1" lo borra.

// Por debajo del bodySizeLimit de las server actions (15 MB en next.config.ts).
const COMPROBANTE_MAX_BYTES = 10 * 1024 * 1024;
type Comprobante = ArchivoLeido & { nombre: string };

async function comprobanteDe(formData: FormData): Promise<Comprobante | null | { error: string }> {
  const file = formData.get("comprobante") as File | null;
  if (!file || typeof file === "string" || file.size === 0) return null;
  const r = await leerArchivo(file, COMPROBANTE, COMPROBANTE_MAX_BYTES);
  return r.ok ? { ...r.archivo, nombre: file.name || `comprobante.${r.archivo.ext}` } : { error: `Comprobante: ${r.error}` };
}

/** Sube el comprobante y devuelve su ruta con bucket, lista para guardar en la BD. */
async function subirComprobante(
  supabase: Awaited<ReturnType<typeof createCommercialClient>>,
  quoteId: string,
  de: "pilgrim" | "cliente",
  archivo: Comprobante,
): Promise<{ path: string } | { error: string }> {
  const { data: quote } = await supabase.from("quotes").select("code").eq("id", quoteId).maybeSingle();
  if (!quote) return { error: "Cotización no encontrada." };
  const destino = rutaComprobantePago(quote.code, de, archivo.nombre);
  const { error } = await supabase.storage
    .from("comercial-docs")
    .upload(sinBucket(destino), archivo.buffer, {
      contentType: archivo.mime,
      upsert: false,
    });
  if (error) return { error: mensajeError(error) };
  return { path: destino };
}

function revalidarPago(quoteId: string) {
  revalidatePath(`/seguimiento/${quoteId}`);
  revalidatePath("/seguimiento");
  revalidatePath("/finanzas");
  revalidatePath("/calendario");
}

/** Lo que se le paga a Pilgrim siempre es en euros y siempre es más que cero. */
function importePilgrim(formData: FormData): { eur: number } | { error: string } {
  const eur = num(formData.get("amount_eur"));
  if (eur == null) return { error: "El importe no se entiende como número. Escríbelo así: 1250.50" };
  if (!(eur > 0)) return { error: "El importe del pago tiene que ser mayor que cero." };
  return { eur };
}

export async function addClientPayment(id: string, formData: FormData) {
  await exigirEquipo();
  const supabase = await createCommercialClient();
  const amount = num(formData.get("amount"));
  if (amount == null) return { error: "El importe no se entiende como número. Escríbelo así: 1250.50" };
  const monedaCruda = str(formData.get("currency")) || "EUR";
  const currency: MonedaPago = esMonedaPago(monedaCruda) ? monedaCruda : "EUR";
  const trm = num(formData.get("trm_eur_cop"));
  const account = str(formData.get("account"));

  // Las tres guardas del euro: ver @/lib/quotes/pagoCliente. La misma llamada está en la
  // edición, para que un pago correcto no pueda corromperse al editarlo.
  const cuentas = resolverPagoCliente({ amount, currency, trm, account });
  if (!cuentas.ok) return { error: cuentas.error };
  const amountEur = cuentas.amountEur;

  const file = await comprobanteDe(formData);
  if (file && "error" in file) return { error: file.error };
  let proof_path: string | null = null;
  if (file) {
    const r = await subirComprobante(supabase, id, "cliente", file);
    if ("error" in r) return { error: r.error };
    proof_path = r.path;
  }

  const { error } = await supabase.from("client_payments").insert({
    quote_id: id,
    paid_at: fechaDePago(formData.get("paid_at")),
    amount,
    currency,
    trm_eur_cop: trm,
    amount_eur: amountEur,
    method: str(formData.get("method")),
    account,
    reference: str(formData.get("reference")),
    notes: str(formData.get("notes")),
    // Solo si hay archivo: así, sin la migración 0057, registrar un pago sin soporte sigue andando.
    ...(proof_path ? { proof_path } : {}),
  });
  if (error) {
    await removeStoragePath(supabase, proof_path);
    return { error: mensajeError(error) };
  }
  const estado = await sincronizarEstadoPorCobro(supabase, id);
  revalidarPago(id);
  const aviso = [cuentas.aviso, estado.error].filter(Boolean).join(" ");
  return aviso ? { ok: true as const, aviso } : { ok: true as const };
}

export async function updateClientPayment(quoteId: string, paymentId: string, formData: FormData) {
  await exigirEquipo();
  const supabase = await createCommercialClient();
  const amount = num(formData.get("amount"));
  if (amount == null) return { error: "El importe no se entiende como número. Escríbelo así: 1250.50" };
  const monedaCruda = str(formData.get("currency")) || "EUR";
  const currency: MonedaPago = esMonedaPago(monedaCruda) ? monedaCruda : "EUR";
  const trm = num(formData.get("trm_eur_cop"));
  const account = str(formData.get("account"));

  const cuentas = resolverPagoCliente({ amount, currency, trm, account });
  if (!cuentas.ok) return { error: cuentas.error };
  const amountEur = cuentas.amountEur;

  const file = await comprobanteDe(formData);
  if (file && "error" in file) return { error: file.error };
  const quitar = formData.get("quitar_comprobante") === "1";
  // Si la columna aún no existe (0057 sin correr), esto da null y no pasa nada.
  const { data: antes } = await supabase
    .from("client_payments")
    .select("proof_path")
    .eq("id", paymentId)
    .maybeSingle();
  let proof_path: string | null | undefined = undefined; // undefined = no tocar
  if (file) {
    const r = await subirComprobante(supabase, quoteId, "cliente", file);
    if ("error" in r) return { error: r.error };
    proof_path = r.path;
  } else if (quitar) {
    proof_path = null;
  }

  const { data: filas, error } = await supabase
    .from("client_payments")
    .update({
      paid_at: fechaDePago(formData.get("paid_at")),
      amount,
      currency,
      trm_eur_cop: trm,
      amount_eur: amountEur,
      method: str(formData.get("method")),
      account,
      reference: str(formData.get("reference")),
      notes: str(formData.get("notes")),
      ...(proof_path !== undefined ? { proof_path } : {}),
    })
    .eq("id", paymentId)
    .eq("quote_id", quoteId)
    .select("id");
  if (error || !filas?.length) {
    if (file) await removeStoragePath(supabase, proof_path);
    return { error: error ? mensajeError(error) : "Ese pago ya no existe. Recarga la página." };
  }
  // El anterior se borra solo cuando el renglón ya apunta al nuevo (o a nada).
  if (proof_path !== undefined && antes?.proof_path && antes.proof_path !== proof_path) {
    await removeStoragePath(supabase, antes.proof_path);
  }
  const estado = await sincronizarEstadoPorCobro(supabase, quoteId);
  revalidarPago(quoteId);
  const aviso = [cuentas.aviso, estado.error].filter(Boolean).join(" ");
  return aviso ? { ok: true as const, aviso } : { ok: true as const };
}

export async function deleteClientPayment(quoteId: string, paymentId: string) {
  await exigirEquipo();
  const supabase = await createCommercialClient();
  const { data: pago } = await supabase
    .from("client_payments")
    .select("receipt_path")
    .eq("id", paymentId)
    .maybeSingle();
  // Consulta aparte: si 0057 no se ha corrido, pedir proof_path junto al recibo haría
  // fallar las dos y el recibo quedaría huérfano.
  const { data: soporte } = await supabase
    .from("client_payments")
    .select("proof_path")
    .eq("id", paymentId)
    .maybeSingle();
  const { data: borrado, error } = await supabase.from("client_payments").delete().eq("id", paymentId).eq("quote_id", quoteId).select("id");
  if (error) return { error: mensajeError(error) };
  if (!borrado?.length) return { error: "Ese pago ya no existe. Recarga la página." };
  await removeStoragePath(supabase, pago?.receipt_path);
  await removeStoragePath(supabase, soporte?.proof_path);
  // Borrar un pago también mueve el estado: si se quita el que completaba el total, la venta
  // no puede seguir diciendo «pago completo».
  const estado = await sincronizarEstadoPorCobro(supabase, quoteId);
  revalidarPago(quoteId);
  return estado.error ? { ok: true as const, aviso: estado.error } : { ok: true as const };
}

// Genera (o regenera) el recibo PDF de un pago del cliente y lo deja en Storage.
export async function generateClientReceipt(quoteId: string, paymentId: string) {
  await exigirEquipo();
  const supabase = await createCommercialClient();
  const [{ data: quote }, { data: payments }] = await Promise.all([
    supabase
      .from("quotes")
      .select("code,client_name,client_phone,client_email,route_name,start_date,end_date,people,total_eur")
      .eq("id", quoteId)
      .maybeSingle(),
    supabase
      .from("client_payments")
      .select("id,paid_at,amount,currency,trm_eur_cop,amount_eur,method,account,reference,receipt_number,receipt_path")
      .eq("quote_id", quoteId),
  ]);
  if (!quote) return { error: "Cotización no encontrada" };
  const payment = (payments || []).find((p) => p.id === paymentId);
  if (!payment) return { error: "Pago no encontrado" };

  // Número estable REC-{code}-{n}: se asigna la primera vez y no cambia aunque
  // se borren otros pagos (por eso n sale del máximo ya emitido, no del conteo).
  let receiptNumber = (payment.receipt_number as string | null) ?? null;
  if (!receiptNumber) {
    let maxN = 0;
    for (const p of payments || []) {
      const m = /-(\d+)$/.exec(p.receipt_number || "");
      if (m) maxN = Math.max(maxN, Number(m[1]));
    }
    receiptNumber = `REC-${quote.code}-${maxN + 1}`;
  }

  const cobrado = cobradoEur(payments || []);
  const saldo = (Number(quote.total_eur) || 0) - cobrado;

  const React = await import("react");
  const { renderToBuffer } = await import("@react-pdf/renderer");
  const { ReceiptPDF } = await import("@/lib/receiptPdf");
  const { accountLabel } = await import("@/lib/accounts");
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const element = React.createElement(ReceiptPDF as any, {
    quote: {
      code: quote.code,
      client_name: quote.client_name,
      client_phone: quote.client_phone,
      client_email: quote.client_email,
      route_name: quote.route_name,
      start_date: quote.start_date,
      end_date: quote.end_date,
      people: quote.people,
      total_eur: Number(quote.total_eur) || 0,
    },
    payment: {
      receipt_number: receiptNumber,
      paid_at: payment.paid_at,
      amount: Number(payment.amount) || 0,
      currency: payment.currency || "EUR",
      trm_eur_cop: payment.trm_eur_cop != null ? Number(payment.trm_eur_cop) : null,
      amount_eur: payment.amount_eur != null ? Number(payment.amount_eur) : null,
      method: payment.method,
      account_label: payment.account ? accountLabel(payment.account) : null,
      reference: payment.reference,
    },
    cobradoEur: cobrado,
    saldoEur: saldo,
  });

  let buffer: Buffer;
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    buffer = await renderToBuffer(element as any);
  } catch (e) {
    console.error("[generateClientReceipt] render falló:", e);
    return { error: mensajeError(e as Error, "No se pudo generar el recibo.") };
  }

  const pdfPath = rutaRecibo(receiptNumber, quote.code, quote.client_name, quote.route_name);

  if (payment.receipt_path && payment.receipt_path !== pdfPath) {
    await removeStoragePath(supabase, payment.receipt_path);
  }

  const { error: upErr } = await supabase.storage
    .from("comercial-receipts")
    .upload(sinBucket(pdfPath), buffer, { contentType: "application/pdf", upsert: true, cacheControl: "no-cache" });
  if (upErr) return { error: mensajeError(upErr) };

  const { error: dbErr } = await supabase
    .from("client_payments")
    .update({ receipt_path: pdfPath, receipt_number: receiptNumber })
    .eq("id", paymentId);
  if (dbErr) return { error: mensajeError(dbErr) };

  revalidatePath(`/seguimiento/${quoteId}`);
  return { ok: true };
}

// ---------------- PAGOS A PILGRIM ----------------
//
// Cada pago puede llevar su comprobante en `receipt_path`, columna que existe desde 0001 y
// nunca se había usado. El manejo del archivo es el mismo que en los pagos del cliente:
// ver `comprobanteDe` y `subirComprobante` más arriba.

export async function addProviderPayment(id: string, formData: FormData) {
  await exigirEquipo();
  const supabase = await createCommercialClient();
  const importe = importePilgrim(formData);
  if ("error" in importe) return { error: importe.error };
  const file = await comprobanteDe(formData);
  if (file && "error" in file) return { error: file.error };

  let receipt_path: string | null = null;
  if (file) {
    const r = await subirComprobante(supabase, id, "pilgrim", file);
    if ("error" in r) return { error: r.error };
    receipt_path = r.path;
  }

  const { error } = await supabase.from("provider_payments").insert({
    quote_id: id,
    paid_at: fechaDePago(formData.get("paid_at")),
    amount_eur: importe.eur,
    invoice_number: str(formData.get("invoice_number")),
    account: str(formData.get("account")),
    notes: str(formData.get("notes")),
    receipt_path,
  });
  if (error) {
    // Sin renglón, el archivo sería basura invisible en Storage.
    await removeStoragePath(supabase, receipt_path);
    return { error: mensajeError(error) };
  }
  revalidarPago(id);
  return { ok: true };
}

export async function updateProviderPayment(quoteId: string, paymentId: string, formData: FormData) {
  await exigirEquipo();
  const supabase = await createCommercialClient();
  const importe = importePilgrim(formData);
  if ("error" in importe) return { error: importe.error };
  const file = await comprobanteDe(formData);
  if (file && "error" in file) return { error: file.error };

  const { data: antes } = await supabase
    .from("provider_payments")
    .select("receipt_path")
    .eq("id", paymentId)
    .maybeSingle();

  let receipt_path: string | null = antes?.receipt_path ?? null;
  if (file) {
    const r = await subirComprobante(supabase, quoteId, "pilgrim", file);
    if ("error" in r) return { error: r.error };
    receipt_path = r.path;
  } else if (formData.get("quitar_comprobante") === "1") {
    receipt_path = null;
  }

  const { data: filas, error } = await supabase
    .from("provider_payments")
    .update({
      paid_at: fechaDePago(formData.get("paid_at")),
      amount_eur: importe.eur,
      invoice_number: str(formData.get("invoice_number")),
      account: str(formData.get("account")),
      notes: str(formData.get("notes")),
      receipt_path,
    })
    .eq("id", paymentId)
    .eq("quote_id", quoteId)
    .select("id");
  if (error || !filas?.length) {
    if (file) await removeStoragePath(supabase, receipt_path);
    return { error: error ? mensajeError(error) : "Ese pago ya no existe. Recarga la página." };
  }
  // El anterior se borra solo cuando el renglón ya apunta al nuevo (o a nada).
  if (antes?.receipt_path && antes.receipt_path !== receipt_path) {
    await removeStoragePath(supabase, antes.receipt_path);
  }
  revalidatePath(`/seguimiento/${quoteId}`);
  revalidatePath("/seguimiento");
  revalidatePath("/finanzas");
  return { ok: true };
}

export async function deleteProviderPayment(quoteId: string, paymentId: string) {
  await exigirEquipo();
  const supabase = await createCommercialClient();
  const { data: pago } = await supabase
    .from("provider_payments")
    .select("receipt_path")
    .eq("id", paymentId)
    .maybeSingle();
  const { data: borrado, error } = await supabase.from("provider_payments").delete().eq("id", paymentId).eq("quote_id", quoteId).select("id");
  if (error) return { error: mensajeError(error) };
  if (!borrado?.length) return { error: "Ese pago ya no existe. Recarga la página." };
  await removeStoragePath(supabase, pago?.receipt_path);
  revalidarPago(quoteId);
  return { ok: true };
}

export async function getQuotePdfUrl(quoteId: string) {
  await exigirEquipo();
  const supabase = await createCommercialClient();
  const { data: q } = await supabase.from("quotes").select("pdf_path").eq("id", quoteId).maybeSingle();
  if (!q?.pdf_path) return { url: null };
  const [bucket, ...rest] = q.pdf_path.split("/");
  const filePath = rest.join("/");
  const { data, error } = await supabase.storage.from(bucket).createSignedUrl(filePath, 60 * 10);
  if (error) return { error: mensajeError(error) };
  return { url: data.signedUrl };
}

/**
 * Enlace firmado (10 min) a un archivo de storage. Con `download` el enlace baja el
 * archivo con ese nombre en vez de abrirlo en el navegador.
 */
export async function getSignedUrl(storagePath: string, opts?: { download?: string }) {
  await exigirEquipo();
  if (!storagePath) return { url: null };
  const supabase = await createCommercialClient();
  const doc = documentoFirmable(storagePath);
  if (!doc) return { error: "Ese archivo no se puede abrir desde aquí." };
  const { data, error } = await supabase.storage
    .from(doc.bucket)
    .createSignedUrl(doc.archivo, 60 * 10, opts?.download ? { download: opts.download } : undefined);
  if (error) return { error: mensajeError(error) };
  return { url: data.signedUrl };
}

export async function generateQuotePdf(quoteId: string) {
  await exigirEquipo();
  const supabase = await createCommercialClient();
  const result = await renderAndStoreQuotePdf(supabase, quoteId);
  if (result.ok) revalidatePath(`/seguimiento/${quoteId}`);
  return result;
}

// TTL del enlace del PDF que viaja al correo: Brevo lo descarga al enviar, pero
// se firma a 7 días (igual que el contrato) por si hay reintentos o demoras.

/**
 * Envía la cotización al cliente desde reservas@caminosacro.com con el PDF
 * adjunto, por el webhook n8n → Brevo. El asunto y el cuerpo son los que el
 * equipo ve (y pudo editar) en la tarjeta de correo del CRM.
 *
 * El destinatario SIEMPRE sale de `client_email` en la base: lo que llega del
 * navegador es solo el texto del mensaje.
 */
/**
 * Manda la cotización al cliente.
 *
 * `pruebaEmail` la desvía a otra dirección para ver cómo queda antes de mandarla de
 * verdad. En prueba no se marca el expediente, así que tampoco hay nada que refrescar.
 */
export async function enviarCorreoCotizacion(
  quoteId: string,
  mensaje: { subject: string; body: string; pruebaEmail?: string },
): Promise<{ ok?: true; email?: string; error?: string }> {
  await exigirEquipo();
  const supabase = await createCommercialClient();
  const r = await enviarCorreoCliente(supabase, quoteId, mensaje);
  if (r.ok && !mensaje.pruebaEmail?.trim()) revalidatePath(`/seguimiento/${quoteId}`);
  return r;
}

// ---------------- CORREO A PILGRIM ----------------

/**
 * Le envía a Pilgrim el detalle de la reserva a sus precios, con los pasaportes de
 * los viajeros adjuntos, y le pide el link de pago.
 *
 * `pruebaEmail` desvía el correo a esa dirección: sirve para ensayar el envío (con 1,
 * 2, 3 o 20 viajeros) sin escribirle a Pilgrim. En prueba NO se marca
 * `pilgrim_email_sent_at`, así se puede repetir sin ensuciar el expediente.
 */
export async function enviarCorreoPilgrim(
  quoteId: string,
  mensaje: { subject: string; body: string; pruebaEmail?: string | null },
): Promise<{ ok?: true; email?: string; adjuntos?: number; confirmado?: boolean; enHilo?: boolean; error?: string }> {
  await exigirEquipo();
  const supabase = await createCommercialClient();
  const r = await enviarCorreoAPilgrim(supabase, quoteId, mensaje);
  // En prueba no se marca el expediente, así que tampoco hay nada que revalidar.
  if (r.ok && !mensaje.pruebaEmail?.trim()) revalidatePath(`/seguimiento/${quoteId}`);
  return r;
}

// ---------------- HILO DE CORREO CON PILGRIM (migración 0055) ----------------
//
// El correo de reserva se responde DENTRO del hilo donde se cotizó con Pilgrim, desde el
// buzón reservas@ (Outlook). Aquí se busca ese hilo y se enlaza a la cotización.

/** Los hilos del buzón con Pilgrim, primero los que nombran el código o al cliente. */
export async function buscarHilosPilgrim(quoteId: string) {
  await exigirEquipo();
  const supabase = await createCommercialClient();
  const [{ data: q }, ajustes] = await Promise.all([
    supabase.from("quotes").select("code,client_name").eq("id", quoteId).maybeSingle(),
    getPilgrimSettings(supabase),
  ]);
  if (!q) return { ok: false as const, error: "No encontré la cotización." };
  if (!ajustes.email) return { ok: false as const, error: "Falta el correo de Pilgrim en Configuración." };
  if (!outlookConfigurado()) return { ok: false as const, error: "La conexión con Outlook no está configurada en el servidor." };
  return buscarHilos({ email: ajustes.email, codigo: q.code, cliente: q.client_name });
}

export async function enlazarHiloPilgrim(
  quoteId: string,
  hilo: { threadId: string; messageId: string; subject: string },
) {
  await exigirEquipo();
  if (!hilo.threadId || !hilo.messageId) return { error: "Elige un hilo." };
  const supabase = await createCommercialClient();
  const { error } = await supabase
    .from("quotes")
    .update({
      pilgrim_thread_id: hilo.threadId,
      pilgrim_thread_message_id: hilo.messageId,
      pilgrim_thread_subject: hilo.subject || null,
      pilgrim_thread_linked_at: new Date().toISOString(),
    })
    .eq("id", quoteId);
  if (error) return { error: mensajeError(error) };
  revalidatePath(`/seguimiento/${quoteId}`);
  return { ok: true };
}

export async function desenlazarHiloPilgrim(quoteId: string) {
  await exigirEquipo();
  const supabase = await createCommercialClient();
  const { error } = await supabase
    .from("quotes")
    .update({ pilgrim_thread_id: null, pilgrim_thread_message_id: null, pilgrim_thread_subject: null, pilgrim_thread_linked_at: null })
    .eq("id", quoteId);
  if (error) return { error: mensajeError(error) };
  revalidatePath(`/seguimiento/${quoteId}`);
  return { ok: true };
}

// El listado de hoteles vivía acá: una tabla de texto libre por cotización y un PDF con
// solo esa tabla. Lo reemplazó la documentación de viaje (migración 0030), que arma el
// documento completo leyendo el hotel del catálogo comercial.hotels. Ver
// ./travelDocActions.ts y @/lib/travelDocs/render.ts.
//
// `quotes.hotels_pdf_path` y el bucket comercial-hotels se conservan sin escribirse: los
// PDF ya generados siguen ahí y el borrado de una cotización sigue limpiándolos.

export async function uploadQuotePdf(quoteId: string, formData: FormData) {
  await exigirEquipo();
  const supabase = await createCommercialClient();
  const file = formData.get("file") as File | null;
  const leido = await leerArchivo(file, SOLO_PDF, 20 * 1024 * 1024);
  if (!leido.ok) return { error: leido.error };

  const { data: q } = await supabase
    .from("quotes")
    .select("code, client_name, route_name, pdf_path")
    .eq("id", quoteId)
    .maybeSingle();
  if (!q) return { error: "Cotización no encontrada" };

  const pdfPath = rutaCotizacion(q.code, q.client_name, q.route_name);

  const { buffer } = leido.archivo;
  const { error: upErr } = await supabase.storage
    .from("comercial-quotes")
    .upload(sinBucket(pdfPath), buffer, { contentType: "application/pdf", upsert: true, cacheControl: "no-cache" });
  if (upErr) return { error: mensajeError(upErr) };

  const { error: dbErr } = await supabase.from("quotes").update({ pdf_path: pdfPath }).eq("id", quoteId);
  if (dbErr) return { error: mensajeError(dbErr) };
  // El anterior se borra al final: si algo falla antes, la cotización conserva su PDF.
  if (q.pdf_path && q.pdf_path !== pdfPath) await removeStoragePath(supabase, q.pdf_path);

  revalidatePath(`/seguimiento/${quoteId}`);
  return { ok: true };
}

// ---------------- DOCUMENTOS QUE NOS MANDA PILGRIM ----------------
//
// El archivo del expediente: confirmaciones, facturas, la documentación que arma Pilgrim.
// Es interno — nunca sale al cliente. Lo que sí recibe el cliente vive en travel_docs y se
// maneja desde ./travelDocActions.ts.

// Generoso a propósito: Pilgrim manda PDF, pero también capturas de pantalla y hojas de
// cálculo. Filtrar de más obligaría a renombrar archivos para poder guardarlos.
const PILGRIM_MAX_BYTES = 20 * 1024 * 1024;

/** Un HTML o un SVG guardado como tal se ejecutaría al abrirlo: esos se guardan como descarga. */
function mimeSeguro(tipo: string): string {
  return !tipo || /html|xml|svg|javascript/i.test(tipo) ? "application/octet-stream" : tipo;
}

export async function subirDocumentoPilgrim(quoteId: string, formData: FormData) {
  await exigirEquipo();
  const supabase = await createCommercialClient();
  const file = formData.get("file") as File | null;
  if (!file || file.size === 0) return { error: "Sin archivo." };
  if (file.size > PILGRIM_MAX_BYTES) return { error: `"${file.name}" pesa más de 20 MB.` };

  const { data: quote } = await supabase.from("quotes").select("code").eq("id", quoteId).maybeSingle();
  if (!quote) return { error: "Cotización no encontrada." };

  const destino = rutaDocumentoPilgrim(quote.code, file.name);
  const buf = Buffer.from(await file.arrayBuffer());
  const { error: upErr } = await supabase.storage
    .from("comercial-docs")
    .upload(sinBucket(destino), buf, {
      contentType: mimeSeguro(file.type),
      upsert: false,
    });
  if (upErr) return { error: mensajeError(upErr) };

  const { error } = await supabase.from("quote_pilgrim_files").insert({
    quote_id: quoteId,
    name: file.name,
    kind: (formData.get("kind") as string) || null,
    storage_path: destino,
    mime: file.type || null,
    size_bytes: file.size,
  });
  if (error) {
    // Si no se pudo indexar, el archivo en Storage sería basura invisible: se limpia.
    await removeStoragePath(supabase, destino);
    return { error: mensajeError(error) };
  }

  revalidatePath(`/seguimiento/${quoteId}`);
  return { ok: true };
}

/** Renombra o reetiqueta un documento. El archivo en Storage no se mueve. */
export async function editarDocumentoPilgrim(
  quoteId: string,
  fileId: string,
  campos: { name?: string; kind?: string | null; notes?: string | null },
) {
  await exigirEquipo();
  const supabase = await createCommercialClient();
  const parche: Record<string, string | null> = {};
  if (campos.name !== undefined) {
    const limpio = campos.name.trim();
    if (!limpio) return { error: "El nombre no puede quedar vacío." };
    parche.name = limpio;
  }
  if (campos.kind !== undefined) parche.kind = campos.kind || null;
  if (campos.notes !== undefined) parche.notes = campos.notes?.trim() || null;

  const { error } = await supabase.from("quote_pilgrim_files").update(parche).eq("id", fileId).eq("quote_id", quoteId);
  if (error) return { error: mensajeError(error) };
  revalidatePath(`/seguimiento/${quoteId}`);
  return { ok: true };
}

export async function eliminarDocumentoPilgrim(quoteId: string, fileId: string) {
  await exigirEquipo();
  const supabase = await createCommercialClient();
  const { data: f } = await supabase
    .from("quote_pilgrim_files")
    .select("storage_path")
    .eq("id", fileId)
    .maybeSingle();

  const { error } = await supabase.from("quote_pilgrim_files").delete().eq("id", fileId).eq("quote_id", quoteId);
  if (error) return { error: mensajeError(error) };
  // Después del renglón: un archivo huérfano en Storage molesta menos que un renglón
  // apuntando a un archivo que ya no existe.
  await removeStoragePath(supabase, f?.storage_path as string | null);

  revalidatePath(`/seguimiento/${quoteId}`);
  return { ok: true };
}

// ===================== ITINERARIO DE LA COTIZACIÓN =====================

/**
 * Guarda el itinerario pactado con ESTE cliente en `condiciones_json.etapas`.
 *
 * Existe para no tener que crear una ruta nueva en el catálogo cada vez que un viaje se
 * personaliza —una etapa más, otro pueblo, un día partido—. El catálogo describe la ruta
 * que se vende muchas veces; esto describe el viaje de una persona.
 *
 * Mueve también `end_date`, porque una etapa más es un día más de viaje y esa fecha la leen
 * el calendario, el contrato, el correo a Pilgrim y la documentación. Lo que NO toca es el
 * precio: una etapa a medida no tiene tarifa en el catálogo, así que la cifra la pone Nico
 * en «Datos de la cotización» (es lo mismo que pasa con una ruta sin tarifas del año).
 */
export async function guardarItinerarioCotizacion(quoteId: string, etapas: EtapaItinerario[]) {
  await exigirEquipo();
  const supabase = await createCommercialClient();
  const caminadas = etapasCaminadas(etapas);
  if (caminadas.length === 0) {
    return { error: "El itinerario necesita al menos una etapa con kilómetros. Sin eso el PDF no dibuja nada." };
  }
  const sinDestino = caminadas.filter((e) => !e.to_place);
  if (sinDestino.length > 0) {
    return { error: `Falta el pueblo de llegada en ${sinDestino.length === 1 ? "una etapa" : `${sinDestino.length} etapas`}.` };
  }

  const { data: quote } = await supabase
    .from("quotes")
    .select("condiciones_json,start_date,end_date")
    .eq("id", quoteId)
    .maybeSingle();
  if (!quote) return { error: "Cotización no encontrada." };

  // Se conserva el resto de las condiciones particulares: acá solo mandan las etapas.
  const condiciones = {
    ...((quote.condiciones_json ?? {}) as Record<string, unknown>),
    etapas: caminadas,
  };

  const parche: Record<string, unknown> = { condiciones_json: condiciones };
  const nuevoFin = fechaFinDeItinerario(quote.start_date as string | null, caminadas);
  const cambiaFin = !!nuevoFin && nuevoFin !== quote.end_date;
  if (cambiaFin) parche.end_date = nuevoFin;

  const { error } = await supabase.from("quotes").update(parche).eq("id", quoteId);
  if (error) return { error: mensajeError(error) };

  regenerarPdfDespues(supabase, quoteId);


  revalidatePath(`/seguimiento/${quoteId}`);
  revalidatePath("/calendario");
  const { dias, noches } = resumenItinerario(caminadas);
  return {
    ok: true as const,
    aviso: [
      `${caminadas.length} etapas · ${dias} días · ${noches} noches.`,
      cambiaFin ? `La fecha de fin pasó a ${nuevoFin}.` : null,

    ].filter(Boolean).join(" "),
  };
}

/**
 * Opcionales que se ofrecen en el PDF pero NO suman al total (`condiciones_json.opcionales_extra`).
 * Reemplaza la lista entera; vacía = se borra la clave y las demás condiciones se conservan.
 */
export async function guardarOpcionalesExtra(quoteId: string, items: OpcionalExtra[]) {
  await exigirEquipo();
  const limpios = opcionalesExtraDe({ opcionales_extra: items });
  if (limpios.length > MAX_OPCIONALES_EXTRA) return { error: `Máximo ${MAX_OPCIONALES_EXTRA} servicios.` };
  if (limpios.some((o) => o.precio < 0)) return { error: "El precio no puede ser negativo." };
  const supabase = await createCommercialClient();
  const { data: quote } = await supabase.from("quotes").select("condiciones_json").eq("id", quoteId).maybeSingle();
  if (!quote) return { error: "Cotización no encontrada." };
  const resto = { ...((quote.condiciones_json ?? {}) as Record<string, unknown>) };
  if (limpios.length > 0) resto.opcionales_extra = limpios;
  else delete resto.opcionales_extra;
  const condiciones = Object.keys(resto).length > 0 ? resto : null;
  const { error } = await supabase.from("quotes").update({ condiciones_json: condiciones }).eq("id", quoteId);
  if (error) return { error: mensajeError(error) };
  regenerarPdfDespues(supabase, quoteId);
  revalidatePath(`/seguimiento/${quoteId}`);
  return { ok: true as const };
}

/**
 * Noches extra en el destino incluidas en el precio de la ruta (migración 0058).
 *
 * No crean línea ni tocan el total: solo alargan el itinerario (día libre) y la fecha de
 * fin. La fecha de fin se corre por la diferencia, así una fecha puesta a mano se respeta.
 */
export async function guardarNochesIncluidas(quoteId: string, noches: number) {
  await exigirEquipo();
  const n = Math.max(0, Math.min(14, Math.round(Number(noches) || 0)));
  const supabase = await createCommercialClient();
  const { data: quote } = await supabase
    .from("quotes")
    .select("noches_extra_incluidas,end_date")
    .eq("id", quoteId)
    .maybeSingle();
  if (!quote) return { error: "Cotización no encontrada." };

  const antes = Number(quote.noches_extra_incluidas) || 0;
  const parche: Record<string, unknown> = { noches_extra_incluidas: n };
  if (quote.end_date && n !== antes) {
    const d = new Date(`${quote.end_date}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + (n - antes));
    parche.end_date = d.toISOString().slice(0, 10);
  }
  const { error } = await supabase.from("quotes").update(parche).eq("id", quoteId);
  if (error) return { error: mensajeError(error) };

  regenerarPdfDespues(supabase, quoteId);
  revalidatePath(`/seguimiento/${quoteId}`);
  revalidatePath("/calendario");
  const fin = parche.end_date ? ` La fecha de fin pasó a ${parche.end_date}.` : "";
  return {
    ok: true as const,
    aviso: `${n} ${n === 1 ? "noche incluida" : "noches incluidas"} en el precio.${fin}`,
  };
}

/**
 * Suelta el itinerario propio: la cotización vuelve al del catálogo de su ruta.
 *
 * Borra solo la clave `etapas`; las demás condiciones particulares (plazos de pago,
 * cancelación) se quedan. Si no queda ninguna, el campo vuelve a NULL, que es como el PDF
 * sabe que esta cotización no pactó nada distinto.
 */
export async function usarItinerarioDelCatalogo(quoteId: string) {
  await exigirEquipo();
  const supabase = await createCommercialClient();
  const { data: quote } = await supabase
    .from("quotes")
    .select("condiciones_json")
    .eq("id", quoteId)
    .maybeSingle();
  if (!quote) return { error: "Cotización no encontrada." };

  const resto = { ...((quote.condiciones_json ?? {}) as Record<string, unknown>) };
  delete resto.etapas;
  const condiciones = Object.keys(resto).length > 0 ? resto : null;

  const { error } = await supabase.from("quotes").update({ condiciones_json: condiciones }).eq("id", quoteId);
  if (error) return { error: mensajeError(error) };

  regenerarPdfDespues(supabase, quoteId);
  revalidatePath(`/seguimiento/${quoteId}`);
  revalidatePath("/calendario");
  return {
    ok: true as const,
    aviso: "La cotización volvió al itinerario del catálogo. La fecha de fin no se tocó.",
  };
}

/**
 * Registra que la cotización se compartió por WhatsApp (migración 0049).
 *
 * Lo dispara el botón "Enviar por WhatsApp" de la tarjeta, que abre el chat con el mensaje
 * escrito. La plataforma NO puede saber si después se pulsó enviar —eso pasa dentro de
 * WhatsApp—, así que el historial lo dice como es: "compartida por WhatsApp", con la hora y
 * el número. Lo que sí queda garantizado es lo importante: el PDF que el peregrino verá al
 * abrir el enlace queda congelado en este momento y ya no cambia si luego se regenera.
 */
export async function registrarEntregaWhatsApp(quoteId: string, telefono: string) {
  await exigirEquipo();
  const supabase = await createCommercialClient();
  const entrega = await congelarEntrega(supabase, quoteId, {
    canal: "whatsapp",
    destinatario: telefono.trim() || null,
  });
  if (!entrega) return { error: "No pude registrar la entrega." };
  revalidatePath(`/seguimiento/${quoteId}`);
  return { ok: true as const, version: entrega.version };
}
