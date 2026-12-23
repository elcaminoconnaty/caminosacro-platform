/**
 * La misma persona escribe "+57 300 123 4567", "3001234567" o "0057-3001234567". Esta es la
 * llave para comparar: solo dígitos, sin el 00 internacional y con el 57 puesto a los móviles
 * colombianos escritos sin indicativo. `null` si no alcanza para identificar a nadie.
 */
export function llaveTelefono(v: string | null | undefined): string | null {
  const crudo = String(v ?? "").trim();
  let d = crudo.replace(/\D/g, "");
  if (d.startsWith("00")) d = d.slice(2);
  if (/^3\d{9}$/.test(d) && !crudo.startsWith("+")) d = `57${d}`;
  return d.length >= 7 ? d : null;
}

export function mismoTelefono(a: string | null | undefined, b: string | null | undefined): boolean {
  const ka = llaveTelefono(a);
  return ka !== null && ka === llaveTelefono(b);
}
