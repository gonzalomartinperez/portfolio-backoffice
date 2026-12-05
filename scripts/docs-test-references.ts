// Every `tests/...` file named in the security controls map must exist, so the map cannot
// point at a test that was renamed or deleted.
export const securityControlsDocument = "docs/reference/security-controls.md";

export function missingTestReferences(source: string, exists: (file: string) => boolean): string[] {
  const references = source.match(/\btests\/[A-Za-z0-9_./-]*[A-Za-z0-9_]/g) ?? [];
  return [...new Set(references)].filter((file) => !exists(file));
}
