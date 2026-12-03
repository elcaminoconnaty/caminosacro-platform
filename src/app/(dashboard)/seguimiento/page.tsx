import { createCommercialClient } from "@/lib/supabase/server";
import { mensajeError } from "@/lib/errors";
import { eur } from "@/lib/format";
import Link from "next/link";
import AvisoCarga from "@/components/AvisoCarga";
import QuotesTable, { type QuoteRow } from "./QuotesTable";
import LeadsPanel from "./LeadsPanel";
import type { WebLead } from "@/lib/leads/webLeads";
import { armarSolicitudPrecio, type SolicitudPrecio } from "@/lib/leads/solicitudPrecio";
import { getMensajes } from "@/lib/mensajes/settings";
import { getFirmantes } from "@/lib/contracts/render";
import { nombrePropio } from "@/lib/nombres";
import { getPilgrimSettings } from "@/lib/quotes/pilgrimEmail";

type Quote = {
  id: string;
  code: string;
  client_name: string | null;
  client_phone: string | null;
  client_email: string | null;
  route_name: string | null;
  start_date: string | null;
  end_date: string | null;
  people: number | null;
  modality: string | null;
  total_eur: number | null;
  cost_eur: number | null;
  status: string | null;
  valid_until: string | null;
  notes: string | null;
  source: string | null;
};

type ClientPayment = { quote_id: string; amount_eur: number | null; amount: number; currency: string };
type ProviderPayment = { quote_id: string; amount_eur: number };
type Contract = { quote_id: string; signed_at: string | null; kind: string | null };

export default async function SeguimientoPage() {
  const supabase = await createCommercialClient();
  const [
    { data: qData, error },
    { data: clientPays },
    { data: providerPays },
    { data: contractRows },
    { data: leadRows, error: leadsError },
  ] = await Promise.all([
    supabase
      .from("quotes")
      .select(
        "id,code,client_name,client_phone,client_email,route_name,start_date,end_date,people,modality,total_eur,cost_eur,status,valid_until,notes,source",
      )
      .order("code", { ascending: false })
      .limit(500),
    supabase.from("client_payments").select("quote_id,amount_eur,amount,currency"),
    supabase.from("provider_payments").select("quote_id,amount_eur"),
    // Dos columnas de los contratos, solo para saber quién no ha firmado. Hasta ahora esta
    // pantalla no consultaba `contracts` en absoluto, y por eso un viaje pagado entero con
    // un viajero sin firmar era invisible desde acá: había que entrar expediente por
    // expediente para verlo (§2.0 de la síntesis).
    supabase.from("contracts").select("quote_id,signed_at,kind"),
    // Los leads del cotizador que se quedaron sin precio (`comercial.web_leads`, 0035).
    // No crean cotización a propósito —es justo lo que no se puede calcular—, así que la
    // consulta de arriba no los ve y hasta ahora no los veía nadie: quedaban en la tabla y
    // en el correo, y en ninguna pantalla. Esa es la razón de que Hugo y Marcela no
    // aparecieran acá mientras Pepa sí.
    supabase
      .from("web_leads")
      .select(
        "id,created_at,code,motivo,route_slug,route_name,tipo,start_date,people,full_name,email,phone,marketing_optin,email_sent,atendido_at,atendido_nota,precio_solicitado_at,quote_id",
      )
      .order("created_at", { ascending: false })
      .limit(300),
  ]);

  // Si la consulta de cotizaciones falla no se pinta nada más: ni los cinco KPI en 0,00 € ni
  // "Sin cotizaciones aún". Con `rows = []` esa pantalla le decía a Nico, con todas las letras,
  // que no tenía cotizaciones ni dinero cobrado, y el aviso de al lado era invisible (B7).
  if (error) {
    const esSchema =
      error.message.includes("does not exist") || error.message.includes("schema");
    return (
      <div className="space-y-6">
        <Cabecera />
        <AvisoCarga
          titulo="No se pudieron cargar las cotizaciones."
          detalle={
            esSchema ? (
              <>
                El schema <code className="font-mono">comercial</code> no está expuesto. Agregalo en
                Supabase Dashboard → API → Exposed schemas.
              </>
            ) : (
              <>
                {mensajeError(error, "La consulta al servidor no respondió.")} Recargá la página; si
                sigue igual, los números de abajo no se muestran a propósito para no enseñarte cifras
                falsas.
              </>
            )
          }
        />
      </div>
    );
  }

  const quotes = (qData ?? []) as Quote[];
  const leads = (leadRows ?? []) as WebLead[];

  // El borrador del correo a Pilgrim de cada lead pendiente, armado en el servidor.
  //
  // Se arma acá y no en el panel por lo mismo que el resto de correos del CRM: el cuerpo
  // que se manda lo compone el servidor a partir de una lista cerrada de campos, y el
  // navegador solo lo enseña para retocarlo. Es la diferencia entre "el contacto del
  // peregrino no va" como regla y como costumbre.
  //
  // Solo para los pendientes: un lead cerrado ya no se cotiza.
  // El código del expediente de cada lead. No hace falta otra consulta: las cotizaciones
  // ya están cargadas arriba y el expediente de un lead es una de ellas.
  const codigoPorQuote = Object.fromEntries(quotes.map((q) => [q.id, q.code]));

  const pendientes = leads.filter((l) => !l.atendido_at);
  let borradores: Record<string, SolicitudPrecio> = {};
  let pilgrimEmail = "";
  if (pendientes.length > 0) {
    const idsExpediente = pendientes.map((l) => l.quote_id).filter((x): x is string => !!x);
    const [{ data: rutas }, ajustes, mensajes, firmantes, { data: repartos }] = await Promise.all([
      // Solo el tramo: la duración no va en el correo, la pone Pilgrim.
      supabase.from("routes").select("slug,origin,destination"),
      getPilgrimSettings(supabase),
      getMensajes(supabase),
      getFirmantes(supabase),
      // Si el visitante pidió cama extra para la 3ª persona, quedó en el reparto del
      // expediente (`rooms_json.cama_extra`): la solicitud a Pilgrim tiene que decirlo.
      idsExpediente.length > 0
        ? supabase.from("quotes").select("id,rooms_json").in("id", idsExpediente)
        : Promise.resolve({ data: [] as Array<{ id: string; rooms_json: unknown }> }),
    ]);
    const conCamaExtra = new Set(
      ((repartos ?? []) as Array<{ id: string; rooms_json: unknown }>)
        .filter((q) => (Number((q.rooms_json as { cama_extra?: number } | null)?.cama_extra) || 0) > 0)
        .map((q) => q.id),
    );
    pilgrimEmail = ajustes.email;
    const porSlug = new Map((rutas ?? []).map((r) => [r.slug as string, r]));
    borradores = Object.fromEntries(
      pendientes.map((l) => [
        l.id,
        armarSolicitudPrecio({ ...l, cama_extra: !!l.quote_id && conCamaExtra.has(l.quote_id) }, porSlug.get(l.route_slug) ?? null, {
          contacto: ajustes.contacto,
          proveedor: ajustes.nombre,
          // Quien firma es el de Configuración, no un nombre escrito en el código; en
          // settings está en mayúsculas (así va en el contrato) y acá se presenta.
          firmante: nombrePropio(firmantes[0]?.nombre),
          textos: mensajes,
        }),
      ]),
    );
  }
  const cps = (clientPays ?? []) as ClientPayment[];
  const pps = (providerPays ?? []) as ProviderPayment[];

  const cobrado = new Map<string, number>();
  for (const p of cps) {
    const v = p.amount_eur ?? (p.currency === "EUR" ? p.amount : 0);
    cobrado.set(p.quote_id, (cobrado.get(p.quote_id) || 0) + (v || 0));
  }
  const pagadoPilgrim = new Map<string, number>();
  for (const p of pps) {
    pagadoPilgrim.set(p.quote_id, (pagadoPilgrim.get(p.quote_id) || 0) + (p.amount_eur || 0));
  }

  // Contratos por cotización: cuántos hay y cuántos siguen sin firma. Si la consulta de
  // contratos fallara, `contracts` queda vacío y la columna dice "—" en vez de inventar
  // un "0 de 0" que se leería como "no hace falta firmar nada".
  const contracts = (contractRows ?? []) as Contract[];
  const contratos = new Map<string, { total: number; sinFirmar: number; empresa: boolean; conjunto: boolean }>();
  for (const c of contracts) {
    const acc = contratos.get(c.quote_id) ?? { total: 0, sinFirmar: 0, empresa: false, conjunto: false };
    acc.total += 1;
    if (!c.signed_at) acc.sinFirmar += 1;
    // Un contrato de empresa cubre a todo el grupo: decir "1 de 1" en un viaje de 14 se
    // lee como que falta gente por firmar, y no falta nadie.
    if (c.kind === "empresa") acc.empresa = true;
    // Igual el conjunto: un solo contrato para todo el grupo (0054).
    if (c.kind === "conjunto") acc.conjunto = true;
    contratos.set(c.quote_id, acc);
  }

  // Totales globales
  const totVenta = quotes.reduce((s, q) => s + (q.total_eur || 0), 0);
  const totCosto = quotes.reduce((s, q) => s + (q.cost_eur || 0), 0);
  const totCobrado = [...cobrado.values()].reduce((s, n) => s + n, 0);
  const totPagadoPilgrim = [...pagadoPilgrim.values()].reduce((s, n) => s + n, 0);
  const utilidadProyectada = totVenta - totCosto;

  const rows: QuoteRow[] = quotes.map((q) => {
    const total = q.total_eur || 0;
    const cobr = cobrado.get(q.id) || 0;
    const firmas = contratos.get(q.id);
    return {
      id: q.id,
      code: q.code,
      client_name: q.client_name,
      client_phone: q.client_phone,
      client_email: q.client_email,
      route_name: q.route_name,
      start_date: q.start_date,
      people: q.people,
      total_eur: total,
      cost_eur: q.cost_eur || 0,
      cobrado: cobr,
      saldo: total - cobr,
      utilidad: total - (q.cost_eur || 0),
      status: q.status,
      source: q.source,
      valid_until: q.valid_until,
      contratos: firmas?.total ?? 0,
      sin_firmar: firmas?.sinFirmar ?? 0,
      contrato_empresa: firmas?.empresa ?? false,
      contrato_conjunto: firmas?.conjunto ?? false,
    };
  });

  // El «hoy» se calcula acá, en zona Bogotá, y baja como prop: `QuotesTable` es un
  // componente de cliente y Next lo renderiza primero en el servidor. Si cada lado mirara
  // su propio reloj, la franja podría clasificar distinto en los dos renders.
  const hoy = new Date().toLocaleDateString("en-CA", { timeZone: "America/Bogota" });

  return (
    <div className="space-y-6">
      <Cabecera />

      <section className="grid grid-cols-2 md:grid-cols-5 gap-3">
        <Card label="Total cotizado" value={eur(totVenta)} />
        <Card label="Costo Pilgrim total" value={eur(totCosto)} muted />
        <Card label="Utilidad proyectada" value={eur(utilidadProyectada)} accent />
        <Card label="Cobrado al cliente" value={eur(totCobrado)} />
        <Card label="Pagado a Pilgrim" value={eur(totPagadoPilgrim)} muted />
      </section>

      {/* Si la tabla de leads no responde se dice, en vez de enseñar la pantalla sin el
          panel: sin aviso, "no hay leads" y "no pude leerlos" se ven exactamente igual,
          que es el mismo error que este panel viene a cerrar. */}
      {leadsError ? (
        <AvisoCarga
          titulo="No se pudieron cargar los leads de la web."
          detalle={
            <>
              {mensajeError(leadsError, "La consulta al servidor no respondió.")} Las
              cotizaciones de abajo sí están completas; lo que falta acá son los leads que
              el cotizador no pudo cotizar.
            </>
          }
        />
      ) : (
        <LeadsPanel
          leads={leads}
          borradores={borradores}
          pilgrimEmail={pilgrimEmail}
          codigoPorQuote={codigoPorQuote}
        />
      )}

      <QuotesTable rows={rows} hoy={hoy} />
    </div>
  );
}

function Cabecera() {
  return (
    <header className="flex items-end justify-between flex-wrap gap-3">
      <div>
        <h1 className="font-display text-3xl text-bosque">Seguimiento</h1>
        <p className="text-muted text-sm mt-1">Cotizaciones, pagos del cliente y pagos a Pilgrim. Click en el código para editar.</p>
      </div>
      <Link
        href="/cotizaciones/nueva"
        className="px-4 py-2 rounded-md bg-bosque text-white text-sm font-medium hover:bg-bosque-medio transition"
      >
        Nueva cotización
      </Link>
    </header>
  );
}

function Card({ label, value, accent, muted }: { label: string; value: string; accent?: boolean; muted?: boolean }) {
  return (
    <div className="bg-bg-card border border-border rounded-xl px-4 py-3">
      <div className="text-xs text-muted">{label}</div>
      <div className={`font-display text-2xl mt-1 ${accent ? "text-dorado-oscuro" : muted ? "text-muted" : "text-bosque"}`}>{value}</div>
    </div>
  );
}
