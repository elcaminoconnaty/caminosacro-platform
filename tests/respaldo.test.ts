import test from "node:test";
import assert from "node:assert/strict";
import { copiasQueSobran, nombreDeCopia } from "../scripts/respaldo_retencion";

test("la copia lleva la fecha y hora de Bogotá", () => {
  assert.equal(nombreDeCopia(new Date("2026-12-24T03:05:00Z")), "2026-12-23_2205.json.gz");
});

test("se conservan todas las de 7 días, una diaria hasta 60, y nada ajeno se toca", () => {
  const dias = Array.from({ length: 65 }, (_, i) => new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10));
  const nombres = [...dias.flatMap((d) => [`${d}_0800.json.gz`, `${d}_2000.json.gz`]), "notas.txt", "2026-01-01.json.gz"];
  const sobran = new Set(copiasQueSobran(nombres));
  const quedan = nombres.filter((n) => !sobran.has(n));
  assert.equal(quedan.length, 7 * 2 + 53 + 2);
  assert.ok(quedan.includes(`${dias[64]}_0800.json.gz`) && quedan.includes("notas.txt") && quedan.includes("2026-01-01.json.gz"));
  assert.ok(sobran.has(`${dias[10]}_0800.json.gz`) && !sobran.has(`${dias[10]}_2000.json.gz`) && sobran.has(`${dias[0]}_2000.json.gz`));
});
