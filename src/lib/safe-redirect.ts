import { TCF_URL } from "./site";

/**
 * Where to send someone after signing in or up.
 * AILearn has no learner accounts; accounts exist for TCF Canada, which sends new users here to sign up.
 * A callbackUrl is honoured only if it is a relative path on this site or an https URL on sumrendra.com,
 * so a crafted link can't bounce users to another site after they log in.
 */
export function afterAuthUrl(callbackUrl: string | null | undefined): string {
  if (!callbackUrl) return TCF_URL;
  if (callbackUrl.startsWith("/") && !callbackUrl.startsWith("//") && !callbackUrl.startsWith("/\\")) return callbackUrl;
  try {
    const u = new URL(callbackUrl);
    const host = u.hostname.toLowerCase();
    if (u.protocol === "https:" && (host === "sumrendra.com" || host.endsWith(".sumrendra.com"))) return u.toString();
  } catch {
    /* not a valid absolute URL */
  }
  return TCF_URL;
}
