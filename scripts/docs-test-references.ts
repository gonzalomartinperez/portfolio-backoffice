// Every `tests/...` file named in the security controls map must exist, so the map cannot
// point at a test that was renamed or deleted.
export const securityControlsDocument = "docs/reference/security-controls.md";

export function missingTestReferences(source: string, exists: (file: string) => boolean): string[] {
  // A whole token, not a prefix: globs, braces and odd characters are reported, not truncated.
  const references = (source.match(/(?<![\w./@-])tests\/[^\s`|()<>,;]+/g) ?? []).map((token) =>
    token.replace(/[#:].*$/, "").replace(/[.]+$/, ""),
  );
  return [...new Set(references)].filter((file) => !exists(file));
}
