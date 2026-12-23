/**
 * Lo que ve un proceso de Claude lanzado desde la plataforma. Lista BLANCA: lo que necesita
 * para arrancar y la suscripción. Con una lista negra, cada llave nueva de la plataforma
 * entraba sola hasta que alguien se acordara de excluirla.
 */
const PERMITIDAS = [
  "PATH", "HOME", "USER", "LOGNAME", "SHELL", "LANG", "LC_ALL", "TZ", "TMPDIR", "NODE_ENV",
  "NODE_EXTRA_CA_CERTS", "SSL_CERT_FILE", "CLAUDE_CODE_OAUTH_TOKEN", "CLAUDE_CONFIG_DIR",
];

export function entornoMinimo(origen: Record<string, string | undefined> = process.env): Record<string, string> {
  const env: Record<string, string> = {};
  for (const k of PERMITIDAS) {
    const v = origen[k];
    if (v !== undefined) env[k] = v;
  }
  return env;
}
