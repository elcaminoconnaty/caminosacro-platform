import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import ts from "typescript";
import { crearLimite } from "@/lib/seguridad/limite";
import { ipDe } from "@/lib/seguridad/ip";
import { tipoReal, leerArchivo, PASAPORTE, SOLO_PDF } from "@/lib/seguridad/archivos";
import { destinoInterno, documentoFirmable } from "@/lib/seguridad/rutas";
import { entornoMinimo } from "@/lib/seguridad/entorno";
import { describirCambio } from "@/lib/bitacora";

const archivos = (dir: string): string[] =>
  readdirSync(dir).flatMap((n) => {
    const p = path.join(dir, n);
    return statSync(p).isDirectory() ? archivos(p) : [p];
  });

test("toda acción interna empieza comprobando que quien llama es del equipo", () => {
  const faltan: string[] = [];
  let total = 0;
  for (const f of archivos("src/app/(dashboard)").filter((p) => /\.tsx?$/.test(p))) {
    const texto = readFileSync(f, "utf8");
    if (!/^"use server"/.test(texto)) continue;
    const sf = ts.createSourceFile(f, texto, ts.ScriptTarget.Latest, true);
    sf.forEachChild((d) => {
      if (!ts.isFunctionDeclaration(d) || !d.body || !d.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)) return;
      total++;
      if (d.body.statements[0]?.getText() !== "await exigirEquipo();") faltan.push(`${f}: ${d.name?.text}`);
    });
  }
  assert.ok(total > 130, `solo encontré ${total}`);
  assert.deepEqual(faltan, []);
});

test("toda ruta de API tiene su puerta", () => {
  const sin = archivos("src/app/api").filter((p) => p.endsWith("route.ts"))
    .filter((p) => !/sinAcceso\(|miembroDelEquipo\(|autorizado\w*\(request\)|CRON_SECRET/.test(readFileSync(p, "utf8")));
  assert.deepEqual(sin, []);
});

test("el límite frena, se recupera y no se reinicia a punta de claves inventadas", () => {
  const supera = crearLimite(100);
  const regla = { max: 3, windowMs: 1000 };
  assert.deepEqual([1, 2, 3, 4].map(() => supera("a", regla, 0)), [false, false, false, true]);
  for (let i = 0; i < 99; i++) supera(`x${i}`, regla, 1);
  assert.equal(supera("a", regla, 2), true);
  assert.equal(supera("a", regla, 5000), false);
});

test("la IP que escribe el visitante no cuenta", () => {
  assert.equal(ipDe(new Headers({ "x-forwarded-for": "6.6.6.6, 190.1.2.3", "x-real-ip": "190.1.2.3" })), "190.1.2.3");
  assert.equal(ipDe(new Headers({ "x-forwarded-for": "6.6.6.6, 190.1.2.3" })), "190.1.2.3");
  assert.equal(ipDe(new Headers({ "x-real-ip": "<script>" })), null);
});

test("un archivo es lo que dicen sus bytes, no su nombre", async () => {
  const relleno = Buffer.alloc(32);
  assert.equal(tipoReal(Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), relleno])), "jpg");
  assert.equal(tipoReal(Buffer.concat([Buffer.from("\n%PDF-1.7"), relleno])), "pdf");
  assert.equal(tipoReal(Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from("ftypheic"), relleno])), "heic");
  const falso = new File(["<html><script>alert(1)</script></html>"], "pasaporte.jpg", { type: "image/jpeg" });
  assert.equal((await leerArchivo(falso, PASAPORTE, 1000)).ok, false);
  const jpg = new File([new Uint8Array([0xff, 0xd8, 0xff, 0xe0, ...relleno])], "a.pdf", { type: "application/pdf" });
  assert.equal((await leerArchivo(jpg, SOLO_PDF, 1000)).ok, false);
  assert.equal((await leerArchivo(jpg, PASAPORTE, 10)).ok, false);
});

test("después de entrar no se sale a otro sitio", () => {
  for (const malo of ["//malo.com", "/\\malo.com", "https://malo.com", "/.//malo.com", "/a/..//malo.com", "javascript:alert(1)", "", null]) assert.equal(destinoInterno(malo), "/inicio");
  assert.equal(destinoInterno("/seguimiento/1?foco=x"), "/seguimiento/1?foco=x");
});

test("solo se firman documentos de la plataforma", () => {
  assert.deepEqual(documentoFirmable("comercial-quotes/a/b.pdf"), { bucket: "comercial-quotes", archivo: "a/b.pdf" });
  for (const malo of ["otro/a.pdf", "comercial-quotes/../comercial-passports/x", "comercial-quotes", "", null]) assert.equal(documentoFirmable(malo), null);
});

test("al proceso de Claude no le llega ninguna llave", () => {
  const env = entornoMinimo({ PATH: "/bin", SUPABASE_SERVICE_ROLE_KEY: "x", CRON_SECRET: "x", LLAVE_NUEVA: "x", ANTHROPIC_API_KEY: "x", CLAUDE_CODE_OAUTH_TOKEN: "t" });
  assert.deepEqual(env, { PATH: "/bin", CLAUDE_CODE_OAUTH_TOKEN: "t" });
});

test("el historial se lee como una frase", () => {
  const c = describirCambio({ id: 1, cuando: "", user_id: null, tabla: "quotes", accion: "update", antes: { people: 2, fbp: "a" }, despues: { people: 3, fbp: "b" } });
  assert.deepEqual(c, { titulo: "Cambió la cotización", detalles: ["personas: 2 → 3"] });
});
