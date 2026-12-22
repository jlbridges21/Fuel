import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { bearerToken, corsHeaders, isAppOrigin } from "@/lib/app-origin";
import { MARKETING_APEX, adminOrigin, isAdminHost, isMarketingHost } from "@/lib/site/hosts";

const PUBLIC_PATHS = ["/robots.txt", "/login", "/signup", "/forgot-password", "/auth", "/offline", "/privacy", "/support", "/unsubscribe", "/cancel-survey"];
/** Admin-host paths reachable without a session (after the /ops rewrite they are /ops/...). */
const ADMIN_PUBLIC_PATHS = ["/login", "/forgot-password", "/robots.txt", "/auth"];

/**
 * Refreshes the Supabase session cookie and performs an optimistic redirect
 * for signed-out users. Real authorization happens in route handlers and RLS.
 */
export async function proxy(request: NextRequest) {
  const host = request.headers.get("host");
  const pathname = request.nextUrl.pathname;

  // The iPhone app calls /api from its own origin with an access token. No other
  // origin gets CORS headers, so browsers block every other site.
  if (pathname.startsWith("/api/")) {
    const origin = request.headers.get("origin");
    const cors = isAppOrigin(origin) ? corsHeaders(origin!) : null;
    if (request.method === "OPTIONS") return new NextResponse(null, { status: 204, headers: cors ?? {} });
    // Token requests don't use the cookie session, so there is nothing to refresh.
    if (cors || bearerToken(request.headers.get("authorization"))) return NextResponse.next({ headers: cors ?? {} });
  }

  // pointandeat.com: the public marketing site. No auth; served from src/app/site.
  // www vs. bare domain is chosen in Vercel's domain settings (redirecting here too caused a loop).
  if (isMarketingHost(host)) {
    if (pathname.startsWith("/api/")) return NextResponse.next();
    const url = request.nextUrl.clone();
    url.pathname = pathname === "/" ? "/site" : `/site${pathname}`;
    return NextResponse.rewrite(url);
  }
  // The app host never serves the marketing pages directly.
  if (pathname === "/site" || pathname.startsWith("/site/")) {
    return NextResponse.redirect(`https://www.${MARKETING_APEX}${pathname.slice(5) || "/"}`, 308);
  }

  // admin.pointandeat.com: the founder/staff platform, served from src/app/ops.
  // API routes and the shared auth callback are not rewritten.
  const adminHost = isAdminHost(host);
  if (!adminHost && (pathname === "/ops" || pathname.startsWith("/ops/"))) {
    return NextResponse.redirect(`${adminOrigin(host, process.env.NEXT_PUBLIC_ADMIN_URL)}${pathname.slice(4) || "/"}${request.nextUrl.search}`, 307);
  }
  const adminRewrite = adminHost && !pathname.startsWith("/api/") && !pathname.startsWith("/auth/") && !pathname.startsWith("/ops");
  const makeResponse = () => {
    let res: NextResponse;
    if (adminRewrite) {
      const target = request.nextUrl.clone();
      target.pathname = pathname === "/" ? "/ops" : `/ops${pathname}`;
      res = NextResponse.rewrite(target, { request });
    } else {
      res = NextResponse.next({ request });
    }
    if (adminHost) res.headers.set("X-Robots-Tag", "noindex, nofollow");
    return res;
  };

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) {
    // Not configured yet — show the setup screen instead of crashing.
    if (request.nextUrl.pathname !== "/setup" && !request.nextUrl.pathname.startsWith("/api")) {
      return NextResponse.redirect(new URL("/setup", request.url));
    }
    return NextResponse.next();
  }

  let response = makeResponse();
  const supabase = createServerClient(url, key, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        response = makeResponse();
        cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
      },
    },
  });

  const {
    data: { user },
  } = await supabase.auth.getUser();

  const path = request.nextUrl.pathname;
  if (adminHost) {
    const opsPath = path.startsWith("/ops") ? path.slice(4) || "/" : path;
    const isAdminPublic = ADMIN_PUBLIC_PATHS.some((p) => opsPath === p || opsPath.startsWith(p + "/"));
    if (!user && !isAdminPublic && !path.startsWith("/api")) {
      const login = new URL("/login", request.url);
      if (opsPath !== "/") login.searchParams.set("next", opsPath);
      return NextResponse.redirect(login);
    }
    if (user && opsPath === "/login") return NextResponse.redirect(new URL("/", request.url));
    return response;
  }
  const isPublic = PUBLIC_PATHS.some((p) => path === p || path.startsWith(p + "/")) || path === "/setup";
  const isApi = path.startsWith("/api");

  if (!user && !isPublic && !isApi) {
    const login = new URL("/login", request.url);
    if (path !== "/") login.searchParams.set("next", path);
    return NextResponse.redirect(login);
  }
  if (user && (path === "/login" || path === "/signup")) {
    return NextResponse.redirect(new URL("/", request.url));
  }
  return response;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|icon.png|apple-touch-icon.png|icons/|sw.js|wasm/|manifest.webmanifest|.*\\.(?:png|jpg|jpeg|svg|webp|avif|gif|ico|wasm|mp4|webm|mov|woff2?)$).*)",
  ],
};
