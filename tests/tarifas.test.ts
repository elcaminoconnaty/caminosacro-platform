import test from "node:test";
import assert from "node:assert/strict";
import { admiteCamaExtra, precioCamaExtra, renglonesDelReparto, repartoAutomatico, textoRoomsJson, totalesDeRenglones } from "@/lib/quotes/precioPorPersona";
import { etiquetaHabitaciones, roomsJsonAMedida, totalesHabitacion, type RoomRow } from "@/lib/quotes/rooms";
import { cantidadPorDefecto, nochesDelViaje } from "@/lib/quotes/cantidadOpcional";
import { DEFAULT_SEASON_SUPPLEMENTS, detectSeason } from "@/lib/seasons";
import { quoteYear, ratesForYear } from "@/lib/pricing/year";
import { tarifarRuta } from "@/lib/quotes/tarifar";

test("nadie se queda sin cama en ningún tamaño de grupo", () => {
  for (let n = 1; n <= 30; n++)
    for (const solos of [false, true])
      for (const extra of [false, true]) {
        const r = repartoAutomatico(n, solos, extra);
        assert.equal(r.dobles * 2 + r.individuales + r.camaExtra, n, `${n} ${solos} ${extra}`);
      }
  assert.ok(!admiteCamaExtra(1) && !admiteCamaExtra(4) && admiteCamaExtra(3));
});

test("la cama extra lleva el 10 % en los dos lados", () => {
  assert.equal(precioCamaExtra(585), 526.5);
  const r = totalesDeRenglones(renglonesDelReparto("pension", 1, 0, { pension_doble: "585.00" }, { pension_doble: "468.00" }, 1));
  assert.deepEqual(r, { personas: 3, baseEur: 1696.5, costBaseEur: 1357.2 });
});

test("contrato y Pilgrim dicen la cama extra y el reparto a medida", () => {
  assert.equal(textoRoomsJson({ dobles: 1, individuales: 0, cama_extra: 1 }), "1 habitación doble + 3ª persona en cama extra");
  assert.equal(textoRoomsJson({ dobles: 2, individuales: 1 }), "2 habitaciones dobles + 1 habitación individual");
  assert.equal(textoRoomsJson(null), "");
  const filas: RoomRow[] = [
    { tipo: "pension", hab: "doble", habitaciones: 2, precio_cs: 500, precio_pilgrim: 400 },
    { tipo: "pension", hab: "triple", habitaciones: 1, precio_cs: 450, precio_pilgrim: 360 },
  ];
  assert.equal(textoRoomsJson(roomsJsonAMedida(filas)), "2 pensión doble (4 personas) + 1 pensión triple (3 personas)");
  assert.deepEqual(totalesHabitacion(filas), { habitaciones: 3, personas: 7, baseEur: 3350, costBaseEur: 2680 });
  assert.equal(etiquetaHabitaciones(filas), "Pensión · 2 dobles + 1 triple");
});

test("cantidades de los opcionales y noches", () => {
  assert.equal(nochesDelViaje("2027-05-03", "2027-05-10"), 7);
  assert.ok(cantidadPorDefecto("persona", 4, 7) === 4);
  assert.ok(cantidadPorDefecto(null, 1, null) >= 1);
});

test("la tarifa es la del año de salida, nunca la de otro", () => {
  assert.equal(quoteYear("2027-05-03"), 2027);
  const filas = [{ year: 2026, p: 1 }, { year: 2027, p: 2 }];
  assert.deepEqual(ratesForYear(filas, 2027).map((f) => f.p), [2]);
  assert.deepEqual(ratesForYear(filas, 2028), []);
});

type Precio = { modality: string; year: number; price_cs: number; price_pilgrim: number };
function base(precios: Precio[]) {
  // El cliente mínimo que usa `tarifarRuta`: pricing y settings.
  const consulta = (datos: unknown) => {
    const q: Record<string, unknown> = { then: (ok: (v: unknown) => unknown) => Promise.resolve({ data: datos }).then(ok) };
    for (const m of ["select", "eq", "in"]) q[m] = () => q;
    q.maybeSingle = async () => ({ data: null });
    return q;
  };
  return { from: (t: string) => consulta(t === "pricing" ? precios : null) } as never;
}
const P27: Precio[] = [
  { modality: "pension_doble", year: 2027, price_cs: 600, price_pilgrim: 480 },
  { modality: "pension_single", year: 2027, price_cs: 800, price_pilgrim: 640 },
];
const pedir = (personas: number, extra = {}, precios = P27, startDate = "2027-10-20") =>
  tarifarRuta(base(precios), { route: { id: "r", name: "R", days: 6 }, tipo: "pension", todosIndividuales: false, personas, startDate, ...extra } as never);

test("tarifar una ruta: pares en doble, impar en individual, total = base + suplemento", async () => {
  const r = await pedir(3);
  assert.ok(r.ok);
  assert.equal(r.tarifa.baseEur, 2 * 600 + 800);
  assert.equal(r.tarifa.costBaseEur, 2 * 480 + 640);
  assert.equal(r.tarifa.totalEur, r.tarifa.baseEur + r.tarifa.suplementoEur);
  assert.equal(r.tarifa.endDate, "2027-10-25");
  const extra = await pedir(3, { camaExtra: true });
  assert.ok(extra.ok && extra.tarifa.baseEur === 1200 + 540 && extra.tarifa.costBaseEur === 960 + 432);
});

test("sin tarifa del año no se inventa un precio", async () => {
  const r = await pedir(2, {}, P27, "2028-10-20");
  assert.ok(!r.ok && r.error === "sin_tarifas_ano");
  const vacia = await pedir(2, {}, []);
  assert.ok(!vacia.ok && vacia.error === "ruta_sin_precio");
});

test("temporada: sin fecha es regular y el recargo nunca es negativo", () => {
  assert.equal(detectSeason(null, null, DEFAULT_SEASON_SUPPLEMENTS).type, "regular");
  for (let m = 1; m <= 12; m++) {
    const f = `2027-${String(m).padStart(2, "0")}-15`;
    const s = detectSeason(f, f, DEFAULT_SEASON_SUPPLEMENTS);
    assert.ok(s.surcharge_per_person_cs >= 0 && s.surcharge_per_person_pilgrim >= 0);
    assert.ok(s.surcharge_per_person_cs >= s.surcharge_per_person_pilgrim, `${f}: vender por debajo del costo`);
  }
});
