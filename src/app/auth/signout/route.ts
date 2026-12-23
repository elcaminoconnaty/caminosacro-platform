import { irA } from "@/lib/seguridad/rutas";
import { createPublicSchemaClient } from "@/lib/supabase/server";

export async function POST() {
  const supabase = await createPublicSchemaClient();
  await supabase.auth.signOut();
  return irA("/login");
}
