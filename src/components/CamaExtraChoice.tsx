"use client";

import { CAMA_EXTRA_DESCUENTO, admiteCamaExtra, eurPP, precioCamaExtra } from "@/lib/quotes/precioPorPersona";

/**
 * Grupo impar (3, 5…): ¿la persona que sobra va en habitación individual o en cama extra
 * dentro de una doble? Por defecto, individual. La cama extra es el opcional de Pilgrim
 * "3ª persona en cama extra": 10 % de descuento sobre el precio por persona en doble, en
 * venta y en costo (mismo margen que la doble).
 *
 * Se usa en el asistente de cotización nueva y en el editor del expediente. No pinta nada
 * si el grupo no es impar de 3 o más.
 */
export default function CamaExtraChoice({
  people,
  camaExtra,
  onChange,
  precioDoble,
  precioIndividual,
}: {
  people: number;
  camaExtra: boolean;
  onChange: (v: boolean) => void;
  /** Precio de venta por persona en doble (el tecleado o el del catálogo). 0 = sin dato. */
  precioDoble: number;
  /** Precio de venta por persona en individual. 0 = sin dato. */
  precioIndividual: number;
}) {
  if (!admiteCamaExtra(people)) return null;
  const pct = Math.round(CAMA_EXTRA_DESCUENTO * 100);
  const extra = precioDoble > 0 ? precioCamaExtra(precioDoble) : 0;

  return (
    <fieldset className="rounded-md border border-border bg-white p-3 text-xs space-y-2">
      <legend className="px-1 text-muted">Grupo impar: ¿cómo duerme la persona que sobra?</legend>
      <label className="flex items-start gap-2 cursor-pointer">
        <input type="radio" checked={!camaExtra} onChange={() => onChange(false)} className="mt-0.5" />
        <span>
          <span className="font-medium">Habitación individual</span>
          {precioIndividual > 0 && <span className="text-muted"> · {eurPP(precioIndividual)} por persona</span>}
        </span>
      </label>
      <label className="flex items-start gap-2 cursor-pointer">
        <input type="radio" checked={camaExtra} onChange={() => onChange(true)} className="mt-0.5" />
        <span>
          <span className="font-medium">3ª persona en cama extra</span> (dentro de una doble)
          {extra > 0 && <span className="text-muted"> · {eurPP(extra)} por persona</span>}
        </span>
      </label>
      <p className="rounded bg-bosque/5 px-2 py-1 text-bosque">
        La cama extra tiene <strong>{pct} % de descuento</strong> sobre el precio por persona en doble
        {precioDoble > 0 ? ` (${eurPP(precioDoble)} → ${eurPP(extra)})` : ""}. El costo Pilgrim baja igual, así que el margen es el mismo.
      </p>
    </fieldset>
  );
}
