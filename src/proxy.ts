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
  "/login", "/auth/callback", "/auth/signout", "/cotizar", "/api/wp", "/contrato",
  "/api/cron", "/api/agente", "/documentacion", "/correo", "/viajero", "/verificar", "/c",
  "/manifest.webmanifest",
];

const SUPABASE = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL!).host;

/**
 * Qué puede cargar una página. Los scripts llevan un número de un solo uso que cambia en cada
 * petición: aunque alguien lograra colar un `<script>` (en el nombre de un cliente, en un
 * chat), el navegador no lo ejecuta. `frame-ancestors` impide meter la plataforma en un
 * iframe ajeno para robar clics.
 */
function politica(nonce: string): string {
  const dev = process.env.NODE_ENV === "development";
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'", // los estilos en línea de React; no ejecutan nada
    `img-src 'self' blob: data: https://${SUPABASE}`,
    `media-src 'self' blob: https://${SUPABASE}`,
    "font-src 'self' data:",
    `connect-src 'self' blob: data: https://${SUPABASE} wss://${SUPABASE}${dev ? " ws:" : ""}`,
    "frame-src 'self' blob:",
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    ...(dev ? [] : ["upgrade-insecure-requests"]),
  ].join("; ");
}

export async function proxy(request: NextRequest) {
  const path = request.nextUrl.pathname;
  const csp = politica(btoa(crypto.randomUUID()));
  // `/correo` es HTML de correo con su propia política (ver su route.ts); la API no es una página.
  const conCsp = !path.startsWith("/correo/") && !path.startsWith("/api/");

  const seguir = () => {
    const h = new Headers(request.headers);
    if (conCsp) h.set("content-security-policy", csp); // de aquí saca Next el número para sus scripts
    else h.delete("content-security-policy");
    return NextResponse.next({ request: { headers: h } });
  };
  let response = seguir();

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll: (toSet) => {
          // También en la petición: sin esto la página recibía la sesión vieja y volvía a
          // renovarla con un token ya gastado, que es como Supabase cierra sesiones solas.
          toSet.forEach(({ name, value }) => request.cookies.set(name, value));
          response = seguir();
          toSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
        },
      },
    },
  );

  const { data: { user } } = await supabase.auth.getUser();
  const isPublic = PUBLIC_PATHS.some((p) => path === p || path.startsWith(`${p}/`));

  /** Redirige sin perder las cookies de sesión que se hayan renovado en esta petición. */
  const mandarA = (destino: string, next?: string) => {
    const url = request.nextUrl.clone();
    url.pathname = destino;
    url.search = next ? `?next=${encodeURIComponent(next)}` : "";
    const r = NextResponse.redirect(url);
    response.cookies.getAll().forEach((c) => r.cookies.set(c));
    return r;
  };

  if (!user && !isPublic) {
    if (path.startsWith("/api/")) return Response.json({ error: "No autorizado" }, { status: 401 });
    return mandarA("/login", path);
  }
  if (user && path === "/login") return mandarA("/inicio");

  if (conCsp) response.headers.set("content-security-policy", csp);
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.svg|.*\\.png|.*\\.jpg).*)"],
};
