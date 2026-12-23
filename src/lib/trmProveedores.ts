/** De dónde sale la tasa EUR→COP, en orden. Los dos son gratuitos y sin llave. */
export type ProveedorTRM = { nombre: string; url: string; leer: (json: unknown) => number | null };

const numero = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);

export const PROVEEDORES_TRM: ProveedorTRM[] = [
  {
    nombre: "frankfurter.dev",
    url: "https://api.frankfurter.dev/v2/rates?base=EUR&quotes=COP",
    leer: (j) => (Array.isArray(j) ? numero((j[0] as { rate?: unknown } | undefined)?.rate) : null),
  },
  {
    nombre: "open.er-api.com",
    url: "https://open.er-api.com/v6/latest/EUR",
    leer: (j) => numero((j as { rates?: { COP?: unknown } } | null)?.rates?.COP),
  },
];

/** Un proveedor que se equivoque de moneda no puede poner a 1,08 pesos el euro de un contrato. */
export function tasaPlausible(n: number | null): n is number {
  return n != null && n > 2000 && n < 10000;
}
