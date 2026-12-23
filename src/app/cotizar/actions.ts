"use server";

import { headers } from "next/headers";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { detectSeason, DEFAULT_SEASON_SUPPLEMENTS, type SeasonSupplements } from "@/lib/seasons";
import { renderAndStoreQuotePdf } from "@/lib/quotes/pdf";
import { armarCorreoCotizacion } from "@/lib/quotes/quoteEmail";
import { enviarCorreoWebhook } from "@/lib/email/webhook";
import { armarHtmlCotizacion } from "@/lib/quotes/correoCotizacion";
import { registrarEnvio } from "@/lib/email/log";
import { congelarEntrega } from "@/lib/quotes/entregas";
import { marcarCotizacionEnviada } from "@/lib/quotes/marcarEnviada";
import { DEFAULT_STATUS } from "@/lib/quoteStatus";
import { mensajeError } from "@/lib/errors";
import { MODALIDAD_LABEL } from "./constants";
import { sumarDias, validezPorDefecto } from "@/lib/fechas";
import { fechaSalida } from "@/lib/quotes/fechaSalida";
import { clienteDeCotizacion } from "@/lib/quotes/clienteDirectorio";
import { VENTANA_ENVIO_REPETIDO_MS } from "@/lib/enviosRepetidos";
import { firmarPdf } from "@/lib/quotes/pdfUrl";
import { fallbackPriceNote, quoteYear, ratesForYear, ratesForYearWithFallback } from "@/lib/pricing/year";
import { admiteCamaExtra, etiquetaReparto, precioCamaExtra } from "@/lib/quotes/precioPorPersona";

const PDF_URL_TTL = 60 * 60 * 24 * 7; // 7 días: el cliente entra al PDF desde el correo, no en caliente.

const solicitudSchema = z.object({
  route_id: z.string().uuid(),
  modality: z.enum(["pension_doble", "pension_single", "hotel_doble", "hotel_single"]),
  start_date: fechaSalida,
  people: z.number().int().min(1).max(12),
  // Grupo impar en habitación doble: la persona que sobra en cama extra (−10 % sobre la
  // doble) en vez de individual. Por defecto, individual.
  cama_extra: z.boolean().default(false),
  full_name: z.string().trim().min(2).max(120),
  email: z.string().trim().email().max(160),
  phone: z.string().trim().min(6).max(40),
  country: z.string().trim().max(60).optional().nullable(),
  // Honeypot: los bots rellenan todo; una persona nunca ve este campo.
  website: z.string().max(0).optional(),
});

export type SolicitudPublica = z.input<typeof solicitudSchema>;

export type ResultadoCotizacion =
  | { ok: true; code: string; totalEur: number; pdfUrl: string | null; emailEnviado: boolean }
  | { ok: false; error: string };

// Límite por IP, en memoria del proceso. No es a prueba de balas (Railway puede
// reiniciar o escalar), pero corta el abuso obvio sin meter dependencias nuevas.
const RATE_LIMIT = { max: 5, windowMs: 60 * 60 * 1000 };
const hits = new Map<string, number[]>();

function superaLimite(ip: string): boolean {
  const ahora = Date.now();
  const previos = (hits.get(ip) ?? []).filter((t) => ahora - t < RATE_LIMIT.windowMs);
  previos.push(ahora);
  hits.set(ip, previos);
  if (hits.size > 5000) hits.clear(); // techo de memoria
  return previos.length > RATE_LIMIT.max;
}

export async function crearCotizacionPublica(entrada: SolicitudPublica): Promise<ResultadoCotizacion> {
  const parsed = solicitudSchema.safeParse(entrada);
  if (!parsed.success) {
    return { ok: false, error: "Revisa los datos del formulario: hay algo incompleto o mal escrito." };
  }
  const datos = parsed.data;
  if (datos.website) return { ok: false, error: "No pudimos procesar la solicitud." };

  const cabeceras = await headers();
  const ip = (cabeceras.get("x-forwarded-for") ?? "desconocida").split(",")[0].trim();
  if (superaLimite(ip)) {
    return {
      ok: false,
      error: "Ya generaste varias cotizaciones seguidas. Espera un momento o escríbenos por WhatsApp y te ayudamos.",
    };
  }

  const supabase = createAdminClient("comercial");

  // 1. Precio de catálogo. Se resuelve en el servidor: el precio que llegue del
  //    navegador no se usa para nada (si no, cualquiera lo edita).
  const [{ data: route }, { data: priceRows }, { data: seasonSetting }] = await Promise.all([
    supabase.from("routes").select("id,name,days").eq("id", datos.route_id).eq("active", true).maybeSingle(),
    // Todos los años: se elige el del viaje y, si aún no está cargado, el anterior con
    // aviso — el público necesita un número (ver @/lib/pricing/year).
    // Las dos habitaciones del tipo elegido: un grupo impar en doble deja a alguien en
    // individual (o en cama extra, que sale de la doble).
    supabase
      .from("pricing")
      .select("modality,year,price_cs,price_pilgrim")
      .eq("route_id", datos.route_id)
      .in("modality", [datos.modality, datos.modality.replace(/_(doble|single)$/, "_doble"), datos.modality.replace(/_(doble|single)$/, "_single")])
      .eq("season", "regular"),
    supabase.from("settings").select("value").eq("key", "season_supplements").maybeSingle(),
  ]);

  if (!route) return { ok: false, error: "Esa ruta ya no está disponible. Elige otra, por favor." };

  const salidaYear = quoteYear(datos.start_date);
  type FilaPrecio = { modality: string; year: number | null; price_cs: number | string | null; price_pilgrim: number | string | null };
  const todas = (priceRows || []) as FilaPrecio[];
  const tarifas = ratesForYearWithFallback(todas.filter((r) => r.modality === datos.modality), salidaYear);
  const priceRow = tarifas.rows[0] ?? null;
  const priceNote = tarifas.isFallback ? fallbackPriceNote(tarifas.year, salidaYear) : null;
  const precioPorPersona = Number(priceRow?.price_cs) || 0;
  if (precioPorPersona <= 0) {
    return { ok: false, error: "Esa combinación no tiene precio publicado: escríbenos y te la cotizamos a medida." };
  }

  const seasonConfig = (seasonSetting?.value as SeasonSupplements | null) ?? DEFAULT_SEASON_SUPPLEMENTS;
  const endDate = route.days ? sumarDias(datos.start_date, route.days - 1) : datos.start_date;
  const season = detectSeason(datos.start_date, endDate, seasonConfig);

  // Grupo impar (3, 5…) en habitación doble: las parejas en doble y la persona que sobra en
  // individual (por defecto) o en cama extra dentro de una doble (doble −10 %). Antes se
  // cobraba el precio de la doble a todos, y la cotización guardada no coincidía con lo que
  // después se le pedía a Pilgrim (1 doble + 1 individual).
  const tipo = datos.modality.startsWith("hotel") ? "hotel" : "pension";
  const enDobleImpar = datos.modality.endsWith("_doble") && admiteCamaExtra(datos.people);
  const pilgrimDoble = Number(priceRow?.price_pilgrim) || 0;
  let baseEur = precioPorPersona * datos.people;
  // Costo interno del proveedor: se guarda para el margen del dashboard, nunca se devuelve al navegador.
  // Desglosado como el lado cliente (base aparte del suplemento) para que
  // recompute_quote_money() pueda recalcularlo al agregar opcionales.
  let costBaseEur = pilgrimDoble * datos.people;
  let modalidadEtiqueta = MODALIDAD_LABEL[datos.modality] ?? datos.modality;
  let roomsJson: Record<string, unknown> | null = null;
  if (enDobleImpar) {
    const dobles = Math.floor(datos.people / 2);
    // La individual del MISMO año que la doble (con o sin fallback), para no mezclar tarifas.
    const single = ratesForYear(todas.filter((r) => r.modality === `${tipo}_single`), tarifas.year)[0] ?? null;
    const tarifaSingle = Number(single?.price_cs) || 0;
    const pilgrimSingle = Number(single?.price_pilgrim) || 0;
    // Sin tarifa individual cargada, la única opción con precio es la cama extra.
    const camaExtra = datos.cama_extra || tarifaSingle <= 0;
    const tarifaExtra = camaExtra ? precioCamaExtra(precioPorPersona) : tarifaSingle;
    const pilgrimExtra = camaExtra ? precioCamaExtra(pilgrimDoble) : pilgrimSingle;
    baseEur = Math.round((dobles * 2 * precioPorPersona + tarifaExtra) * 100) / 100;
    costBaseEur = Math.round((dobles * 2 * pilgrimDoble + pilgrimExtra) * 100) / 100;
    modalidadEtiqueta = etiquetaReparto(tipo, dobles, camaExtra ? 0 : 1, camaExtra ? 1 : 0);
    roomsJson = {
      tipo,
      dobles,
      individuales: camaExtra ? 0 : 1,
      tarifa_doble: precioPorPersona,
      tarifa_single: tarifaSingle,
      pilgrim_doble: pilgrimDoble,
      pilgrim_single: pilgrimSingle,
      ...(camaExtra ? { cama_extra: 1, tarifa_cama_extra: tarifaExtra, pilgrim_cama_extra: pilgrimExtra } : {}),
    };
  }
  const suplementoEur = season.surcharge_per_person_cs * datos.people;
  const totalEur = baseEur + suplementoEur;
  const suplementoCostEur = season.surcharge_per_person_pilgrim * datos.people;
  const costEur = costBaseEur + suplementoCostEur;

  // El mismo envío dos veces no es dos cotizaciones (misma regla que el cotizador de WordPress):
  // un doble toque no gasta otro código ni le manda otro correo a la misma persona.
  const { data: repetida } = await supabase
    .from("quotes")
    .select("id,code,total_eur,email_sent_at")
    .eq("source", "web")
    .eq("client_email", datos.email)
    .eq("route_id", route.id)
    .eq("start_date", datos.start_date)
    .eq("people", datos.people)
    .eq("modality", modalidadEtiqueta)
    .gt("total_eur", 0)
    .gte("created_at", new Date(Date.now() - VENTANA_ENVIO_REPETIDO_MS).toISOString())
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (repetida) {
    return {
      ok: true,
      code: repetida.code,
      totalEur: Number(repetida.total_eur) || totalEur,
      pdfUrl: await firmarPdf(supabase, repetida.id),
      emailEnviado: !!repetida.email_sent_at,
    };
  }

  // 2. Cliente (dedup por teléfono, igual que el wizard interno)
  const clientId = await clienteDeCotizacion(
    supabase,
    { nombre: datos.full_name, telefono: datos.phone, correo: datos.email, pais: datos.country },
    { confiable: false },
  );

  // 3. Cotización
  const { data: code, error: codeErr } = await supabase.rpc("next_quote_code");
  if (codeErr) return { ok: false, error: mensajeError(codeErr, "No pudimos generar tu cotización.") };

  const { data: quote, error: quoteErr } = await supabase
    .from("quotes")
    .insert({
      code,
      client_id: clientId,
      client_name: datos.full_name,
      client_phone: datos.phone,
      client_email: datos.email,
      route_id: route.id,
      route_name: route.name,
      start_date: datos.start_date,
      end_date: endDate,
      valid_until: validezPorDefecto(),
      people: datos.people,
      modality: modalidadEtiqueta,
      rooms_json: roomsJson,
      base_eur: baseEur,
      season_supplement_eur: suplementoEur,
      season_kind: season.type,
      total_eur: totalEur,
      cost_base_eur: costBaseEur,
      season_supplement_cost_eur: suplementoCostEur,
      cost_eur: costEur,
      status: DEFAULT_STATUS,
      source: "web",
      notes: "Cotización generada por el cliente desde caminosacro.com",
      price_note: priceNote,
    })
    .select("id,code")
    .single();

  if (quoteErr || !quote) {
    return { ok: false, error: mensajeError(quoteErr, "No pudimos guardar tu cotización.") };
  }

  // 4. PDF (el mismo que usa el equipo) + enlace firmado
  let pdfUrl: string | null = null;
  const pdf = await renderAndStoreQuotePdf(supabase, quote.id);
  if (pdf.ok) {
    const { data: fresh } = await supabase.from("quotes").select("pdf_path").eq("id", quote.id).maybeSingle();
    const filePath = (fresh?.pdf_path ?? "").replace(/^comercial-quotes\//, "");
    if (filePath) {
      const { data: signed } = await supabase.storage
        .from("comercial-quotes")
        .createSignedUrl(filePath, PDF_URL_TTL);
      pdfUrl = signed?.signedUrl ?? null;
    }
  } else {
    console.error("[cotizar] PDF falló para", quote.code, pdf.error);
  }

  // 5. Correo con el PDF (webhook n8n → Brevo, reservas@), con subject/body
  //    renderizados desde la plantilla `cotizacion_enviada` del CRM. Si el envío
  //    falla, la cotización ya existe y el cliente igual ve su enlace en pantalla:
  //    no se pierde el lead.
  const correo = await armarCorreoCotizacion(supabase, quote.id);
  // Maquetado con la papelería de la marca, igual que el que sale del CRM: el cliente
  // no tiene por qué recibir un correo distinto según por dónde haya cotizado.
  const maqueta = correo?.body
    ? await armarHtmlCotizacion(supabase, quote.id, {
        cuerpo: correo.body,
        adjunto: pdfUrl ? `Cotizacion-${quote.code}.pdf` : null,
      })
    : null;
  const envio = await enviarCorreoWebhook({
    code: quote.code,
    nombre: datos.full_name,
    email: datos.email,
    telefono: datos.phone,
    ruta: route.name,
    fecha_inicio: datos.start_date,
    personas: datos.people,
    alojamiento: modalidadEtiqueta,
    total_eur: totalEur,
    pdf_url: pdfUrl,
    subject: correo?.subject ?? null,
    body: correo?.body ?? null,
    html: maqueta?.html,
  });
  // Fila en `email_log` pase lo que pase: este camino manda sin que nadie mire, así que
  // el registro es la única forma de contestar después "¿esto se envió, y a qué correo?".
  // `registrarEnvio` nunca lanza, y el estado que escribe distingue `confirmado` (Brevo
  // devolvió messageId) de `aceptado` (el workflow terminó pero no hay prueba).
  const envioId = await registrarEnvio(supabase, {
    quoteId: quote.id,
    code: quote.code,
    tipo: "cliente",
    destinatario: datos.email,
    asunto: correo?.subject ?? null,
    adjuntos: pdfUrl ? 1 : 0,
    messageId: envio.messageId ?? null,
    error: envio.ok ? null : (envio.error ?? "No se pudo enviar el correo."),
    token: maqueta?.token,
    html: maqueta?.html,
  });
  const emailEnviado = envio.ok;

  // Nace en `sin_enviar` como todas; si el correo salió, pasa a `enviada`. Antes este
  // camino ni siquiera escribía `email_sent_at`, así que en el CRM una cotización del
  // cotizador público figuraba como no enviada para siempre.
  if (emailEnviado) {
    await marcarCotizacionEnviada(supabase, quote.id);
    // Y se congela lo entregado (migración 0049), por lo mismo que la fila de `email_log`:
    // nadie mira este camino, y el PDF vivo se sobrescribe en cuanto alguien regenere.
    await congelarEntrega(supabase, quote.id, { canal: "correo", destinatario: datos.email, emailLogId: envioId });
  }

  return { ok: true, code: quote.code, totalEur, pdfUrl, emailEnviado };
}

