// Renamed from `middleware.ts`: the middleware file convention is deprecated
// since Next.js 16 and the file is now `proxy.ts`. next-intl still ships its
// handler under `next-intl/middleware`, which is only the import path.
import createMiddleware from "next-intl/middleware";
import { routing } from "./i18n/routing";

export default createMiddleware(routing);

export const config = {
  // Match only internationalized pathnames.
  //
  // The asset extensions are excluded so they are served as-is instead of being
  // redirected to a locale prefix. `.webmanifest` matters in particular: the
  // PWA manifest is a single origin-wide document, and a browser that follows a
  // redirect to /en/manifest.webmanifest treats the app as not installable.
  //
  // `.txt` and `.xml` are here for the same reason, for robots.txt and
  // sitemap.xml. Crawlers only ever read those two at the origin root: a 307 to
  // /en/robots.txt reads as "this site has no robots.txt", and the sitemap
  // redirect makes every URL inside it untrusted.
  //
  // `sw.js` is here for the service worker, and it is the same failure one
  // step further on: a browser will not register a worker whose script
  // answered with a redirect, so /sw.js redirected to /en/sw.js is not a
  // worker at a bad URL, it is no worker at all — and no notifications with
  // it. Named exactly rather than excluding every `.js` path, which would be
  // broader than the one file that needs it; the app's own bundles are
  // unaffected either way, since `_next/static` is already excluded above.
  matcher: [
    "/((?!api|_next/static|_next/image|sw\\.js|.*\\.(?:json|png|ico|svg|txt|xml|webmanifest)$).*)",
    "/(en|fr)/:path*",
  ],
};
