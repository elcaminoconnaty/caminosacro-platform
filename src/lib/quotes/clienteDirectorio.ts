import "server-only";

import type { ComercialClient } from "@/lib/quotes/pdf";
import { llaveTelefono } from "@/lib/telefono";

export type FichaCliente = { id: string; full_name: string | null; phone: string | null; email: string | null };

/**
 * Busca a una persona del directorio por teléfono, lo haya escrito como lo haya escrito.
 *
 * Primero la coincidencia exacta (la columna es única) y después por la llave normalizada: se
 * piden los que contienen los últimos cuatro dígitos y se comparan aquí.
 */
export async function buscarClientePorTelefono(supabase: ComercialClient, telefono: string | null | undefined): Promise<FichaCliente | null> {
  const t = (telefono ?? "").trim();
  const llave = llaveTelefono(t);
  if (!t || !llave) return null;
  const cols = "id,full_name,phone,email";
  const { data: exacto } = await supabase.from("clients").select(cols).eq("phone", t).maybeSingle();
  if (exacto) return exacto as FichaCliente;
  const { data: parecidos } = await supabase.from("clients").select(cols).like("phone", `%${llave.slice(-2)}`).limit(1000);
  return ((parecidos ?? []) as FichaCliente[]).find((c) => llaveTelefono(c.phone) === llave) ?? null;
}

export type DatosCliente = {
  nombre: string | null;
  telefono: string | null;
  correo?: string | null;
  pais?: string | null;
  /** Lo que aceptó en el formulario. Solo se anota si es demostrablemente la misma persona. */
  consentimientos?: { marketing_optin: boolean; marketing_optin_at: string; terms_accepted_at: string };
};

/**
 * La ficha del directorio para una cotización: la que ya existe o una nueva.
 *
 * `confiable: false` es para los formularios públicos. Ahí cualquiera puede escribir el
 * teléfono de otra persona, y antes eso le cambiaba el nombre y el correo al cliente real —las
 * cotizaciones y contratos siguientes habrían salido a nombre (y al correo) de un extraño—.
 * Ahora un formulario público solo rellena lo que está vacío; lo que escribió queda en SU
 * cotización.
 */
export async function clienteDeCotizacion(
  supabase: ComercialClient,
  datos: DatosCliente,
  { confiable }: { confiable: boolean },
): Promise<string | null> {
  const nombre = datos.nombre?.trim() || null;
  const telefono = datos.telefono?.trim() || null;
  const correo = datos.correo?.trim() || null;

  const existente = await buscarClientePorTelefono(supabase, telefono);
  if (existente) {
    const mismaPersona = !existente.email || existente.email.trim().toLowerCase() === correo?.toLowerCase();
    const cambios: Record<string, unknown> = {};
    if (nombre && (confiable || !existente.full_name?.trim())) cambios.full_name = nombre;
    if (correo && (confiable || !existente.email?.trim())) cambios.email = correo;
    if (datos.pais && (confiable || mismaPersona)) cambios.country = datos.pais;
    if (datos.consentimientos && (confiable || mismaPersona)) Object.assign(cambios, datos.consentimientos);
    if (Object.keys(cambios).length > 0) {
      const { error } = await supabase.from("clients").update(cambios).eq("id", existente.id);
      if (error) console.error(`[clientes] no se pudo actualizar la ficha: ${error.message}`);
    }
    return existente.id;
  }

  if (!nombre) return null;
  const { data: creado, error } = await supabase
    .from("clients")
    .insert({
      full_name: nombre,
      phone: telefono,
      email: correo,
      ...(datos.pais ? { country: datos.pais } : {}),
      ...(datos.consentimientos ?? {}),
    })
    .select("id")
    .single();
  if (error) console.error(`[clientes] no se pudo crear la ficha: ${error.message}`);
  return (creado?.id as string | undefined) ?? null;
}
