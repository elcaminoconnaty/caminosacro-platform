import { centimos, sumar } from "@/lib/numeros";
import { diasEntre } from "@/lib/fechas";
import { estaPagado } from "@/lib/quotes/estadoCobro";

/**
 * Las cifras del negocio, en un solo sitio. Inicio, Finanzas y Seguimiento salen de aquí:
 * si cada pantalla sumara por su cuenta, tarde o temprano dirían números distintos.
 *
 * Todo es puro (sin base de datos ni reloj) para poder probarlo: ver tests/tablero.test.ts.
 */
export type Venta = {
  id: string;
  code: string;
  client_name: string | null;
  client_phone: string | null;
  client_email: string | null;
  route_name: string | null;
  start_date: string | null;
  end_date: string | null;
  people: number | null;
  status: string | null;
  source: string | null;
  valid_until: string | null;
  /** YYYY-MM-DD en Bogotá. */
  creada: string;
  total: number;
  costo: number;
  cobrado: number;
  pagadoPilgrim: number;
  contratos: number;
  sinFirmar: number;
  contratoEmpresa: boolean;
  contratoConjunto: boolean;
};

const ESTADOS_VENDIDOS = new Set(["aceptada", "pago_parcial", "pago_completo", "completada"]);

/** Venta de verdad: aceptada o con dinero adentro. Una cancelada nunca, aunque tenga pagos. */
export function esVendida(v: Pick<Venta, "status" | "cobrado">): boolean {
  if (v.status === "cancelada") return false;
  return ESTADOS_VENDIDOS.has(v.status ?? "") || v.cobrado > 0;
}

/** Sigue en conversación: ni vendida ni cancelada. */
export function esAbierta(v: Pick<Venta, "status" | "cobrado">): boolean {
  return v.status !== "cancelada" && !esVendida(v);
}

/** Lo que falta por cobrar; nunca negativo (un pago de más no reduce lo que deben otros). */
export const porCobrar = (v: Venta) => (esVendida(v) && !estaPagado(v.total, v.cobrado) ? Math.max(0, centimos(v.total - v.cobrado)) : 0);
/** Lo que falta por pagarle a Pilgrim de un viaje vendido. */
export const porPagar = (v: Venta) => (esVendida(v) ? Math.max(0, centimos(v.costo - v.pagadoPilgrim)) : 0);

export type Resumen = {
  viajes: number;
  personas: number;
  vendido: number;
  costo: number;
  utilidad: number;
  /** Utilidad sobre venta, 0–1. null sin ventas. */
  margen: number | null;
  porCobrar: number;
  porPagar: number;
  abiertas: number;
  enJuego: number;
  /** Vendidas con total pero sin costo: su utilidad saldría inflada. */
  sinCosto: Venta[];
};

export function resumir(ventas: Venta[]): Resumen {
  const v = ventas.filter(esVendida);
  const abiertas = ventas.filter(esAbierta);
  const vendido = sumar(v.map((x) => x.total));
  const costo = sumar(v.map((x) => x.costo));
  const utilidad = centimos(vendido - costo);
  return {
    viajes: v.length,
    personas: v.reduce((s, x) => s + (x.people ?? 0), 0),
    vendido,
    costo,
    utilidad,
    margen: vendido > 0 ? utilidad / vendido : null,
    porCobrar: sumar(v.map(porCobrar)),
    porPagar: sumar(v.map(porPagar)),
    abiertas: abiertas.length,
    enJuego: sumar(abiertas.map((x) => x.total)),
    sinCosto: v.filter((x) => x.total > 0 && x.costo <= 0),
  };
}

/** Los últimos `n` meses que terminan en el de `hoy`, "YYYY-MM", en orden. */
export function ultimosMeses(hoy: string, n: number): string[] {
  const [a, m] = hoy.split("-").map(Number);
  return Array.from({ length: n }, (_, i) => {
    const total = a * 12 + (m - 1) - (n - 1 - i);
    return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, "0")}`;
  });
}

const MES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
/** "2026-12" → "dic 26". */
export const nombreMes = (mes: string) => `${MES[Number(mes.slice(5, 7)) - 1]} ${mes.slice(2, 4)}`;

export type Movimiento = { fecha: string | null; eur: number };

export function cajaPorMes(entradas: Movimiento[], salidas: Movimiento[], meses: string[]) {
  const suma = (movs: Movimiento[], mes: string) => sumar(movs.filter((x) => x.fecha?.startsWith(mes)).map((x) => x.eur));
  return meses.map((mes) => ({ mes, entradas: suma(entradas, mes), salidas: suma(salidas, mes) }));
}

/** Cotizaciones creadas cada mes, y cuántas de ESAS ya son venta. */
export function cotizadasPorMes(ventas: Venta[], meses: string[]) {
  return meses.map((mes) => {
    const del = ventas.filter((v) => v.creada.startsWith(mes));
    return { mes, creadas: del.length, vendidas: del.filter(esVendida).length };
  });
}

/** Resultado por año de salida; los viajes sin fecha van aparte. */
export function porAnoDeSalida(ventas: Venta[]) {
  const grupos = new Map<string, Venta[]>();
  for (const v of ventas.filter(esVendida)) {
    const k = v.start_date?.slice(0, 4) ?? "Sin fecha";
    grupos.set(k, [...(grupos.get(k) ?? []), v]);
  }
  return [...grupos].sort(([a], [b]) => a.localeCompare(b)).map(([ano, vs]) => ({ ano, ...resumir(vs) }));
}

export function porRuta(ventas: Venta[]) {
  const grupos = new Map<string, Venta[]>();
  for (const v of ventas.filter(esVendida)) {
    const k = v.route_name ?? "Sin ruta";
    grupos.set(k, [...(grupos.get(k) ?? []), v]);
  }
  return [...grupos].map(([ruta, vs]) => ({ ruta, ...resumir(vs) })).sort((a, b) => b.vendido - a.vendido);
}

const ORIGENES: Record<string, string> = {
  interna: "Equipo", web: "Web", wordpress: "Web", baymax: "BayMax", isabel: "Isabel",
};
export function porOrigen(ventas: Venta[]) {
  const g = new Map<string, { creadas: number; vendidas: number }>();
  for (const v of ventas) {
    const k = ORIGENES[v.source ?? "interna"] ?? v.source ?? "Equipo";
    const a = g.get(k) ?? { creadas: 0, vendidas: 0 };
    a.creadas++;
    if (esVendida(v)) a.vendidas++;
    g.set(k, a);
  }
  return [...g].map(([origen, x]) => ({ origen, ...x })).sort((a, b) => b.creadas - a.creadas);
}

export type Salida = Venta & { dias: number; debe: number; pilgrim: number };

/** Viajes vendidos que salen de hoy en adelante, el más cercano primero. */
export function proximasSalidas(ventas: Venta[], hoy: string): Salida[] {
  return ventas
    .filter((v) => esVendida(v) && v.start_date && v.start_date >= hoy)
    .map((v) => ({ ...v, dias: diasEntre(hoy, v.start_date!), debe: porCobrar(v), pilgrim: porPagar(v) }))
    .sort((a, b) => a.dias - b.dias || a.code.localeCompare(b.code));
}

/** Terminaron de caminar y nadie les ha puesto «Completada». */
export function porCerrar(ventas: Venta[], hoy: string): Venta[] {
  return ventas.filter((v) => esVendida(v) && v.status !== "completada" && !!v.end_date && v.end_date < hoy);
}

/** Quién debe, lo más urgente primero: por fecha de salida, y sin fecha al final. */
export function cartera(ventas: Venta[]): Array<Venta & { debe: number }> {
  return ventas
    .map((v) => ({ ...v, debe: porCobrar(v) }))
    .filter((v) => v.debe > 0)
    .sort((a, b) => (a.start_date ?? "9999").localeCompare(b.start_date ?? "9999") || b.debe - a.debe);
}

export function pendientesPilgrim(ventas: Venta[]): Array<Venta & { falta: number }> {
  return ventas
    .map((v) => ({ ...v, falta: porPagar(v) }))
    .filter((v) => v.falta > 0)
    .sort((a, b) => (a.start_date ?? "9999").localeCompare(b.start_date ?? "9999") || b.falta - a.falta);
}
