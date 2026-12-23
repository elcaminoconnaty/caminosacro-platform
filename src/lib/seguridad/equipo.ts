import "server-only";

import type { User } from "@supabase/supabase-js";
import { redirect } from "next/navigation";
import { createCommercialClient } from "@/lib/supabase/server";

/**
 * Quién puede tocar la plataforma: una sesión válida Y estar en `comercial.equipo` (0062).
 *
 * Por qué hace falta si ya hay `proxy.ts`: una Server Action se invoca con un POST a CUALQUIER
 * ruta, también a las públicas (/login, /cotizar), que el proxy deja pasar. Y una sesión sola
 * no basta: quien se registre en Supabase tendría una. La base hace la misma comprobación con
 * RLS; esto protege además lo que no pasa por RLS (correos, llave de servicio, Claude).
 */
const VIGENCIA_MS = 2 * 60_000;
const visto = new Map<string, number>();

export async function miembroDelEquipo(): Promise<User | null> {
  const supabase = await createCommercialClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return null;
  if ((visto.get(user.id) ?? 0) > Date.now()) return user;

  const { data, error } = await supabase.rpc("es_equipo");
  if (error) {
    // PGRST202 = la función no existe: la migración 0062 no se ha corrido todavía. Hasta
    // entonces rige lo de antes (sesión válida). Cualquier otro fallo cierra la puerta.
    if (error.code !== "PGRST202") {
      console.error("[equipo] no pude comprobar el acceso:", error.message);
      return null;
    }
  } else if (data !== true) {
    return null;
  }
  if (visto.size > 200) visto.clear();
  visto.set(user.id, Date.now() + VIGENCIA_MS);
  return user;
}

/** Primera línea de toda acción interna. */
export async function exigirEquipo(): Promise<User> {
  const user = await miembroDelEquipo();
  if (!user) redirect("/login");
  return user;
}

/** Lo mismo para las rutas de API: `const no = await sinAcceso(); if (no) return no;` */
export async function sinAcceso(): Promise<Response | null> {
  return (await miembroDelEquipo()) ? null : Response.json({ error: "No autorizado" }, { status: 401 });
}
