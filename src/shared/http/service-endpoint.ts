/**
 * Builds the URL of one internal service route from a configured origin.
 * The origin must be a bare http(s) origin: no credentials, path, query or fragment.
 * Returns null for anything else, including unparsable input.
 */
export function serviceEndpoint(origin: string, path: string): URL | null {
  let url: URL;
  try {
    url = new URL(origin);
  } catch {
    return null;
  }
  const bare = ["http:", "https:"].includes(url.protocol) && !url.username && !url.password;
  if (!bare || url.pathname !== "/" || url.search || url.hash) return null;
  url.pathname = path;
  return url;
}
