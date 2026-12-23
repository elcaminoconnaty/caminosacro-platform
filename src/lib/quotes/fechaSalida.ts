import { z } from "zod";
import { esFechaISO, hoyBogota, sumarDias } from "@/lib/fechas";

/**
 * Fecha de salida que llega de un formulario público: existe en el calendario, no es pasada y no
 * está a más de tres años (ahí nunca habrá tarifa; es un dedo de más en el año).
 */
export const fechaSalida = z
  .string()
  .refine(esFechaISO, "La fecha no existe.")
  .refine((f) => f >= hoyBogota(), "La fecha de salida ya pasó.")
  .refine((f) => f <= sumarDias(hoyBogota(), 365 * 3), "La fecha de salida está demasiado lejos.");
