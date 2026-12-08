import type { ReactNode } from "react";
import { languageTag } from "../ui/intl.ts";

/**
 * The one `main#main[tabindex=-1]` of every page, the target of the skip link. It lives in the root
 * layout, next to the skip link, so it is part of the first flushed shell: the skip link works
 * with no JavaScript and while a route is still streaming behind loading.tsx. A page-level `main`
 * would exist only after its data resolved, and a hash navigation that finds no target leaves
 * focus on the link (Firefox does not retry). Pages and route states render only their content.
 */
export function MainLandmark({ locale, children }: { locale: "en" | "es"; children: ReactNode }) {
  return (
    <main id="main" tabIndex={-1} lang={languageTag(locale)}>
      {children}
    </main>
  );
}
