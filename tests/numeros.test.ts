import test from "node:test";
import assert from "node:assert/strict";
import { centimos, leerNumero, leerNumeroDeCampo, sumar } from "@/lib/numeros";

test("lee importes escritos como los escribe la gente", () => {
  const casos: [string, number | null][] = [
    ["1250", 1250], ["1250.5", 1250.5], ["1250,50", 1250.5], ["1.250,50", 1250.5], ["1,250.50", 1250.5],
    ["1.250.000", 1250000], ["1.250.000,75", 1250000.75], ["€ 585,00", 585], ["0,85", 0.85], ["0.125", 0.125],
    ["-20,5", -20.5], ["3710.2345", 3710.2345], ["", null], ["abc", null], ["12abc", null], ["1.2.3", null],
    ["1,2,3.4", null], [".", null], ["1e5", null],
  ];
  for (const [texto, esperado] of casos) assert.equal(leerNumero(texto), esperado, texto);
});

test("lo ambiguo se devuelve como no entendido, nunca se adivina", () => {
  assert.equal(leerNumero("1.200"), null);
  assert.equal(leerNumero("1,200"), null);
  // Un <input type=number> siempre usa el punto como decimal.
  assert.equal(leerNumeroDeCampo("1.200"), 1.2);
  assert.equal(leerNumeroDeCampo("1,200"), null);
  assert.equal(leerNumeroDeCampo("585.00"), 585);
});

test("céntimos sin la cola del binario", () => {
  assert.equal(centimos(1.005), 1.01);
  assert.equal(centimos(-1.005), -1.01);
  assert.ok(Object.is(centimos(-0.001), 0));
  assert.equal(sumar([0.1, 0.2]), 0.3);
  assert.equal(sumar(["921.00", 2149, null, undefined]), 3070);
});
