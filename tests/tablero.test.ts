import test from "node:test";
import assert from "node:assert/strict";
import * as C from "@/lib/tablero/cifras";
import { escala } from "@/components/graficos/Columnas";

const v = (x: Partial<C.Venta>): C.Venta => ({
  id: "x", code: "CS", client_name: null, client_phone: null, client_email: null, route_name: "R", start_date: null, end_date: null,
  people: 2, status: "enviada", source: "interna", valid_until: null, creada: "2026-12-01", total: 1000, costo: 800, cobrado: 0,
  pagadoPilgrim: 0, contratos: 0, sinFirmar: 0, contratoEmpresa: false, contratoConjunto: false, ...x,
});

test("solo cuenta como venta lo vendido", () => {
  const r = C.resumir([v({}), v({ status: "aceptada" }), v({ cobrado: 200 }), v({ status: "cancelada", cobrado: 500 })]);
  assert.equal(r.viajes, 2);
  assert.equal(r.vendido, 2000);
  assert.equal(r.utilidad, 400);
  assert.equal(r.margen, 0.2);
  assert.equal(r.porCobrar, 1800);
  assert.equal(r.porPagar, 1600);
  assert.equal(r.abiertas, 1);
  assert.equal(r.enJuego, 1000);
  assert.equal(C.resumir([]).margen, null);
});

test("un pago de más no tapa la deuda de otro, y un céntimo no es deuda", () => {
  const r = C.resumir([v({ status: "pago_completo", cobrado: 1100 }), v({ status: "pago_parcial", cobrado: 400 }), v({ status: "pago_completo", cobrado: 999.99 })]);
  assert.equal(r.porCobrar, 600);
});

test("los meses cruzan el año", () => {
  assert.deepEqual(C.ultimosMeses("2026-02-15", 4), ["2025-11", "2025-12", "2026-01", "2026-02"]);
  assert.equal(C.ultimosMeses("2026-12-23", 12)[0], "2026-01");
  assert.equal(C.nombreMes("2026-12"), "dic 26");
});

test("caja por mes suma céntimos exactos", () => {
  const c = C.cajaPorMes([{ fecha: "2026-12-01", eur: 0.1 }, { fecha: "2026-12-31", eur: 0.2 }, { fecha: null, eur: 9 }], [{ fecha: "2026-11-30", eur: 5 }], ["2026-11", "2026-12"]);
  assert.deepEqual(c, [{ mes: "2026-11", entradas: 0, salidas: 5 }, { mes: "2026-12", entradas: 0.3, salidas: 0 }]);
});

test("salidas, cierres y cartera", () => {
  const vs = [
    v({ code: "A", status: "pago_parcial", cobrado: 100, start_date: "2027-01-10", end_date: "2027-01-17" }),
    v({ code: "B", status: "pago_completo", cobrado: 1000, start_date: "2026-12-23" }),
    v({ code: "C", status: "pago_completo", cobrado: 1000, start_date: "2026-10-01", end_date: "2026-10-08" }),
    v({ code: "D", start_date: "2027-01-01" }),
  ];
  assert.deepEqual(C.proximasSalidas(vs, "2026-12-23").map((x) => [x.code, x.dias, x.debe]), [["B", 0, 0], ["A", 18, 900]]);
  assert.deepEqual(C.porCerrar(vs, "2026-12-23").map((x) => x.code), ["C"]);
  assert.deepEqual(C.cartera(vs).map((x) => x.code), ["A"]);
  assert.deepEqual(C.porAnoDeSalida(vs).map((x) => [x.ano, x.viajes]), [["2026", 2], ["2027", 1]]);
});

test("el eje siempre cubre el máximo", () => {
  for (const m of [0.5, 1, 3, 7, 99, 101, 1234, 48000, 250001]) {
    const e = escala(m);
    assert.ok(e.at(-1)! >= m && e.length <= 6 && e.length >= 2, String(m));
  }
  assert.ok(escala(3, true).every(Number.isInteger));
});
