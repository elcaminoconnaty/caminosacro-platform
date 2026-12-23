import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Cada vez que alguien del equipo entra, se deja pedida una copia de seguridad. El Mac de Nico
 * mira esta marca cada dos minutos y hace la copia (scripts/respaldo.ts): el servidor no puede
 * escribir en un computador, así que el computador viene por ella.
 *
 * «Entrar» es abrir la plataforma tras media hora sin abrirla: la sesión dura semanas, y
 * contar solo el inicio de sesión dejaría pasar casi todas las entradas.
 */
const PAUSA_MS = 30 * 60_000;
const ultima = new Map<string, number>();

export async function pedirRespaldo(userId: string): Promise<void> {
  if (process.env.NODE_ENV !== "production") return;
  const ahora = Date.now();
  const previa = ultima.get(userId) ?? 0;
  ultima.set(userId, ahora);
  if (ahora - previa < PAUSA_MS) return;
  try {
    const { error } = await createAdminClient("comercial")
      .from("settings")
      .upsert({ key: "respaldo_pedido", value: { pedido_at: new Date(ahora).toISOString(), user_id: userId } }, { onConflict: "key" });
    if (error) throw new Error(error.message);
  } catch (e) {
    ultima.delete(userId); // que la próxima página lo vuelva a intentar
    console.error("[respaldo] no pude pedir la copia:", e);
  }
}
