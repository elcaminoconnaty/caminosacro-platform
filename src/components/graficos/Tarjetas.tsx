import type { ReactNode } from "react";
import Link from "next/link";
import { cn } from "@/lib/cn";

/** Una cifra con su nombre y, debajo, lo que hace falta para entenderla. */
export function Cifra({ nombre, valor, pie, href, tono = "normal" }: {
  nombre: string; valor: string; pie?: ReactNode; href?: string; tono?: "normal" | "alerta" | "suave";
}) {
  const contenido = (
    <>
      <div className="text-xs text-muted">{nombre}</div>
      <div className={cn("font-display text-2xl mt-1 break-words", tono === "alerta" ? "text-red-700" : tono === "suave" ? "text-muted" : "text-bosque")}>{valor}</div>
      {pie && <div className="text-xs text-muted mt-1">{pie}</div>}
    </>
  );
  const clase = "block bg-bg-card border border-border rounded-xl px-4 py-3 min-w-0";
  return href
    ? <Link href={href} className={cn(clase, "hover:border-bosque/50 transition")}>{contenido}</Link>
    : <div className={clase}>{contenido}</div>;
}

export function Panel({ titulo, detalle, accion, children, className }: {
  titulo: string; detalle?: ReactNode; accion?: ReactNode; children: ReactNode; className?: string;
}) {
  return (
    <section className={cn("bg-bg-card border border-border rounded-xl p-4 md:p-5 min-w-0", className)}>
      <div className="flex items-start justify-between gap-3 mb-4">
        <div>
          <h2 className="font-display text-xl text-bosque leading-tight">{titulo}</h2>
          {detalle && <p className="text-xs text-muted mt-1">{detalle}</p>}
        </div>
        {accion && <div className="shrink-0 text-sm">{accion}</div>}
      </div>
      {children}
    </section>
  );
}

/** Barras horizontales de una sola serie: nombre, barra y valor siempre a la vista. */
export function Barras({ filas, vacio }: { filas: Array<{ nombre: string; valor: number; texto: string; nota?: string }>; vacio: string }) {
  const max = Math.max(0, ...filas.map((f) => f.valor));
  if (filas.length === 0) return <p className="text-sm text-muted">{vacio}</p>;
  return (
    <ul className="space-y-3">
      {filas.map((f) => (
        <li key={f.nombre}>
          <div className="flex items-baseline justify-between gap-3 text-sm">
            <span className="min-w-0 truncate" title={f.nombre}>{f.nombre}</span>
            <span className="shrink-0 font-medium tabular-nums">{f.texto}</span>
          </div>
          <div className="mt-1 h-2 rounded-r bg-taupe/50">
            <div className="h-2 rounded-r bg-serie-1" style={{ width: max > 0 && f.valor > 0 ? `max(2px, ${(f.valor / max) * 100}%)` : 0 }} />
          </div>
          {f.nota && <p className="text-xs text-muted mt-1">{f.nota}</p>}
        </li>
      ))}
    </ul>
  );
}
