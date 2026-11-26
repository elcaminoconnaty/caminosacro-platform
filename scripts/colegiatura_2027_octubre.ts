// Cotización nueva para Colegiatura: Francés desde Sarria en 6 etapas con parada en Melide,
// del 9 al 16 de octubre de 2027, alojamiento y desayuno. Sale de CS-2026-164 (mayo, media
// pensión, varios escenarios) pero NO la toca: la 164 queda como estaba y esta la lleva
// como `parent_quote_id`.
//
//   npx tsx --tsconfig scripts/tsconfig.json scripts/colegiatura_2027_octubre.ts
//
// El cliente solo quiere el precio POR PERSONA en doble twin y en individual, sin importar
// cuántos viajen. Por eso las habitaciones se guardan con una de cada tipo (la base tiene
// que tener cifra) y `solo_precio_por_persona` hace que el PDF no muestre cantidades, total
// ni número de personas. Al confirmar el grupo se ponen las habitaciones reales y se quita
// la marca, y de ahí sale el contrato de empresa.
//
// ESCRIBE EN PRODUCCIÓN. Idempotente: si ya existe la hija de la 164 con salida el
// 9-oct-2027, la actualiza en vez de crear otra.
import path from "node:path";
import { config } from "dotenv";
import { createClient } from "@supabase/supabase-js";

config({ path: path.resolve(process.cwd(), ".env.local") });

const PADRE = "CS-2026-164";
const INICIO = "2027-10-09";
const FIN = "2027-10-16"; // 7 noches: Sarria + 6 etapas, la última noche en Santiago

const DOBLE = { cs: 925, pilgrim: 791 };
const INDIVIDUAL = { cs: 1305, pilgrim: 1088 };
const VEHICULO = { cs: 4241, pilgrim: 3855 };

const ALOJAMIENTOS = "hoteles, pazos, casas rurales, hoteles superiores y paradores";

const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
  db: { schema: "comercial" },
  auth: { autoRefreshToken: false, persistSession: false },
});

const condiciones = {
  solo_precio_por_persona: true,
  etiquetas_habitacion: { hotel_doble: "Habitación doble twin", hotel_single: "Habitación individual" },
  etapas: [
    { day: 1, from_place: null, to_place: "Llegada a Sarria", km: null, accommodation: "Sarria" },
    { day: 2, from_place: "Sarria", to_place: "Portomarín", km: 22.2, accommodation: "Portomarín" },
    { day: 3, from_place: "Portomarín", to_place: "Palas de Rei", km: 24.8, accommodation: "Palas de Rei" },
    { day: 4, from_place: "Palas de Rei", to_place: "Melide", km: 14.4, accommodation: "Melide" },
    { day: 5, from_place: "Melide", to_place: "Arzúa", km: 14.1, accommodation: "Arzúa" },
    { day: 6, from_place: "Arzúa", to_place: "O Pedrouzo", km: 19.3, accommodation: "O Pedrouzo" },
    { day: 7, from_place: "O Pedrouzo", to_place: "Santiago de Compostela", km: 19.4, accommodation: "Santiago de Compostela" },
    { day: 8, from_place: null, to_place: "Santiago · Fin de servicios", km: null, accommodation: null },
  ],
  incluido: [
    `7 noches con baño privado en ${ALOJAMIENTOS}, en habitación doble twin o individual según la opción elegida`,
    "7 desayunos (régimen de alojamiento y desayuno)",
    "Traslado de mochilas entre etapas — máx. 15 kg por persona, exclusivamente en las etapas del itinerario",
    "Credencial del peregrino",
    "Asistencia telefónica 24 h durante el Camino",
    "Seguro de viaje — coberturas médicas y de responsabilidad civil",
    "Guía del Camino en PDF y mapas",
    "Guía del peregrino",
  ],
  no_incluido: [
    "Vehículo de apoyo con conductor (servicio opcional: ver servicios opcionales)",
    "Vuelos y traslados desde y hasta el lugar de origen",
    "Almuerzos, cenas y bebidas",
    "Tasas turísticas vigentes — pago directo en el alojamiento según población y categoría",
    "Cualquier servicio no especificado en servicios incluidos",
  ],
  validez:
    "La validez de este presupuesto es de 30 días desde la fecha de envío. Las tarifas 2027 y los alojamientos quedan sujetos a disponibilidad hasta el momento de la reserva. Los precios son por persona; el valor total se calcula al confirmar el número de viajeros y el reparto de habitaciones.",
  opcionales_nota:
    "El vehículo de apoyo es un servicio opcional y NO está incluido en los precios por persona: su valor es de 4.241 € para todo el grupo por los 6 días. Los demás servicios opcionales tampoco se incluyen por defecto y se contratan expresamente al confirmar.",
  opcionales_extra: [
    {
      nombre: "Vehículo de apoyo",
      nota: "Vehículo de 4 plazas con conductor a disposición 10 horas al día. Precio por 6 días, dietas del conductor incluidas.",
      unidad: "por grupo (6 días)",
      precio: VEHICULO.cs,
      costo_pilgrim: VEHICULO.pilgrim,
    },
  ],
};

async function main() {
  const { data: padre, error: pErr } = await sb.from("quotes").select("*").eq("code", PADRE).single();
  if (pErr || !padre) throw new Error(`No encuentro ${PADRE}: ${pErr?.message}`);

  const fila = {
    parent_quote_id: padre.id,
    client_id: padre.client_id,
    company_id: padre.company_id,
    client_name: padre.client_name,
    client_phone: padre.client_phone,
    client_email: padre.client_email,
    route_id: padre.route_id,
    route_name: padre.route_name,
    start_date: INICIO,
    end_date: FIN,
    people: 3,
    modality: "Hotel · alojamiento y desayuno · doble twin o individual",
    base_eur: DOBLE.cs * 2 + INDIVIDUAL.cs,
    cost_base_eur: DOBLE.pilgrim * 2 + INDIVIDUAL.pilgrim,
    season_supplement_eur: 0,
    season_supplement_cost_eur: 0,
    season_kind: "regular",
    season_supplement_included: false,
    noches_extra_incluidas: 0,
    price_blocks: { hotel_doble: DOBLE.cs, hotel_single: INDIVIDUAL.cs },
    rooms_json: {
      modo: "a_medida",
      tipo: "hotel",
      filas: [
        { hab: "doble", tipo: "hotel", precio_cs: DOBLE.cs, habitaciones: 1, precio_pilgrim: DOBLE.pilgrim },
        { hab: "single", tipo: "hotel", precio_cs: INDIVIDUAL.cs, habitaciones: 1, precio_pilgrim: INDIVIDUAL.pilgrim },
      ],
      dobles: 0,
      individuales: 0,
      tarifa_doble: 0,
      tarifa_single: 0,
    },
    manual_price_note:
      `PRECIO POR PERSONA — solo tarifas, sin número de viajeros definido. Hotel doble twin: ${DOBLE.cs} €/persona (Pilgrim ${DOBLE.pilgrim} €); ` +
      `individual: ${INDIVIDUAL.cs} €/persona (Pilgrim ${INDIVIDUAL.pilgrim} €). Incluyen traslado de mochilas. ` +
      `Habitaciones guardadas como 1 twin + 1 individual solo para que la base tenga cifra (3 personas); el PDF no muestra total. ` +
      `Vehículo de apoyo aparte: ${VEHICULO.cs} € por grupo, 6 días (Pilgrim ${VEHICULO.pilgrim} €).`,
    notes:
      `Colegiatura oct-2027, escenario único. Sale de ${PADRE} (mayo, media pensión). Contrato de EMPRESA (Corporación Colegiatura Colombiana). ` +
      "Al confirmar viajeros: poner las habitaciones reales y quitar solo_precio_por_persona de condiciones_json antes de generar el contrato.",
    source: padre.source ?? "interna",
    condiciones_json: condiciones,
  };

  const { data: ya } = await sb
    .from("quotes")
    .select("id,code")
    .eq("parent_quote_id", padre.id)
    .eq("start_date", INICIO)
    .maybeSingle();

  let id: string;
  let code: string;
  if (ya) {
    const { error } = await sb.from("quotes").update(fila).eq("id", ya.id);
    if (error) throw new Error(`actualizar: ${error.message}`);
    ({ id, code } = ya as { id: string; code: string });
    console.log(`· ${code} ya existía: actualizada`);
  } else {
    const { data: nuevoCode, error: cErr } = await sb.rpc("next_quote_code");
    if (cErr) throw new Error(`código: ${cErr.message}`);
    const validUntil = new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10);
    const { data: nueva, error } = await sb
      .from("quotes")
      .insert({ ...fila, code: nuevoCode, valid_until: validUntil, status: "sin_enviar" })
      .select("id,code")
      .single();
    if (error || !nueva) throw new Error(`crear: ${error?.message}`);
    ({ id, code } = nueva as { id: string; code: string });
    console.log(`✔ ${code} creada`);
  }

  const { error: rErr } = await sb.rpc("recompute_quote_total", { p_quote_id: id });
  if (rErr) throw new Error(`total: ${rErr.message}`);

  const { registrarFuentes } = await import("../src/lib/pdfChrome");
  registrarFuentes((await import("@react-pdf/renderer")).Font);
  const { renderAndStoreQuotePdf } = await import("../src/lib/quotes/pdf");
  const r = await renderAndStoreQuotePdf(sb as never, id);
  if ("error" in r && r.error) throw new Error(`PDF: ${r.error}`);
  console.log(`✔ PDF generado y subido · id ${id}`);
  console.log(JSON.stringify(r).slice(0, 300));
}

main().catch((e) => {
  console.error(`\n✗ ${e.message ?? e}`);
  process.exit(1);
});
