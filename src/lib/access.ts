import { ACCESS_AUD, ACCESS_TEAM_DOMAIN } from "astro:env/server";
import { createRemoteJWKSet, jwtVerify } from "jose";

let keys: ReturnType<typeof createRemoteJWKSet> | undefined;

/**
 * Whether Cloudflare Access signed this request's visitor in. Access only guards the
 * dashboard's hostname, but the Worker also answers on others, so the dashboard checks its token.
 * `pnpm dev` needs no login.
 */
export async function isSignedIn(request: Request): Promise<boolean> {
  if (import.meta.env.DEV) return true;
  const token = request.headers.get("Cf-Access-Jwt-Assertion");
  if (!token || !ACCESS_TEAM_DOMAIN || !ACCESS_AUD) return false;
  keys ??= createRemoteJWKSet(new URL("/cdn-cgi/access/certs", ACCESS_TEAM_DOMAIN));
  try {
    await jwtVerify(token, keys, { issuer: ACCESS_TEAM_DOMAIN, audience: ACCESS_AUD });
    return true;
  } catch (error) {
    console.warn(`access: rejected a token: ${error}`);
    return false;
  }
}
