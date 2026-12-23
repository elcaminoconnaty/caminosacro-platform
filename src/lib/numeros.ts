/**
 * Leer un número tecleado por una persona. ÚNICO lugar que lo hace: había tres copias que
 * cambiaban la primera coma por punto, y así «1.250,00» daba NaN (se guardaba 0) y «1.200»
 * daba 1,2.
 *
 * Reglas, en formato es-CO / es-ES y también el del `<input type="number">` ("1250.50"):
 *  - Con coma Y punto, el ÚLTIMO que aparece es el decimal: "1.250,50" y "1,250.50" → 1250.5
 *  - Un separador repetido es de miles: "1.250.000" → 1250000
 *  - Uno solo con 1, 2 o más de 3 cifras detrás es decimal: "1250.5", "0,85", "3710.2345"
 *  - Uno solo con EXACTAMENTE 3 cifras detrás es ambiguo: con coma es decimal en español
 *    ("1,250" = 1,25) pero en plata nadie lo escribe así. Devuelve `null`: es mejor pedir
 *    que se aclare que adivinar mil veces mal un importe. `leerNumeroDeCampo` sí lo acepta
 *    con punto, porque el navegador normaliza los `type="number"` a punto decimal.
 */
export function leerNumero(v: unknown): number | null {
  return leer(v, false);
}

/** Para valores que vienen de un `<input type="number">`, donde el punto SIEMPRE es decimal. */
export function leerNumeroDeCampo(v: unknown): number | null {
  return leer(v, true);
}

function leer(v: unknown, puntoEsDecimal: boolean): number | null {
  if (v == null) return null;
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  const s = String(v).replace(/[\s\u00a0\u202f€$]/g, "");
  if (!s || !/^-?[\d.,]+$/.test(s) || !/\d/.test(s)) return null;

  const puntos = s.split(".").length - 1;
  const comas = s.split(",").length - 1;
  let limpio: string;

  if (puntos && comas) {
    const decimal = s.lastIndexOf(",") > s.lastIndexOf(".") ? "," : ".";
    const miles = decimal === "," ? "." : ",";
    if ((decimal === "," ? comas : puntos) > 1) return null;
    const [entera, frac] = s.split(decimal);
    if (!gruposDeMiles(entera, miles)) return null;
    limpio = `${entera.split(miles).join("")}.${frac}`;
  } else if (puntos + comas > 1) {
    const sep = puntos ? "." : ",";
    if (!gruposDeMiles(s, sep)) return null;
    limpio = s.split(sep).join("");
  } else if (puntos + comas === 1) {
    const sep = puntos ? "." : ",";
    const [entera, frac] = s.split(sep);
    const ambiguo = frac.length === 3 && !/^-?0*$/.test(entera);
    if (ambiguo && !(puntoEsDecimal && sep === ".")) return null;
    limpio = `${entera || "0"}.${frac || "0"}`;
  } else {
    limpio = s;
  }
  const n = Number(limpio);
  return Number.isFinite(n) ? n : null;
}

function gruposDeMiles(s: string, sep: string): boolean {
  const [primero, ...resto] = s.replace(/^-/, "").split(sep);
  return primero.length >= 1 && primero.length <= 3 && resto.every((g) => g.length === 3);
}

/** Redondeo a céntimos, simétrico y sin la cola del binario (1.005 → 1.01). */
export function centimos(n: number): number {
  const r = (Math.sign(n) * Math.round((Math.abs(n) + Number.EPSILON) * 100 + 1e-7)) / 100;
  return r === 0 ? 0 : r;
}

/** Suma de importes en céntimos enteros: 0.1 + 0.2 = 0.3. */
export function sumar(valores: Iterable<number | string | null | undefined>): number {
  let total = 0;
  for (const v of valores) total += Math.round((Number(v) || 0) * 100);
  return total === 0 ? 0 : total / 100;
}
