import test from "node:test";
import assert from "node:assert/strict";
import { diasEntre, esFechaISO, hoyBogota, sumarDias, validezPorDefecto } from "@/lib/fechas";
import { fechaSalida } from "@/lib/quotes/fechaSalida";

test("de noche en Bogotá sigue siendo hoy, aunque en UTC ya sea mañana", () => {
  assert.equal(hoyBogota(new Date("2026-12-24T02:30:00Z")), "2026-12-23");
  assert.equal(hoyBogota(new Date("2026-12-24T05:00:00Z")), "2026-12-24");
  assert.equal(validezPorDefecto(new Date("2026-12-24T02:30:00Z")), "2027-01-22");
});

test("aritmética de calendario, con bisiestos y cambio de año", () => {
  assert.equal(sumarDias("2028-02-28", 1), "2028-02-29");
  assert.equal(sumarDias("2026-12-31", 1), "2027-01-01");
  assert.equal(sumarDias("2027-03-01", -1), "2027-02-28");
  assert.equal(diasEntre("2027-05-03", "2027-05-10"), 7);
  assert.equal(diasEntre("2027-05-10", "2027-05-03"), -7);
});

test("fechas que no existen", () => {
  assert.ok(esFechaISO("2028-02-29"));
  for (const f of ["2027-02-29", "2027-13-01", "27-01-01", "2027-1-1", "", null]) assert.ok(!esFechaISO(f), String(f));
});

test("un formulario público no acepta salidas pasadas ni absurdas", () => {
  const ok = (f: string) => fechaSalida.safeParse(f).success;
  assert.ok(ok(sumarDias(hoyBogota(), 60)));
  assert.ok(ok(hoyBogota()));
  assert.ok(!ok(sumarDias(hoyBogota(), -1)));
  assert.ok(!ok("2207-05-01"));
  assert.ok(!ok("2027-02-30"));
});
