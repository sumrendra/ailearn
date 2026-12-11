import NextAuth, { type NextAuthConfig } from "next-auth";
import Credentials from "next-auth/providers/credentials";
import { PrismaAdapter } from "@auth/prisma-adapter";
import { prisma } from "@/lib/prisma";
import bcrypt from "bcryptjs";
import { headers } from "next/headers";

/**
 * Auth.js derives `useSecureCookies` from the request URL. With NEXTAUTH_URL set
 * to the public HTTPS site, reqWithEnvURL() makes every auth action look HTTPS,
 * so cookies get `Secure` even when the browser is on http://LAN:3080 — the
 * browser then drops CSRF + session cookies and login appears to succeed client-side
 * while the server never sees a session.
 */
function resolveSecureCookies(h: Headers): boolean {
  const forwarded = h.get("x-forwarded-proto")?.split(",")[0]?.trim();
  if (forwarded) return forwarded === "https";

  const host = (h.get("x-forwarded-host") ?? h.get("host") ?? "").toLowerCase();
  if (host.includes("ailearn.sumrendra.com")) return true;

  return false;
}

/**
 * Shared login with TCF Canada (tcf.sumrendra.com): when AUTH_COOKIE_DOMAIN is set
 * (e.g. ".sumrendra.com") the session cookie is scoped to the parent domain. Both apps
 * must use the same NEXTAUTH_SECRET and cookie name — Auth.js salts the JWT with it.
 * Only applied over HTTPS; LAN/http access keeps the default host-only cookie.
 */
const COOKIE_DOMAIN = process.env.AUTH_COOKIE_DOMAIN || undefined;

function buildConfig(useSecureCookies: boolean): NextAuthConfig {
  const shareCookie = Boolean(COOKIE_DOMAIN) && useSecureCookies;
  return {
    adapter: PrismaAdapter(prisma),
    session: { strategy: "jwt" },
    secret: process.env.NEXTAUTH_SECRET ?? "dev-secret-change-in-production",
    useSecureCookies,
    ...(shareCookie
      ? {
          cookies: {
            sessionToken: {
              name: "__Secure-authjs.session-token",
              options: {
                httpOnly: true,
                sameSite: "lax" as const,
                path: "/",
                secure: true,
                domain: COOKIE_DOMAIN,
              },
            },
          },
        }
      : {}),
    pages: {
      signIn: "/login",
      error: "/login",
    },
    providers: [
      Credentials({
        name: "credentials",
        credentials: {
          email: { label: "Email", type: "email" },
          password: { label: "Password", type: "password" },
        },
        async authorize(credentials) {
          if (!credentials?.email || !credentials?.password) return null;

          const email = String(credentials.email).trim().toLowerCase();
          const user = await prisma.user.findFirst({
            where: { email: { equals: email, mode: "insensitive" } },
          });

          if (!user || !user.password) return null;

          const valid = await bcrypt.compare(
            credentials.password as string,
            user.password,
          );
          if (!valid) return null;

          return {
            id: user.id,
            email: user.email,
            name: user.name,
            image: user.image,
          };
        },
      }),
    ],
    callbacks: {
      async jwt({ token, user }) {
        if (user) token.id = user.id;
        return token;
      },
      async session({ session, token }) {
        if (token?.id) session.user.id = token.id as string;
        return session;
      },
    },
  };
}

export const { handlers, auth, signIn, signOut } = NextAuth(async (req) => {
  const h = req?.headers ?? (await headers());
  return buildConfig(resolveSecureCookies(h));
});
