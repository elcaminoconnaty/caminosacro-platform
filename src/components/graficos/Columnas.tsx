"use client";

import { useState } from "react";
import { cn } from "@/lib/cn";
import { eur } from "@/lib/format";

export type Serie = { clave: string; nombre: string; color: "serie-1" | "serie-2" };
const FONDO = { "serie-1": "bg-serie-1", "serie-2": "bg-serie-2" } as const;

/** 0, 500, 1.000… : el primer tope "redondo" que cubre el máximo, en cuatro pasos. */
export function escala(max: number, entero = false): number[] {
  if (max <= 0) return [0, 1];
  const bruto = max / 4;
  const p = 10 ** Math.floor(Math.log10(bruto));
  let paso = [1, 2, 2.5, 5, 10].map((k) => k * p).find((s) => s >= bruto)!;
  if (entero) paso = Math.max(1, Math.ceil(paso));
  const n = Math.ceil(max / paso);
  return Array.from({ length: n + 1 }, (_, i) => i * paso);
}

/**
 * Columnas agrupadas por mes. Hechas con HTML y no con SVG a escala: en el celular el texto
 * conserva su tamaño. Cada mes es un botón (ratón, dedo o teclado) y debajo está la tabla
 * completa, para que ningún dato dependa de pasar el cursor.
 */
export function Columnas({
  datos, series, formato, etiqueta,
}: {
  datos: Array<{ etiqueta: string; valores: number[] }>;
  series: Serie[];
  formato: "eur" | "n";
  etiqueta: string;
}) {
  const [activo, setActivo] = useState<number | null>(null);
  const fmt = (n: number) => (formato === "eur" ? eur(n) : new Intl.NumberFormat("es-ES", { useGrouping: "always" }).format(n));
  const corto = (n: number) =>
    n >= 10_000 ? `${new Intl.NumberFormat("es-ES", { maximumFractionDigits: 1 }).format(n / 1000)}k` : new Intl.NumberFormat("es-ES", { useGrouping: "always" }).format(n);
  const marcas = escala(Math.max(0, ...datos.flatMap((d) => d.valores)), formato === "n");
  const tope = marcas[marcas.length - 1];
  const visto = activo ?? datos.length - 1;
  const d = datos[visto];

  return (
    <figure aria-label={etiqueta}>
      {/* La lectura vive arriba y no flotando: un globo tapa las barras vecinas y con el dedo no se ve. */}
      <figcaption className="flex flex-wrap items-baseline gap-x-5 gap-y-1 text-sm min-h-6" aria-live="polite">
        <span className="text-muted w-14">{d?.etiqueta}</span>
        {series.map((s, i) => (
          <span key={s.clave} className="inline-flex items-baseline gap-1.5">
            <span className={cn("inline-block w-2.5 h-2.5 rounded-sm", FONDO[s.color])} aria-hidden />
            <span className="font-medium text-fg tabular-nums">{fmt(d?.valores[i] ?? 0)}</span>
            <span className="text-muted">{s.nombre}</span>
          </span>
        ))}
      </figcaption>

      <div className="mt-3 flex gap-2">
        <div className="relative h-44 w-9 shrink-0 text-[11px] text-muted tabular-nums" aria-hidden>
          {marcas.map((m) => (
            <span key={m} className="absolute right-0 translate-y-1/2" style={{ bottom: `${(m / tope) * 100}%` }}>{corto(m)}</span>
          ))}
        </div>
        <div className="flex-1 min-w-0">
          <div className="relative h-44">
            {marcas.map((m) => (
              <div key={m} className="absolute inset-x-0 border-t border-border" style={{ bottom: `${(m / tope) * 100}%` }} aria-hidden />
            ))}
            <div className="absolute inset-0 flex">
              {datos.map((x, i) => (
                <button
                  key={x.etiqueta}
                  type="button"
                  onPointerEnter={() => setActivo(i)}
                  onPointerLeave={(e) => e.pointerType === "mouse" && setActivo(null)}
                  onFocus={() => setActivo(i)}
                  onBlur={() => setActivo(null)}
                  aria-label={`${x.etiqueta}: ${series.map((s, k) => `${s.nombre} ${fmt(x.valores[k])}`).join(", ")}`}
                  className={cn("flex-1 min-w-0 h-full flex items-end justify-center gap-0.5 px-0.5 rounded-t transition-colors", activo === i && "bg-taupe/40")}
                >
                  {series.map((s, k) => (
                    <span
                      key={s.clave}
                      className={cn("flex-1 max-w-4 rounded-t", FONDO[s.color])}
                      style={{ height: x.valores[k] > 0 ? `max(2px, ${(x.valores[k] / tope) * 100}%)` : 0 }}
                    />
                  ))}
                </button>
              ))}
            </div>
          </div>
          <div className="flex mt-1.5 text-[11px] text-muted" aria-hidden>
            {datos.map((x, i) => (
              // En el celular no caben doce: se nombra uno sí y uno no.
              <span key={x.etiqueta} className={cn("flex-1 min-w-0 text-center whitespace-nowrap", (datos.length - 1 - i) % 2 === 1 && "invisible sm:visible")}>
                {x.etiqueta.split(" ")[0]}
              </span>
            ))}
          </div>
        </div>
      </div>

      <details className="mt-3 text-sm">
        <summary className="cursor-pointer text-xs text-muted hover:text-fg w-fit py-1">Ver los números</summary>
        <div className="overflow-x-auto">
          <table className="w-full mt-2 text-sm">
            <thead className="text-xs text-muted">
              <tr>
                <th className="text-left font-medium py-1">Mes</th>
                {series.map((s) => <th key={s.clave} className="text-right font-medium py-1 pl-4">{s.nombre}</th>)}
              </tr>
            </thead>
            <tbody className="tabular-nums">
              {datos.map((x) => (
                <tr key={x.etiqueta} className="border-t border-border">
                  <td className="py-1">{x.etiqueta}</td>
                  {x.valores.map((v, i) => <td key={series[i].clave} className="text-right py-1 pl-4">{fmt(v)}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}
