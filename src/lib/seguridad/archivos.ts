/**
 * Qué es de verdad un archivo, por sus primeros bytes. El `type` lo declara el navegador y
 * se puede escribir a mano: con eso solo, un HTML o un ejecutable entraba como "pasaporte.jpg".
 */
const TIPOS = {
  jpg: "image/jpeg", png: "image/png", webp: "image/webp", gif: "image/gif", heic: "image/heic", pdf: "application/pdf",
} as const;
export type Ext = keyof typeof TIPOS;
export type ArchivoLeido = { buffer: Buffer; ext: Ext; mime: string };

export function tipoReal(b: Buffer): Ext | null {
  const ascii = (i: number, f: number) => b.toString("latin1", i, f);
  if (b.length < 12) return null;
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "jpg";
  if (b.readUInt32BE(0) === 0x89504e47) return "png";
  if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return "webp";
  if (ascii(0, 4) === "GIF8") return "gif";
  if (ascii(4, 8) === "ftyp" && /^(heic|heix|hevc|heim|heis|mif1|msf1|heif)$/.test(ascii(8, 12))) return "heic";
  // La norma permite algo de basura antes de %PDF y hay bancos que la ponen.
  if (ascii(0, Math.min(1024, b.length)).includes("%PDF-")) return "pdf";
  return null;
}

export const PASAPORTE: readonly Ext[] = ["jpg", "png", "webp", "heic", "pdf"];
export const COMPROBANTE: readonly Ext[] = ["jpg", "png", "webp", "gif", "heic", "pdf"];
export const SOLO_PDF: readonly Ext[] = ["pdf"];
export const FOTO: readonly Ext[] = ["jpg", "png", "webp", "heic"];

export async function leerArchivo(
  archivo: File | null, admitidos: readonly Ext[], maxBytes: number,
): Promise<{ ok: true; archivo: ArchivoLeido } | { ok: false; error: string }> {
  if (!archivo || typeof archivo === "string" || archivo.size === 0) return { ok: false, error: "No llegó ningún archivo." };
  if (archivo.size > maxBytes) return { ok: false, error: `El archivo supera ${Math.round(maxBytes / 1024 / 1024)} MB.` };
  const buffer = Buffer.from(await archivo.arrayBuffer());
  const ext = tipoReal(buffer);
  if (!ext || !admitidos.includes(ext)) {
    return { ok: false, error: admitidos.length === 1 ? "El archivo no es un PDF." : `El archivo debe ser ${admitidos.includes("pdf") ? "una imagen (JPG, PNG, WebP, HEIC) o un PDF" : "una imagen (JPG, PNG, WebP o HEIC)"}.` };
  }
  return { ok: true, archivo: { buffer, ext, mime: TIPOS[ext] } };
}
