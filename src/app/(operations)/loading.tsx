import { getDocumentLocale } from "../../server/auth/session";
import { routeStateCopy, SectionSkeleton } from "../../shared/ui/route-states";

// Not a <main>: the root layout owns the single main#main (the skip link target), so this fallback
// and the page that replaces it render only content inside it.
export default async function Loading() {
  const locale = await getDocumentLocale();
  return (
    <div className="operations-shell">
      <p role="status" className="sr-only">
        {routeStateCopy[locale].loading}
      </p>
      <SectionSkeleton locale={locale} lines={2} />
      <SectionSkeleton locale={locale} lines={4} />
    </div>
  );
}
