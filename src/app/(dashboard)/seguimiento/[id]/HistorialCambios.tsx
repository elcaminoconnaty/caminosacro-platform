import { createCommercialClient } from "@/lib/supabase/server";
import { describirCambio, type Cambio } from "@/lib/bitacora";

const LIMITE = 60;
const FECHA = new Intl.DateTimeFormat("es-CO", { dateStyle: "medium", timeStyle: "short", timeZone: "America/Bogota" });

/**
 * Quién cambió qué en este viaje. Lo anota la base (0062) y no se puede editar ni borrar
 * desde la plataforma, así que sirve para responder «¿por qué este total ya no es el de ayer?».
 */
export default async function HistorialCambios({ quoteId }: { quoteId: string }) {
  const supabase = await createCommercialClient();
  const [{ data, error }, { data: equipo }] = await Promise.all([
    supabase.from("bitacora").select("id,cuando,user_id,tabla,accion,antes,despues").eq("quote_id", quoteId).order("id", { ascending: false }).limit(LIMITE),
    supabase.from("equipo").select("user_id,nombre"),
  ]);
  // Sin la 0062 la tabla no existe todavía: la página sigue igual que antes.
  if (error) return null;
  const nombres = new Map((equipo ?? []).map((e) => [e.user_id as string, e.nombre as string | null]));
  const cambios = (data ?? []) as Cambio[];

  return (
    <section className="bg-bg-card border border-border rounded-xl p-5">
      <div className="flex items-baseline gap-3">
        <h2 className="font-display text-lg text-bosque">Historial de cambios</h2>
        <span className="text-xs text-muted">{cambios.length === LIMITE ? `los últimos ${LIMITE}` : cambios.length}</span>
      </div>
      {cambios.length === 0 ? (
        <p className="text-sm text-muted mt-3">Todavía no hay cambios anotados.</p>
      ) : (
        <ol className="mt-3 divide-y divide-border">
          {cambios.map((c) => {
            const { titulo, detalles } = describirCambio(c);
            return (
              <li key={c.id} className="py-2.5 text-sm">
                <div className="flex flex-wrap items-baseline justify-between gap-x-4">
                  <span className="font-medium text-bosque">{titulo}</span>
                  <span className="text-xs text-muted">
                    {FECHA.format(new Date(c.cuando))} · {c.user_id ? (nombres.get(c.user_id) ?? "alguien del equipo") : "automático"}
                  </span>
                </div>
                {detalles.length > 0 && <p className="text-xs text-muted mt-0.5 break-words">{detalles.join(" · ")}</p>}
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
