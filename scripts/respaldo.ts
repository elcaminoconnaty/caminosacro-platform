/**
 * Copia de seguridad de Camino Sacro en este computador. El plan gratuito de Supabase no
 * guarda copias: si alguien borra algo (o entra y lo borra), esto es lo que hay.
 *
 *   npm run respaldo                 copia todo a ~/Respaldos Camino Sacro/
 *   npm run respaldo -- --probar     solo cuenta filas y archivos; no guarda nada
 *
 * Solo LEE de Supabase. Guarda todas las tablas de `comercial` en un archivo por día (conserva
 * 60) y los archivos privados (contratos, pasaportes, recibos…) una sola vez cada uno: lo que
 * se borre allá, acá se queda. La carpeta tiene datos personales y queda legible solo para el
 * dueño del computador; conviene tener FileVault encendido y no subirla a ninguna nube.
 */
import { createClient } from "@supabase/supabase-js";
import { chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { gzipSync } from "node:zlib";

const PROBAR = process.argv.includes("--probar");
const CARPETA = path.join(homedir(), "Respaldos Camino Sacro");
const CONSERVAR = 60;
const PAGINA = 1000;

const env = Object.fromEntries(
  readFileSync(path.join(__dirname, "../.env.local"), "utf8").split("\n")
    .map((l) => l.match(/^([A-Z_]+)=(.*)$/)).filter((m) => m !== null)
    .map((m) => [m[1], m[2].replace(/^["']|["']$/g, "")]),
);
const url = env.NEXT_PUBLIC_SUPABASE_URL;
const llave = env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !llave) throw new Error("Faltan las llaves de Supabase en .env.local");
const db = createClient(url, llave, { db: { schema: "comercial" }, auth: { persistSession: false } });

/** Las tablas se preguntan a la base: una tabla nueva entra sola al respaldo. */
async function tablas(): Promise<{ nombre: string; clave: string }[]> {
  const r = await fetch(`${url}/rest/v1/`, { headers: { apikey: llave, Authorization: `Bearer ${llave}`, "Accept-Profile": "comercial" } });
  if (!r.ok) throw new Error(`No pude listar las tablas (${r.status})`);
  const { definitions } = (await r.json()) as { definitions: Record<string, { properties: Record<string, { description?: string }> }> };
  return Object.entries(definitions).map(([nombre, d]) => ({
    nombre,
    clave: Object.entries(d.properties).find(([, p]) => p.description?.includes("<pk/>"))?.[0] ?? Object.keys(d.properties)[0],
  }));
}

async function filas(tabla: string, clave: string): Promise<unknown[]> {
  const todas: unknown[] = [];
  for (let desde = 0; ; desde += PAGINA) {
    const { data, error } = await db.from(tabla).select("*").order(clave).range(desde, desde + PAGINA - 1);
    if (error) throw new Error(`${tabla}: ${error.message}`);
    todas.push(...data);
    if (data.length < PAGINA) return todas;
  }
}

async function listar(bucket: string, dir = ""): Promise<string[]> {
  const rutas: string[] = [];
  for (let offset = 0; ; offset += 100) {
    const { data, error } = await db.storage.from(bucket).list(dir, { limit: 100, offset, sortBy: { column: "name", order: "asc" } });
    if (error) throw new Error(`${bucket}/${dir}: ${error.message}`);
    for (const o of data) {
      const ruta = dir ? `${dir}/${o.name}` : o.name;
      if (o.id === null) rutas.push(...(await listar(bucket, ruta)));
      else rutas.push(ruta);
    }
    if (data.length < 100) return rutas;
  }
}

function guardar(destino: string, bytes: Buffer) {
  mkdirSync(path.dirname(destino), { recursive: true, mode: 0o700 });
  // Primero a un temporal: un corte de luz no deja un respaldo a medias con nombre de bueno.
  writeFileSync(`${destino}.parcial`, bytes, { mode: 0o600 });
  renameSync(`${destino}.parcial`, destino);
}

async function main() {
  const copia: Record<string, unknown[]> = {};
  const lista = await tablas();
  for (const t of lista) copia[t.nombre] = await filas(t.nombre, t.clave);
  const total = Object.values(copia).reduce((n, f) => n + f.length, 0);
  if (!copia.quotes?.length) throw new Error("La copia salió sin cotizaciones: no la guardo encima de nada.");
  console.log(`Base: ${lista.length} tablas, ${total} filas (${copia.quotes.length} cotizaciones)`);

  if (!PROBAR) {
    mkdirSync(CARPETA, { recursive: true, mode: 0o700 });
    chmodSync(CARPETA, 0o700);
    const dia = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Bogota" }).format(new Date());
    guardar(path.join(CARPETA, "base", `${dia}.json.gz`), gzipSync(JSON.stringify(copia)));
    const viejas = readdirSync(path.join(CARPETA, "base")).filter((n) => /^\d{4}-\d{2}-\d{2}\.json\.gz$/.test(n)).sort().slice(0, -CONSERVAR);
    for (const n of viejas) unlinkSync(path.join(CARPETA, "base", n));
  }

  const { data: buckets, error } = await db.storage.listBuckets();
  if (error) throw new Error(error.message);
  let nuevos = 0;
  let hay = 0;
  const privados = await Promise.all(
    buckets.filter((b) => b.id.startsWith("comercial-")).map(async (b) => ({ id: b.id, rutas: await listar(b.id) })),
  );
  for (const b of privados) {
    for (const ruta of b.rutas) {
      hay++;
      const destino = path.join(CARPETA, "archivos", b.id, ruta);
      if (!destino.startsWith(path.join(CARPETA, "archivos", b.id) + path.sep)) continue;
      // Los PDF de cotización se regeneran sobre la misma ruta: esos se refrescan siempre.
      if (PROBAR || (existsSync(destino) && b.id !== "comercial-quotes")) continue;
      const { data, error: e } = await db.storage.from(b.id).download(ruta);
      if (e) throw new Error(`${b.id}/${ruta}: ${e.message}`);
      guardar(destino, Buffer.from(await data.arrayBuffer()));
      nuevos++;
    }
  }
  console.log(PROBAR ? `Archivos: ${hay}. Era una prueba: no guardé nada.` : `Archivos: ${hay}, copiados ahora ${nuevos}. Todo en ${CARPETA}`);
}

main().catch((e) => {
  console.error("✗ El respaldo NO se completó:", e instanceof Error ? e.message : e);
  process.exit(1);
});
