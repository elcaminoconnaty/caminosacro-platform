import test from "node:test";
import assert from "node:assert/strict";
import { llaveTelefono, mismoTelefono } from "@/lib/telefono";
import { huellaCotizacion } from "@/lib/quotes/huella";
import { PROVEEDORES_TRM, tasaPlausible } from "@/lib/trmProveedores";
import { clienteDeCotizacion } from "@/lib/quotes/clienteDirectorio";

test("el mismo teléfono escrito de varias formas", () => {
  for (const t of ["+57 300 123 4567", "3001234567", "0057-300-1234567", "57 3001234567"]) assert.ok(mismoTelefono(t, "+573001234567"), t);
  assert.ok(!mismoTelefono("3001234567", "3001234568"));
  assert.ok(!mismoTelefono("+34 612 345 678", "612345678"), "sin indicativo no se adivina el país");
  assert.equal(llaveTelefono("12"), null);
  assert.ok(!mismoTelefono("", ""));
});

test("la huella ignora el formato y detecta el cambio", () => {
  const a = { people: 2, base_eur: "585.00", rooms_json: { dobles: 1, tipo: "hotel" }, notes: null };
  const b = { people: 2, base_eur: 585, rooms_json: { tipo: "hotel", dobles: 1 }, notes: "" };
  assert.equal(huellaCotizacion(a), huellaCotizacion(b));
  assert.notEqual(huellaCotizacion(a), huellaCotizacion({ ...a, base_eur: 586 }));
  assert.notEqual(huellaCotizacion(a), huellaCotizacion({ ...a, end_date: "2027-01-01" }));
  assert.equal(huellaCotizacion(a), huellaCotizacion({ ...a, pdf_path: "x", status: "aceptada" }));
});

test("los proveedores de tasa: formato real y basura", () => {
  const [f, e] = PROVEEDORES_TRM;
  assert.equal(f.leer([{ date: "2026-12-23", base: "EUR", quote: "COP", rate: 3710.23 }]), 3710.23);
  assert.equal(e.leer({ rates: { COP: 3683.29 } }), 3683.29);
  for (const basura of [null, {}, [], "<html>", { rates: {} }, [{ rate: "3710" }]]) {
    assert.ok(!tasaPlausible(f.leer(basura)));
    assert.ok(!tasaPlausible(e.leer(basura)));
  }
  assert.ok(!tasaPlausible(1.08) && !tasaPlausible(0) && !tasaPlausible(1e6));
});

type Fila = { id: string; full_name: string | null; phone: string | null; email: string | null; [k: string]: unknown };
function directorio(filas: Fila[]) {
  const cambios: Record<string, unknown>[] = [];
  const altas: Record<string, unknown>[] = [];
  const from = () => ({
    select: () => ({
      eq: (_c: string, v: string) => ({ maybeSingle: async () => ({ data: filas.find((f) => f.phone === v) ?? null }) }),
      like: (_c: string, v: string) => ({ limit: async () => ({ data: filas.filter((f) => f.phone?.endsWith(v.slice(1))) }) }),
    }),
    update: (c: Record<string, unknown>) => ({ eq: async () => (cambios.push(c), { error: null }) }),
    insert: (c: Record<string, unknown>) => ({ select: () => ({ single: async () => (altas.push(c), { data: { id: "nuevo" }, error: null }) }) }),
  });
  return { cliente: { from } as never, cambios, altas };
}
const CONS = { marketing_optin: true, marketing_optin_at: "x", terms_accepted_at: "x" };

test("un formulario público no puede cambiarle el correo a un cliente existente", async () => {
  const d = directorio([{ id: "1", full_name: "Ana Real", phone: "+57 300 123 4567", email: "ana@real.co" }]);
  const id = await clienteDeCotizacion(d.cliente, { nombre: "Intruso", telefono: "3001234567", correo: "malo@x.co", pais: "X", consentimientos: CONS }, { confiable: false });
  assert.equal(id, "1");
  assert.deepEqual(d.cambios, []);
  assert.deepEqual(d.altas, []);
});

test("pero sí completa lo que falta, y el equipo sí puede corregir", async () => {
  const d = directorio([{ id: "1", full_name: "Ana", phone: "3001234567", email: null }]);
  await clienteDeCotizacion(d.cliente, { nombre: "Otra", telefono: "3001234567", correo: "ana@real.co", consentimientos: CONS }, { confiable: false });
  assert.deepEqual(d.cambios, [{ email: "ana@real.co", ...CONS }]);
  await clienteDeCotizacion(d.cliente, { nombre: "Ana María", telefono: "3001234567" }, { confiable: true });
  assert.deepEqual(d.cambios[1], { full_name: "Ana María" });
});

test("alguien nuevo se crea; sin nombre no", async () => {
  const d = directorio([]);
  assert.equal(await clienteDeCotizacion(d.cliente, { nombre: "Leo", telefono: "3009998877" }, { confiable: false }), "nuevo");
  assert.equal(await clienteDeCotizacion(d.cliente, { nombre: " ", telefono: null }, { confiable: true }), null);
  assert.equal(d.altas.length, 1);
});
