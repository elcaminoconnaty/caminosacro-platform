import Link from "next/link";
import AvisoCarga from "@/components/AvisoCarga";
import { Barras, Cifra, Panel } from "@/components/graficos/Tarjetas";
import { Columnas } from "@/components/graficos/Columnas";
import { ACCOUNTS, accountCurrency, accountLabel } from "@/lib/accounts";
import { hoyBogota } from "@/lib/fechas";
import { cop, eur, fechaCorta } from "@/lib/format";
import { sumar } from "@/lib/numeros";
import { createCommercialClient } from "@/lib/supabase/server";
import { cajaPorMes, cartera, nombreMes, pendientesPilgrim, porAnoDeSalida, porRuta, resumir, ultimosMeses, type Venta } from "@/lib/tablero/cifras";
import { cargarTablero, movimientosDe, type DatosTablero } from "@/lib/tablero/datos";

export const metadata = { title: "Finanzas · Camino Sacro" };

function dinero(n: number, moneda: string): string {
  if (moneda === "EUR") return eur(n);
  if (moneda === "COP") return cop(n);
  return new Intl.NumberFormat("es-CO", { style: "currency", currency: moneda, maximumFractionDigits: 2 }).format(n);
}

/**
 * Saldo de cada cuenta en la moneda en que de verdad está la plata.
 *
 * A Pilgrim se le registra siempre en euros. Cuando ese pago sale de una cuenta en pesos, lo
 * que bajó en pesos no está escrito en ningún lado: restar los euros como si fuera otro
 * bolsillo daba un "saldo -500 €" en Bancolombia que no existe. Se muestra aparte.
 */
function saldos({ cobros, pagosPilgrim }: DatosTablero) {
  const claves = [...ACCOUNTS.map((a) => a.slug as string), ...new Set([...cobros, ...pagosPilgrim].map((p) => p.account || "").filter((k) => !ACCOUNTS.some((a) => a.slug === k)))];
  return claves.map((clave) => {
    const entran = cobros.filter((c) => (c.account || "") === clave);
    const salen = sumar(pagosPilgrim.filter((p) => (p.account || "") === clave).map((p) => Number(p.amount_eur)));
    const propia = accountCurrency(clave || null);
    const enOtraMoneda = salen > 0 && propia !== null && propia !== "EUR";
    const monedas = [...new Set([...entran.map((c) => c.currency || "EUR"), ...(salen > 0 && !enOtraMoneda ? ["EUR"] : [])])];
    return {
      clave,
      nombre: accountLabel(clave || null),
      renglones: monedas.map((moneda) => {
        const entradas = sumar(entran.filter((c) => (c.currency || "EUR") === moneda).map((c) => Number(c.amount)));
        const salidas = moneda === "EUR" ? salen : 0;
        return { moneda, entradas, salidas, saldo: sumar([entradas, -salidas]) };
      }),
      salidasSinConvertir: enOtraMoneda ? salen : 0,
    };
  });
}

export default async function FinanzasPage() {
  const datos = await cargarTablero(await createCommercialClient());
  const { ventas } = datos;
  const hoy = hoyBogota();
  const r = resumir(ventas);
  const { entradas, salidas } = movimientosDe(datos);
  const entro = sumar(entradas.map((m) => m.eur));
  const salio = sumar(salidas.map((m) => m.eur));
  const caja = cajaPorMes(entradas, salidas, ultimosMeses(hoy, 12));
  const deben = cartera(ventas);
  const debemos = pendientesPilgrim(ventas);
  const anos = porAnoDeSalida(ventas);
  const conCosto = ventas.filter((v) => v.costo > 0);
  const rutas = porRuta(conCosto).slice(0, 8);
  const cobradoCancelado = sumar(ventas.filter((v) => v.status === "cancelada").map((v) => v.cobrado));

  return (
    <div className="space-y-6">
      <header>
        <h1 className="font-display text-3xl text-bosque">Finanzas</h1>
        <p className="text-muted text-sm mt-1">Todo en euros. Los pagos en pesos entran con la tasa del día en que se registraron.</p>
      </header>

      {r.sinCosto.length > 0 && (
        <AvisoCarga
          titulo={`${r.sinCosto.length === 1 ? "Un viaje vendido no tiene" : `${r.sinCosto.length} viajes vendidos no tienen`} costo de Pilgrim.`}
          detalle={<>La utilidad se ve más alta de lo que es hasta que se complete: <Codigos ventas={r.sinCosto} />.</>}
        />
      )}

      <section aria-label="Resumen" className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Cifra nombre="Vendido" valor={eur(r.vendido)} pie={`${r.viajes} viajes`} />
        <Cifra nombre="Costo de Pilgrim" valor={eur(r.costo)} pie="de esos viajes" tono="suave" />
        <Cifra nombre="Utilidad" valor={eur(r.utilidad)} pie={r.margen == null ? undefined : `${Math.round(r.margen * 100)} % de la venta`} />
        <Cifra nombre="En cotizaciones abiertas" valor={eur(r.enJuego)} pie={`${r.abiertas} sin respuesta o sin enviar`} tono="suave" />
        <Cifra nombre="Cobrado a clientes" valor={eur(entro)} pie={cobradoCancelado > 0 ? `incluye ${eur(cobradoCancelado)} de canceladas` : undefined} />
        <Cifra nombre="Pagado a Pilgrim" valor={eur(salio)} tono="suave" />
        <Cifra nombre="Por cobrar" valor={eur(r.porCobrar)} pie={`${deben.length} viajes`} href="#por-cobrar" />
        <Cifra nombre="Por pagar a Pilgrim" valor={eur(r.porPagar)} pie={`${debemos.length} viajes`} href="#por-pagar" />
      </section>

      <Panel titulo="Caja por mes" detalle={`En total ha entrado ${eur(entro)} y ha salido ${eur(salio)}: quedan ${eur(sumar([entro, -salio]))}.`}>
        <Columnas
          etiqueta="Caja por mes"
          formato="eur"
          series={[{ clave: "e", nombre: "entró de clientes", color: "serie-1" }, { clave: "s", nombre: "salió a Pilgrim", color: "serie-2" }]}
          datos={caja.map((m) => ({ etiqueta: nombreMes(m.mes), valores: [m.entradas, m.salidas] }))}
        />
      </Panel>

      <div className="grid gap-6 xl:grid-cols-2">
        <Panel titulo="Por cobrar" detalle="Viajes vendidos con saldo; primero el que sale antes." className="scroll-mt-20">
          <ListaViajes id="por-cobrar" hoy={hoy} vacio="Ningún viaje vendido tiene saldo." filas={deben.map((v) => ({ v, monto: v.debe, de: v.total }))} />
        </Panel>
        <Panel titulo="Por pagar a Pilgrim" detalle="Lo que falta del costo de cada viaje vendido." className="scroll-mt-20">
          <ListaViajes id="por-pagar" hoy={hoy} vacio="No se le debe nada a Pilgrim." filas={debemos.map((v) => ({ v, monto: v.falta, de: v.costo }))} />
        </Panel>
      </div>

      <Panel titulo="Resultado por año de salida" detalle="Los viajes vendidos, contados en el año en que se caminan.">
        {anos.length === 0 ? <p className="text-sm text-muted">Sin viajes vendidos.</p> : (
          <div className="overflow-x-auto -mx-4 px-4">
            <table className="w-full text-sm min-w-[34rem]">
              <thead className="text-xs text-muted">
                <tr>
                  <th className="text-left font-medium py-2">Año</th>
                  {["Viajes", "Personas", "Vendido", "Costo", "Utilidad", "Margen"].map((t) => <th key={t} className="text-right font-medium py-2 pl-4">{t}</th>)}
                </tr>
              </thead>
              <tbody className="tabular-nums">
                {anos.map((a) => (
                  <tr key={a.ano} className="border-t border-border">
                    <td className="py-2 font-medium">{a.ano}</td>
                    <td className="py-2 pl-4 text-right">{a.viajes}</td>
                    <td className="py-2 pl-4 text-right">{a.personas}</td>
                    <td className="py-2 pl-4 text-right">{eur(a.vendido)}</td>
                    <td className="py-2 pl-4 text-right text-muted">{eur(a.costo)}</td>
                    <td className="py-2 pl-4 text-right font-medium text-bosque">{eur(a.utilidad)}</td>
                    <td className="py-2 pl-4 text-right">{a.margen == null ? "—" : `${Math.round(a.margen * 100)} %`}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <Panel titulo="Rutas que más venden" detalle="Por valor vendido, con lo que deja cada una.">
        <Barras
          vacio="Sin viajes vendidos."
          filas={rutas.map((x) => ({
            nombre: x.ruta, valor: x.vendido, texto: eur(x.vendido),
            nota: `${x.viajes} ${x.viajes === 1 ? "viaje" : "viajes"} · utilidad ${eur(x.utilidad)}${x.margen == null ? "" : ` (${Math.round(x.margen * 100)} %)`}`,
          }))}
        />
      </Panel>

      <section aria-labelledby="cuentas">
        <h2 id="cuentas" className="font-display text-xl text-bosque">Saldo por cuenta</h2>
        <p className="text-xs text-muted mt-1 mb-3">Lo que entró de clientes menos lo que salió a Pilgrim, según lo registrado aquí. No incluye otros movimientos del banco.</p>
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {saldos(datos).map((c) => (
            <div key={c.clave || "sin"} className="bg-bg-card border border-border rounded-xl p-4 space-y-3 min-w-0">
              <h3 className="font-medium text-bosque">{c.nombre}</h3>
              {c.renglones.length === 0 && <p className="text-sm text-muted">Sin entradas registradas.</p>}
              {c.renglones.map((m) => (
                <dl key={m.moneda} className="text-sm space-y-1 tabular-nums">
                  <div className="flex justify-between gap-3"><dt className="text-muted">Entró</dt><dd>{dinero(m.entradas, m.moneda)}</dd></div>
                  {m.salidas > 0 && <div className="flex justify-between gap-3"><dt className="text-muted">Salió</dt><dd>{dinero(-m.salidas, m.moneda)}</dd></div>}
                  <div className="flex justify-between gap-3 border-t border-border pt-1">
                    <dt className="font-medium">Saldo</dt>
                    <dd className={`font-display text-lg ${m.saldo < 0 ? "text-red-700" : "text-bosque"}`}>{dinero(m.saldo, m.moneda)}</dd>
                  </div>
                </dl>
              ))}
              {c.salidasSinConvertir > 0 && (
                <p className="text-xs text-muted">Además se pagaron {eur(c.salidasSinConvertir)} a Pilgrim desde esta cuenta. Lo que eso descontó en pesos no quedó registrado, así que el saldo real es menor.</p>
              )}
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

function Codigos({ ventas }: { ventas: Venta[] }) {
  return ventas.map((v, i) => (
    <span key={v.id}>{i > 0 && ", "}<Link href={`/seguimiento/${v.id}`} className="underline">{v.code}</Link></span>
  ));
}

function ListaViajes({ id, filas, vacio, hoy }: { id: string; filas: Array<{ v: Venta; monto: number; de: number }>; vacio: string; hoy: string }) {
  if (filas.length === 0) return <p id={id} className="text-sm text-muted">{vacio}</p>;
  return (
    <ul id={id} className="divide-y divide-border -my-2 max-h-96 overflow-y-auto scroll-mt-32">
      {filas.map(({ v, monto, de }) => (
        <li key={v.id}>
          <Link href={`/seguimiento/${v.id}`} className="flex items-center justify-between gap-4 py-2.5 hover:bg-taupe/20 transition">
            <span className="min-w-0">
              <span className="block text-sm font-medium truncate">{v.client_name ?? v.code}</span>
              <span className="block text-xs text-muted truncate">
                {v.code} · {v.start_date ? <>{v.start_date < hoy ? "salió" : "sale"} {fechaCorta(v.start_date)}</> : "sin fecha"}
              </span>
            </span>
            <span className="text-right shrink-0 tabular-nums">
              <span className={`block text-sm font-medium ${v.start_date && v.start_date < hoy ? "text-red-700" : ""}`}>{eur(monto)}</span>
              <span className="block text-xs text-muted">de {eur(de)}</span>
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
