/** Destino interno tras iniciar sesión. `//otro.com`, `/\otro.com` o una URL completa van a Inicio. */
export function destinoInterno(next: string | null | undefined, porDefecto = "/inicio"): string {
  if (!next || !next.startsWith("/")) return porDefecto;
  try {
    const base = "https://interno.invalid";
    const u = new URL(next, base);
    // «/.//otro.com» se normaliza a «//otro.com», que el navegador lee como otro sitio.
    return u.origin === base && !u.pathname.startsWith("//") ? u.pathname + u.search : porDefecto;
  } catch {
    return porDefecto;
  }
}

/**
 * Redirección a una ruta propia. Relativa a propósito: detrás de Railway `request.url` dice
 * `https://localhost:8080`, y armar la dirección con eso mandaba a la gente a su propio equipo.
 */
export function irA(ruta: string): Response {
  return new Response(null, { status: 303, headers: { Location: ruta } });
}

const BUCKETS_FIRMABLES = new Set([
  "comercial-quotes", "comercial-welcome", "comercial-catalogs", "comercial-receipts", "comercial-hotels",
  "comercial-hotel-fotos", "comercial-contracts", "comercial-passports", "comercial-docs",
]);

/** Parte "bucket/ruta" si es un documento que la plataforma sirve; null si no. */
export function documentoFirmable(ruta: string | null | undefined): { bucket: string; archivo: string } | null {
  const [bucket, ...resto] = String(ruta ?? "").split("/");
  if (!BUCKETS_FIRMABLES.has(bucket) || resto.length === 0) return null;
  if (resto.some((p) => p === "" || p === "." || p === "..")) return null;
  return { bucket, archivo: resto.join("/") };
}
