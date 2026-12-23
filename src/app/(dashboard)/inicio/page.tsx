import Link from "next/link";
import { CircleCheck, TriangleAlert } from "lucide-react";
import AvisoCarga from "@/components/AvisoCarga";
import { Barras, Cifra, Panel } from "@/components/graficos/Tarjetas";
import { Columnas } from "@/components/graficos/Columnas";
import { ahoraMs, hoyBogota } from "@/lib/fechas";
import { eur, fechaCorta } from "@/lib/format";
import { resumirFranja } from "@/lib/quotes/franjaHoy";
import { createCommercialClient, createPublicSchemaClient } from "@/lib/supabase/server";
import { cajaPorMes, cotizadasPorMes, nombreMes, porCerrar, porOrigen, proximasSalidas, resumir, ultimosMeses, type Salida } from "@/lib/tablero/cifras";
import { cargarTablero, movimientosDe } from "@/lib/tablero/datos";
import { filaClasificable } from "@/lib/tablero/franja";

export const metadata = { title: "Inicio · Camino Sacro" };

const VISIBLES = 8;

export default async function InicioPage() {
  const [comercial, publico] = await Promise.all([createCommercialClient(), createPublicSchemaClient()]);
  const hace30 = new Date(ahoraMs() - 30 * 86_400_000).toISOString();
  const [datos, leads, chats] = await Promise.all([
    cargarTablero(comercial),
    comercial.from("web_leads").select("id", { count: "exact", head: true }).is("atendido_at", null),
    publico.from("conversations").select("user_id", { count: "exact", head: true }).gt("unread", 0).gte("last_message_at", hace30),
  ]);

  const hoy = hoyBogota();
  const { ventas } = datos;
  const r = resumir(ventas);
  const franja = resumirFranja(ventas.map(filaClasificable), hoy);
  const salidas = proximasSalidas(ventas, hoy);
  const cerrar = porCerrar(ventas, hoy);
  const meses = ultimosMeses(hoy, 12);
  const { entradas, salidas: pagos } = movimientosDe(datos);
  const caja = cajaPorMes(entradas, pagos, meses);
  const cotizadas = cotizadasPorMes(ventas, meses);
  const fechaLarga = new Intl.DateTimeFormat("es-CO", { weekday: "long", day: "numeric", month: "long", timeZone: "America/Bogota" }).format(new Date(ahoraMs()));

  const tareas = [
    ...franja.map((f) => ({ clave: f.foco, n: f.cuantas, titulo: f.titulo, pie: f.eur ? `${f.pie} · ${eur(f.eur)}` : f.pie, href: `/seguimiento?foco=${f.foco}`, urgente: f.urgente })),
    { clave: "leads", n: leads.count ?? 0, titulo: "Solicitudes sin precio", pie: "llegaron de la web y esperan cotización", href: "/seguimiento", urgente: false },
    { clave: "chats", n: chats.count ?? 0, titulo: "Chats sin leer", pie: "de los últimos 30 días", href: "/clara", urgente: false },
    { clave: "cerrar", n: cerrar.length, titulo: "Viajes por cerrar", pie: "ya terminaron: falta marcarlos «Completada»", href: cerrar.length === 1 ? `/seguimiento/${cerrar[0].id}` : "/seguimiento?foco=cerrar", urgente: false },
  ];
  const pendientes = tareas.filter((t) => t.n > 0);
  const incompleto = [leads.error && "las solicitudes de la web", chats.error && "los chats de Clara"].filter(Boolean);

  return (
    <div className="space-y-6">
      <header className="flex items-end justify-between flex-wrap gap-3">
        <div>
          <h1 className="font-display text-3xl text-bosque">Inicio</h1>
          <p className="text-muted text-sm mt-1 first-letter:uppercase">{fechaLarga}</p>
        </div>
        <Link href="/cotizaciones/nueva" className="px-4 py-2.5 rounded-md bg-bosque text-white text-sm font-medium hover:bg-bosque-medio transition">
          Nueva cotización
        </Link>
      </header>

      {incompleto.length > 0 && <AvisoCarga titulo={`No se pudieron leer ${incompleto.join(" ni ")}.`} detalle="El resto de la pantalla sí está completo." />}

      <section aria-labelledby="pendiente">
        <h2 id="pendiente" className="font-display text-xl text-bosque mb-3">Lo que pide trabajo</h2>
        {pendientes.length === 0 ? (
          <p className="flex items-center gap-2 bg-bg-card border border-border rounded-xl px-4 py-4 text-sm">
            <CircleCheck size={18} className="text-serie-1" aria-hidden /> {incompleto.length ? "Nada más pendiente en lo que sí se pudo leer." : "Todo al día."}
          </p>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {pendientes.map((t) => (
              <li key={t.clave}>
                <Link href={t.href} className="flex h-full items-center gap-4 bg-bg-card border border-border rounded-xl px-4 py-3 hover:border-bosque/50 transition">
                  <span className={`font-display text-3xl min-w-10 text-center ${t.urgente ? "text-red-700" : "text-bosque"}`}>{t.n}</span>
                  <span className="min-w-0">
                    <span className="flex items-center gap-1.5 text-sm font-medium">
                      {t.urgente && <TriangleAlert size={14} className="text-red-700 shrink-0" aria-label="Urgente" />}
                      {t.titulo}
                    </span>
                    <span className="block text-xs text-muted mt-0.5">{t.pie}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-label="Cómo va el negocio" className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Cifra nombre="Vendido" valor={eur(r.vendido)} pie={`${r.viajes} viajes · ${r.personas} personas`} href="/finanzas" />
        <Cifra nombre="Utilidad de lo vendido" valor={eur(r.utilidad)} pie={r.margen == null ? undefined : `${Math.round(r.margen * 100)} % de la venta`} href="/finanzas" />
        <Cifra nombre="Por cobrar a clientes" valor={eur(r.porCobrar)} pie="de viajes ya vendidos" href="/finanzas#por-cobrar" />
        <Cifra nombre="Por pagar a Pilgrim" valor={eur(r.porPagar)} pie="de viajes ya vendidos" href="/finanzas#por-pagar" />
      </section>

      <Panel
        titulo="Próximas salidas"
        detalle={salidas.length > VISIBLES ? `Las ${VISIBLES} más cercanas de ${salidas.length}.` : "Viajes vendidos, el más cercano primero."}
        accion={<Link href="/calendario" className="text-bosque hover:underline">Calendario</Link>}
      >
        {salidas.length === 0 ? (
          <p className="text-sm text-muted">No hay viajes vendidos con salida de hoy en adelante.</p>
        ) : (
          <ul className="divide-y divide-border -my-2">
            {salidas.slice(0, VISIBLES).map((s) => <FilaSalida key={s.id} s={s} />)}
          </ul>
        )}
      </Panel>

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel titulo="Caja por mes" detalle="Lo que entró de clientes y lo que salió a Pilgrim, en euros.">
          <Columnas
            etiqueta="Caja por mes"
            formato="eur"
            series={[{ clave: "e", nombre: "entró", color: "serie-1" }, { clave: "s", nombre: "salió", color: "serie-2" }]}
            datos={caja.map((m) => ({ etiqueta: nombreMes(m.mes), valores: [m.entradas, m.salidas] }))}
          />
        </Panel>
        <Panel titulo="Cotizaciones por mes" detalle="Las creadas cada mes, y cuántas de esas ya son venta.">
          <Columnas
            etiqueta="Cotizaciones por mes"
            formato="n"
            series={[{ clave: "c", nombre: "creadas", color: "serie-2" }, { clave: "v", nombre: "vendidas", color: "serie-1" }]}
            datos={cotizadas.map((m) => ({ etiqueta: nombreMes(m.mes), valores: [m.creadas, m.vendidas] }))}
          />
        </Panel>
      </div>

      <Panel titulo="De dónde llegan" detalle="Cotizaciones según quién las creó, y cuántas se vendieron.">
        <Barras
          vacio="Sin cotizaciones todavía."
          filas={porOrigen(ventas).map((o) => ({
            nombre: o.origen,
            valor: o.creadas,
            texto: String(o.creadas),
            nota: `${o.vendidas} vendidas (${Math.round((o.vendidas / o.creadas) * 100)} %)`,
          }))}
        />
      </Panel>
    </div>
  );
}

function FilaSalida({ s }: { s: Salida }) {
  const cuando = s.dias === 0 ? "hoy" : s.dias === 1 ? "mañana" : `en ${s.dias} días`;
  const faltas = [
    s.debe > 0 && `debe ${eur(s.debe)}`,
    s.contratos === 0 ? "sin contrato" : s.sinFirmar > 0 && (s.contratoConjunto || s.contratoEmpresa || s.sinFirmar === 1 ? "falta la firma" : `faltan ${s.sinFirmar} firmas`),
    s.costo <= 0 ? "sin costo Pilgrim" : s.pilgrim > 0 && `Pilgrim: faltan ${eur(s.pilgrim)}`,
  ].filter(Boolean) as string[];
  return (
    <li>
      <Link href={`/seguimiento/${s.id}`} className="grid gap-x-4 gap-y-1 py-3 sm:grid-cols-[8rem_1fr_auto] sm:items-center rounded hover:bg-taupe/20 transition">
        <span className="text-sm">
          <span className="font-medium text-bosque">{fechaCorta(s.start_date!)}</span>
          <span className="text-muted sm:block text-xs"> {cuando}</span>
        </span>
        <span className="min-w-0">
          <span className="block text-sm font-medium truncate">{s.client_name ?? s.code}</span>
          <span className="block text-xs text-muted truncate">{[s.code, s.route_name, s.people && `${s.people} ${s.people === 1 ? "persona" : "personas"}`].filter(Boolean).join(" · ")}</span>
        </span>
        <span className="flex flex-wrap gap-1.5 text-xs">
          {faltas.length === 0 ? (
            <span className="inline-flex items-center gap-1 text-muted"><CircleCheck size={14} className="text-serie-1" aria-hidden /> Todo listo</span>
          ) : (
            faltas.map((f) => <span key={f} className="px-2 py-0.5 rounded bg-taupe/60 text-fg">{f}</span>)
          )}
        </span>
      </Link>
    </li>
  );
}
