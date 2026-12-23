import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";

// /cotizar es el cotizador público que enlaza caminosacro.com: no exige sesión.
// /api/wp son los endpoints del cotizador de WordPress: traen su propia
// autenticación por secreto compartido (x-cs-api-key), no sesión de usuario.
// /contrato es la firma pública del contrato: autentica por token único con
// expiración en la URL (ver src/app/contrato/[token]).
// /api/cron son los disparadores programados de n8n: autentican por secreto
// compartido (x-cron-secret), no por sesión de usuario.
// /api/agente son los endpoints con los que BayMax cotiza: secreto propio
// (x-cs-api-key vs AGENTE_API_SECRET). Sin esto el proxy los manda a /login con
// un 307 y el agente recibe una página de sesión en vez de su JSON.
// /documentacion es la documentación de viaje del peregrino: autentica por el token
// único de la URL (ver src/app/documentacion/[token]). Es el enlace que va en el correo
// y que el cliente abre durante el viaje; sin esto lo mandaría a iniciar sesión en el CRM.
// /viajero es la ficha del viajero: cada persona de un grupo completa ahí sus datos y
// autorizaciones con su token único (ver src/app/viajero/[token]). No muestra el
// contrato — en la modalidad de empresa lo firma el representante legal.
// /correo es la versión web de un correo enviado ("¿No ves bien este correo? Ábrelo
// aquí"): mismo patrón de token, y lo abre el mismo cliente sin sesión.
// /verificar es la comprobación pública de integridad de un contrato firmado: la llave
// es la propia huella SHA-256 del documento (ver src/app/verificar/[hash]).
// /c es el enlace corto de una cotización, el que se le manda al peregrino por WhatsApp:
// el código de la URL es la llave y lleva al PDF vigente (ver src/app/c/[code]).
// /manifest.webmanifest es el manifiesto de la app instalable (src/app/manifest.ts): el
// celular lo pide sin sesión al "Agregar a pantalla de inicio"; si lo mandáramos a /login
// se instalaría como un simple acceso directo, sin nombre ni iconos.
const PUBLIC_PATHS = [
  "/login", "/auth/callback", "/cotizar", "/api/wp", "/contrato",
  "/api/cron", "/api/agente", "/documentacion", "/correo", "/viajero", "/verificar", "/c",
  "/manifest.webmanifest",
];

export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll: (toSet) => {
          response = NextResponse.next({ request });
          toSet.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, options),
          );
        },
      },
    },
  );

  const { data: { user } } = await supabase.auth.getUser();

  const path = request.nextUrl.pathname;
  const isPublic = PUBLIC_PATHS.some((p) => path === p || path.startsWith(`${p}/`));

  if (!user && !isPublic) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.searchParams.set("next", path);
    return NextResponse.redirect(url);
  }

  if (user && path === "/login") {
    const url = request.nextUrl.clone();
    url.pathname = "/inicio";
    return NextResponse.redirect(url);
  }

  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.svg|.*\\.png|.*\\.jpg).*)"],
};
