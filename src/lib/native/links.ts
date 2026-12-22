/** Pages that exist on the website but not in the iPhone app. */
const WEB_ONLY = ["/admin", "/profile/support", "/ops", "/setup", "/auth", "/api", "/unsubscribe", "/cancel-survey"];

export type AppLink = { kind: "app"; path: string } | { kind: "web"; url: string } | { kind: "none" };

/**
 * Where a link from a notification or the web should open in the iPhone app:
 * a bundled page, the browser (admin pages, other sites), or nowhere (unsafe).
 */
export function resolveAppLink(link: string, webOrigin: string): AppLink {
  let u: URL;
  try {
    u = new URL(link, webOrigin);
  } catch {
    return { kind: "none" };
  }
  const local = u.origin === new URL(webOrigin).origin;
  if (!local) return u.protocol === "https:" ? { kind: "web", url: u.href } : { kind: "none" };
  if (WEB_ONLY.some((p) => u.pathname === p || u.pathname.startsWith(`${p}/`))) return { kind: "web", url: u.href };
  const meal = /^\/meal\/([^/]+)$/.exec(u.pathname);
  if (meal) {
    u.searchParams.set("id", decodeURIComponent(meal[1]));
    return { kind: "app", path: `/meal?${u.searchParams}` };
  }
  return { kind: "app", path: `${u.pathname}${u.search}` };
}
