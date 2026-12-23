import test from "node:test";
import assert from "node:assert/strict";
import { cobradoEur, estadoPorCobro, estaPagado } from "@/lib/quotes/estadoCobro";
import { resolverPagoCliente } from "@/lib/quotes/pagoCliente";

const q = (status: string, total: number, cobrado: number, firmado = false) => estadoPorCobro({ status, total, cobrado, firmado });

test("el dinero mueve el estado", () => {
  assert.equal(q("enviada", 1000, 300), "pago_parcial");
  assert.equal(q("pago_parcial", 1000, 1000), "pago_completo");
  assert.equal(q("sin_enviar", 1000, 1000), "pago_completo");
  assert.equal(q("pago_completo", 1000, 1000), null);
});

test("si sube el total, deja de estar pagado", () => {
  assert.equal(q("pago_completo", 1200, 1000), "pago_parcial");
});

test("borrar el único pago devuelve la venta a lo que sí es cierto", () => {
  assert.equal(q("pago_completo", 1000, 0), "enviada");
  assert.equal(q("pago_parcial", 1000, 0, true), "aceptada");
  assert.equal(q("enviada", 1000, 0), null);
  assert.equal(q("sin_enviar", 1000, 0), null);
});

test("cancelada y completada no las toca el dinero", () => {
  assert.equal(q("cancelada", 1000, 1000), null);
  assert.equal(q("completada", 1000, 0), null);
});

test("un céntimo de redondeo no deja un viaje a medias, y sin total nada está pagado", () => {
  assert.ok(estaPagado(1000, 999.99));
  assert.ok(!estaPagado(1000, 999.98));
  assert.ok(!estaPagado(0, 0));
  assert.equal(q("enviada", 0, 100), "pago_parcial");
});

test("lo cobrado suma euros, incluidos los pagos viejos sin conversión", () => {
  assert.equal(cobradoEur([{ amount_eur: "100.10" }, { amount_eur: null, amount: "50.20", currency: "EUR" }, { amount_eur: null, amount: 200000, currency: "COP" }]), 150.3);
});

test("guardas del cobro en otra moneda", () => {
  const base = { account: null, trm: null } as const;
  assert.ok(!resolverPagoCliente({ ...base, amount: 0, currency: "EUR" }).ok);
  assert.ok(!resolverPagoCliente({ ...base, amount: -5, currency: "EUR" }).ok);
  assert.ok(!resolverPagoCliente({ ...base, amount: 400000, currency: "COP" }).ok, "pesos sin tasa");
  assert.ok(!resolverPagoCliente({ ...base, amount: 20, currency: "EUR", account: "bancolombia_naty" }).ok, "euros en cuenta en pesos");
  const r = resolverPagoCliente({ ...base, amount: 4350000, currency: "COP", trm: 4350 });
  assert.ok(r.ok && r.amountEur === 1000);
});
