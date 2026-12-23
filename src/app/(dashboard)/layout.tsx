import { Sidebar } from "@/components/shell/Sidebar";
import { BarraInferior } from "@/components/shell/BarraInferior";
import { Topbar } from "@/components/shell/Topbar";
import { createPublicSchemaClient } from "@/lib/supabase/server";
import { miembroDelEquipo } from "@/lib/seguridad/equipo";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { pedirRespaldo } from "@/lib/respaldo";

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const user = await miembroDelEquipo();
  if (!user) {
    const supabase = await createPublicSchemaClient();
    const { data } = await supabase.auth.getUser();
    if (!data.user) redirect("/login");
    return <SinAcceso email={data.user.email ?? ""} />;
  }

  after(() => pedirRespaldo(user.id)); // cuando la página ya se envió: no hace esperar a nadie

  return (
    <div className="min-h-screen flex bg-crema text-fg">
      <Sidebar />
      <div className="flex-1 flex flex-col min-w-0">
        <Topbar email={user.email ?? ""} />
        {/* En el celular: márgenes laterales más cortos y espacio abajo para la barra de pestañas. */}
        <main className="flex-1 min-w-0 px-4 md:px-6 lg:px-10 py-6 md:py-8 pb-[calc(6rem+env(safe-area-inset-bottom))] md:pb-8">{children}</main>
      </div>
      <BarraInferior email={user.email ?? ""} />
    </div>
  );
}

/** Sesión válida, pero fuera de `comercial.equipo`: no ve nada de la plataforma. */
function SinAcceso({ email }: { email: string }) {
  return (
    <main className="min-h-screen grid place-items-center bg-crema px-4 text-center">
      <div className="max-w-sm space-y-4">
        <h1 className="font-display text-2xl text-bosque">Esta cuenta no tiene acceso</h1>
        <p className="text-sm text-muted">
          Entraste como {email}, que no está en el equipo de Camino Sacro. Si crees que es un error, avísale a quien administra la plataforma.
        </p>
        <form action="/auth/signout" method="post">
          <button type="submit" className="px-4 py-2.5 rounded-md bg-bosque text-white text-sm hover:bg-bosque-medio transition">Salir</button>
        </form>
      </div>
    </main>
  );
}
