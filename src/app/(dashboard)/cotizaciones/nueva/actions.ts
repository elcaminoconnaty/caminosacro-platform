"use server";

import { exigirEquipo } from "@/lib/seguridad/equipo";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createCommercialClient } from "@/lib/supabase/server";
import { mensajeError } from "@/lib/errors";
import { upsertCompany, companyDeFormData } from "@/lib/quotes/company";
import { DEFAULT_STATUS, isQuoteStatus } from "@/lib/quoteStatus";
import { leerNumeroDeCampo } from "@/lib/numeros";
import { diasEntre, esFechaISO, validezPorDefecto } from "@/lib/fechas";
import { buscarClientePorTelefono, clienteDeCotizacion } from "@/lib/quotes/clienteDirectorio";

const str = (v: FormDataEntryValue | null) => {
  if (v == null) return null;
  const s = String(v).trim();
  return s === "" ? null : s;
};
const num = leerNumeroDeCampo;

export type ClientLite = { id: string; full_name: string; phone: string | null; email: string | null };

export async function findClientByPhone(phone: string): Promise<ClientLite | null> {
  await exigirEquipo();
  const supabase = await createCommercialClient();
  return (await buscarClientePorTelefono(supabase, phone)) as ClientLite | null;
}

export async function createQuote(formData: FormData) {
  await exigirEquipo();
  const supabase = await createCommercialClient();

  const fullName = str(formData.get("client_name"));
  const phone = str(formData.get("client_phone"));
  const email = str(formData.get("client_email"));

  // Se valida ANTES de tocar nada: el código de cotización que se pide más abajo ya no se devuelve.
  const personas = num(formData.get("people")) ?? 1;
  if (!Number.isInteger(personas) || personas < 1) return { error: "El número de personas tiene que ser 1 o más." };
  for (const [campo, nombre] of [["total_eur", "La base"], ["cost_base_eur", "El costo Pilgrim"], ["season_supplement_eur", "El suplemento"], ["season_supplement_cost_eur", "El suplemento de Pilgrim"]] as const) {
    const crudo = str(formData.get(campo));
    const v = num(crudo);
    if (crudo && (v == null || v < 0)) return { error: `${nombre} no es un importe válido: «${crudo}».` };
  }
  const inicio = str(formData.get("start_date"));
  const fin = str(formData.get("end_date"));
  for (const f of [inicio, fin, str(formData.get("valid_until"))]) if (f && !esFechaISO(f)) return { error: `La fecha «${f}» no existe.` };
  if (inicio && fin && diasEntre(inicio, fin) < 0) return { error: "La fecha de fin es anterior a la de salida." };
  const estado = str(formData.get("status"));
  if (estado && !isQuoteStatus(estado)) return { error: "Estado inválido." };

  // Cliente: dedup por teléfono
  const clientId = await clienteDeCotizacion(supabase, { nombre: fullName, telefono: phone, correo: email }, { confiable: true });

  // Empresa contratante (opcional). Deduplicada por NIT; sin razón social y NIT no se
  // guarda nada y la cotización queda de persona natural, como siempre.
  let companyId: string | null = null;
  const empresa = await upsertCompany(supabase, companyDeFormData(formData));
  if (empresa && "error" in empresa) return { error: empresa.error };
  if (empresa) companyId = empresa.id;

  // Código auto
  const { data: code, error: codeErr } = await supabase.rpc("next_quote_code");
  if (codeErr) return { error: mensajeError(codeErr, "No se pudo generar el código de la cotización.") };

  // Validez por defecto: 30 días desde hoy
  const validUntil = str(formData.get("valid_until")) ||
    validezPorDefecto();

  // Desglose de habitaciones (tipo, dobles, individuales y tarifas) que el wizard
  // manda cuando el total salió del catálogo; el PDF lo usa para el resumen mixto.
  let roomsJson: unknown = null;
  const roomsRaw = str(formData.get("rooms_json"));
  if (roomsRaw) {
    try { roomsJson = JSON.parse(roomsRaw); } catch { roomsJson = null; }
  }

  // Precios por persona de las tarjetas del PDF (migración 0016). NULL = usar el catálogo.
  let priceBlocks: unknown = null;
  const blocksRaw = str(formData.get("price_blocks"));
  if (blocksRaw) {
    try { priceBlocks = JSON.parse(blocksRaw); } catch { priceBlocks = null; }
  }

  const baseEur = num(formData.get("total_eur")) ?? 0; // En el wizard, "Total €" = base ruta + aloj (sin suplemento)
  const seasonSupplement = num(formData.get("season_supplement_eur")) ?? 0;
  const seasonKindRaw = str(formData.get("season_kind"));
  const seasonKind = (seasonKindRaw === "high_season" || seasonKindRaw === "easter") ? seasonKindRaw : "regular";
  const { data: quote, error } = await supabase
    .from("quotes")
    .insert({
      code,
      client_id: clientId,
      company_id: companyId,
      client_name: fullName,
      client_phone: phone,
      client_email: email,
      route_id: str(formData.get("route_id")) || null,
      route_name: str(formData.get("route_name")),
      start_date: str(formData.get("start_date")),
      end_date: str(formData.get("end_date")),
      valid_until: validUntil,
      people: personas,
      modality: str(formData.get("modality")),
      base_eur: baseEur,
      season_supplement_eur: seasonSupplement,
      season_kind: seasonKind,
      // Precio a mano que ya trae el suplemento adentro (migración 0061): el suplemento va en 0.
      season_supplement_included: formData.get("season_supplement_included") === "1",
      total_eur: baseEur + seasonSupplement, // sin opcionales aún → total = base + suplemento
      // Lado Pilgrim desglosado igual que el cliente. cost_eur queda derivado:
      // sin opcionales todavía, es base + suplemento.
      cost_base_eur: num(formData.get("cost_base_eur")) ?? 0,
      season_supplement_cost_eur: num(formData.get("season_supplement_cost_eur")) ?? 0,
      cost_eur: (num(formData.get("cost_base_eur")) ?? 0) + (num(formData.get("season_supplement_cost_eur")) ?? 0),
      status: estado || DEFAULT_STATUS,
      notes: str(formData.get("notes")),
      rooms_json: roomsJson,
      price_blocks: priceBlocks,
      // Nota interna de "precio POR PERSONA puesto a mano" (migración 0038). Vacía = el
      // precio salió del catálogo tal cual.
      manual_price_note: str(formData.get("manual_price_note")),
    })
    .select("id")
    .single();

  if (error) return { error: mensajeError(error, "No se pudo crear la cotización.") };

  revalidatePath("/seguimiento");
  revalidatePath("/cotizaciones");
  redirect(`/seguimiento/${quote.id}`);
}
