/**
 * Copia de seguridad de Camino Sacro en este computador. El plan gratuito de Supabase no
 * guarda copias: si alguien borra algo (o entra y lo borra), esto es lo que hay.
 *
 *   npm run respaldo                 copia todo a ~/Respaldos Camino Sacro/
 *   npm run respaldo -- --probar     solo cuenta filas y archivos; no guarda nada
 *   npm run respaldo -- --si-pidieron  copia solo si alguien entró desde la última (launchd)
 *
 * Los datos de verdad son SIEMPRE los de Supabase. Esto es un respaldo de una sola vía: nada en
 * la plataforma lo lee, y este script nunca escribe de vuelta.
 *
 * Solo LEE de Supabase. Guarda todas las tablas de `comercial` en un archivo por copia (cuáles
 * se conservan: respaldo_retencion.ts) y los archivos privados (contratos, pasaportes…). Lo que
 * se borre allá, acá se queda; y si un archivo cambia allá, acá queda también la versión vieja. La carpeta tiene datos personales y queda legible solo para el
 * dueño del computador; conviene tener FileVault encendido y no subirla a ninguna nube.
 */
import { createClient } from "@supabase/supabase-js";
import { execFile } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import { gzipSync } from "node:zlib";
import { copiasQueSobran, nombreDeCopia } from "./respaldo_retencion";

const PROBAR = process.argv.includes("--probar");
const CARPETA = path.join(homedir(), "Respaldos Camino Sacro");
const SI_PIDIERON = process.argv.includes("--si-pidieron");
const ULTIMO = path.join(CARPETA, "ultima-copia.json");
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

/** De a 6 a la vez: rápido sin ahogar el plan gratuito de Supabase. */
async function enParalelo<T, R>(cosas: T[], hacer: (t: T) => Promise<R>): Promise<R[]> {
  const salida: R[] = new Array(cosas.length);
  let sig = 0;
  await Promise.all(Array.from({ length: 6 }, async () => {
    while (sig < cosas.length) {
      const i = sig++;
      salida[i] = await hacer(cosas[i]);
    }
  }));
  return salida;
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

type Remoto = { ruta: string; cambio: number };

async function listar(bucket: string, dir = ""): Promise<Remoto[]> {
  const rutas: Remoto[] = [];
  for (let offset = 0; ; offset += 100) {
    const { data, error } = await db.storage.from(bucket).list(dir, { limit: 100, offset, sortBy: { column: "name", order: "asc" } });
    if (error) throw new Error(`${bucket}/${dir}: ${error.message}`);
    const ruta = (n: string) => (dir ? `${dir}/${n}` : n);
    rutas.push(...(await enParalelo(data.filter((o) => o.id === null), (o) => listar(bucket, ruta(o.name)))).flat());
    for (const o of data) {
      if (o.id === null) continue;
      rutas.push({ ruta: ruta(o.name), cambio: Date.parse(o.updated_at ?? "") || 0 });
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

/** La entrada más reciente que todavía no tiene copia; null si no hay nada pendiente. */
async function pedidoPendiente(): Promise<string | null> {
  const { data, error } = await db.from("settings").select("value").eq("key", "respaldo_pedido").maybeSingle();
  if (error) throw new Error(error.message);
  const pedido = (data?.value as { pedido_at?: string } | null)?.pedido_at ?? null;
  if (!pedido) return null;
  const hecho = existsSync(ULTIMO) ? (JSON.parse(readFileSync(ULTIMO, "utf8")) as { pedido_at: string | null }).pedido_at : null;
  return hecho && hecho >= pedido ? null : pedido;
}

async function main() {
  const inicio = new Date();
  let atiende = inicio.toISOString();
  if (SI_PIDIERON) {
    const pedido = await pedidoPendiente();
    if (!pedido) return;
    atiende = pedido;
    console.log(`\n${inicio.toLocaleString("es-CO", { timeZone: "America/Bogota" })} · alguien entró, copio`);
  }

  const copia: Record<string, unknown[]> = {};
  const lista = await tablas();
  const leidas = await enParalelo(lista, (t) => filas(t.nombre, t.clave));
  lista.forEach((t, i) => (copia[t.nombre] = leidas[i]));
  const total = Object.values(copia).reduce((n, f) => n + f.length, 0);
  if (!copia.quotes?.length) throw new Error("La copia salió sin cotizaciones: no la guardo encima de nada.");
  console.log(`Base: ${lista.length} tablas, ${total} filas (${copia.quotes.length} cotizaciones)`);

  if (!PROBAR) {
    mkdirSync(CARPETA, { recursive: true, mode: 0o700 });
    chmodSync(CARPETA, 0o700);
    guardar(path.join(CARPETA, "base", nombreDeCopia(inicio)), gzipSync(JSON.stringify(copia)));
    for (const n of copiasQueSobran(readdirSync(path.join(CARPETA, "base")))) unlinkSync(path.join(CARPETA, "base", n));
  }

  const { data: buckets, error } = await db.storage.listBuckets();
  if (error) throw new Error(error.message);
  let nuevos = 0;
  let hay = 0;
  const privados = await Promise.all(
    buckets.filter((b) => b.id.startsWith("comercial-")).map(async (b) => ({ id: b.id, rutas: await listar(b.id) })),
  );
  for (const b of privados) {
    await enParalelo(b.rutas, async ({ ruta, cambio }) => {
      hay++;
      const destino = path.join(CARPETA, "archivos", b.id, ruta);
      if (!destino.startsWith(path.join(CARPETA, "archivos", b.id) + path.sep)) return;
      const local = existsSync(destino) ? statSync(destino).mtimeMs : null;
      if (PROBAR || (local !== null && cambio <= local)) return;
      const { data, error: e } = await db.storage.from(b.id).download(ruta);
      if (e) throw new Error(`${b.id}/${ruta}: ${e.message}`);
      const bytes = Buffer.from(await data.arrayBuffer());
      // La versión anterior se aparta en vez de pisarse. Las cotizaciones no: se regeneran a
      // cada rato y sus datos ya están en la copia de la base.
      if (local !== null && b.id !== "comercial-quotes") renameSync(destino, `${destino}.hasta-${inicio.toISOString().replace(/[:.]/g, "-")}`);
      guardar(destino, bytes);
      nuevos++;
    });
  }
  if (!PROBAR) guardar(ULTIMO, Buffer.from(JSON.stringify({ pedido_at: atiende, terminada_at: new Date().toISOString(), filas: total, archivos: hay })));
  console.log(PROBAR ? `Archivos: ${hay}. Era una prueba: no guardé nada.` : `Archivos: ${hay}, copiados ahora ${nuevos}. Todo en ${CARPETA}`);
}

main().catch((e) => {
  console.error("✗ El respaldo NO se completó:", e instanceof Error ? e.message : e);
  // Una copia que falla callada es peor que no tenerla: avisa en la pantalla, una vez al día.
  if (SI_PIDIERON) {
    const marca = path.join(tmpdir(), "caminosacro-respaldo-aviso");
    if (!existsSync(marca) || Date.now() - statSync(marca).mtimeMs > 86_400_000) {
      writeFileSync(marca, "");
      execFile("osascript", ["-e", 'display notification "La copia de seguridad falló. Se reintenta sola; si se repite, avísale a Claude." with title "Camino Sacro"'], () => process.exit(1));
      return;
    }
  }
  process.exit(1);
});
