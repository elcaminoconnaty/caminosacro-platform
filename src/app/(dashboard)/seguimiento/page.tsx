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
import { Cifra } from "@/components/graficos/Tarjetas";
import { hoyBogota } from "@/lib/fechas";
import { centimos } from "@/lib/numeros";
import { FOCOS } from "@/lib/quotes/franjaHoy";
import { resumir } from "@/lib/tablero/cifras";
import { cargarTablero } from "@/lib/tablero/datos";
import { filaClasificable } from "@/lib/tablero/franja";
import { getPilgrimSettings } from "@/lib/quotes/pilgrimEmail";

export default async function SeguimientoPage({ searchParams }: { searchParams: Promise<{ foco?: string }> }) {
  const pedido = (await searchParams).foco;
  const focoInicial = FOCOS.find((f) => f === pedido) ?? null;
  const supabase = await createCommercialClient();
  const [tablero, { data: leadRows, error: leadsError }] = await Promise.all([
    // Cotizaciones con su dinero y sus firmas, completas: ver src/lib/tablero/datos.ts.
    cargarTablero(supabase).then(
      (datos) => ({ ventas: datos.ventas, error: null }),
      (error: Error) => ({ ventas: null, error }),
    ),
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
  if (tablero.ventas === null) {
    const error = tablero.error;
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
                El schema <code className="font-mono">comercial</code> no está expuesto. Agrégalo en
                Supabase Dashboard → API → Exposed schemas.
              </>
            ) : (
              <>
                {mensajeError(error, "La consulta al servidor no respondió.")} Recarga la página; si
                sigue igual, los números de abajo no se muestran a propósito para no enseñarte cifras
                falsas.
              </>
            )
          }
        />
      </div>
    );
  }

  const ventas = tablero.ventas;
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
  const codigoPorQuote = Object.fromEntries(ventas.map((v) => [v.id, v.code]));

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
  // Las mismas cifras de Inicio y Finanzas (src/lib/tablero/cifras.ts): solo lo VENDIDO.
  // Antes los totales mezclaban todo lo cotizado, así que un presupuesto que nadie contestó
  // sumaba «utilidad proyectada».
  const r = resumir(ventas);

  const rows: QuoteRow[] = ventas.map((v) => ({
    ...filaClasificable(v),
    end_date: v.end_date,
    id: v.id,
    code: v.code,
    client_name: v.client_name,
    client_phone: v.client_phone,
    client_email: v.client_email,
    route_name: v.route_name,
    people: v.people,
    total_eur: v.total,
    cost_eur: v.costo,
    utilidad: centimos(v.total - v.costo),
    source: v.source,
    contratos: v.contratos,
    contrato_empresa: v.contratoEmpresa,
    contrato_conjunto: v.contratoConjunto,
  }));

  // El «hoy» se calcula acá, en zona Bogotá, y baja como prop: `QuotesTable` es un
  // componente de cliente y Next lo renderiza primero en el servidor. Si cada lado mirara
  // su propio reloj, la franja podría clasificar distinto en los dos renders.
  const hoy = hoyBogota();

  return (
    <div className="space-y-6">
      <Cabecera />

      <section aria-label="Resumen" className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Cifra nombre="Vendido" valor={eur(r.vendido)} pie={`${r.viajes} viajes`} href="/finanzas" />
        <Cifra nombre="Utilidad de lo vendido" valor={eur(r.utilidad)} pie={r.margen == null ? undefined : `${Math.round(r.margen * 100)} % de la venta`} href="/finanzas" />
        <Cifra nombre="Por cobrar" valor={eur(r.porCobrar)} href="/finanzas#por-cobrar" />
        <Cifra nombre="En cotizaciones abiertas" valor={eur(r.enJuego)} pie={`${r.abiertas} cotizaciones`} tono="suave" />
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

      <QuotesTable key={focoInicial ?? "todas"} rows={rows} hoy={hoy} focoInicial={focoInicial} />
    </div>
  );
}

function Cabecera() {
  return (
    <header className="flex items-end justify-between flex-wrap gap-3">
      <div>
        <h1 className="font-display text-3xl text-bosque">Seguimiento</h1>
        <p className="text-muted text-sm mt-1">Cotizaciones, pagos del cliente y pagos a Pilgrim. Toca el código para abrir una.</p>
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
