/** Destino interno tras iniciar sesión. `//otro.com`, `/\otro.com` o una URL completa van a Inicio. */
export function destinoInterno(next: string | null | undefined, porDefecto = "/inicio"): string {
  if (!next || !next.startsWith("/")) return porDefecto;
  try {
    const base = "https://interno.invalid";
    const u = new URL(next, base);
    return u.origin === base ? u.pathname + u.search : porDefecto;
  } catch {
    return porDefecto;
  }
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
