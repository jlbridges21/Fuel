import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { MARKETING_APEX, isMarketingHost } from "@/lib/site/hosts";

const PUBLIC_PATHS = ["/robots.txt", "/login", "/signup", "/forgot-password", "/auth", "/offline", "/privacy", "/support"];

/**
 * Refreshes the Supabase session cookie and performs an optimistic redirect
 * for signed-out users. Real authorization happens in route handlers and RLS.
 */
export async function proxy(request: NextRequest) {
  const host = request.headers.get("host");
  const pathname = request.nextUrl.pathname;

  // pointandeat.com: the public marketing site. No auth; served from src/app/site.
  if (isMarketingHost(host)) {
    if (host!.toLowerCase().startsWith("www.")) {
      return NextResponse.redirect(`https://${MARKETING_APEX}${pathname}${request.nextUrl.search}`, 308);
    }
    if (pathname.startsWith("/api/")) return NextResponse.next();
    const url = request.nextUrl.clone();
    url.pathname = pathname === "/" ? "/site" : `/site${pathname}`;
    return NextResponse.rewrite(url);
  }
  // The app host never serves the marketing pages directly.
  if (pathname === "/site" || pathname.startsWith("/site/")) {
    return NextResponse.redirect(`https://${MARKETING_APEX}${pathname.slice(5) || "/"}`, 308);
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) {
    // Not configured yet — show the setup screen instead of crashing.
    if (request.nextUrl.pathname !== "/setup" && !request.nextUrl.pathname.startsWith("/api")) {
      return NextResponse.redirect(new URL("/setup", request.url));
    }
    return NextResponse.next();
  }

  let response = NextResponse.next({ request });
  const supabase = createServerClient(url, key, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
      },
    },
  });

  const {
    data: { user },
  } = await supabase.auth.getUser();

  const path = request.nextUrl.pathname;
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
    "/((?!_next/static|_next/image|favicon.ico|icon.png|apple-touch-icon.png|icons/|sw.js|wasm/|manifest.webmanifest|.*\\.(?:png|jpg|jpeg|svg|webp|ico|wasm)$).*)",
  ],
};
