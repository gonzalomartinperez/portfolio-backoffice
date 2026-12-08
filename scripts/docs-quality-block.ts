// The README quality block quotes the coverage and mutation ratchets. This compares the quoted
// values with quality/ratchets so the README cannot drift from them.
export const readmeDocument = "README.md";

type Coverage = { floors: Record<"lines" | "statements" | "branches" | "functions", number> };
type Mutation = {
  measured: { overall: number; mutants: number };
  floors: { overall: number; permission: number };
};

const start = "<!-- quality-block:start -->";
const end = "<!-- quality-block:end -->";

function row(block: string, label: string): string | undefined {
  return block.split("\n").find((line) => line.startsWith(`| ${label} |`));
}

function quoted(line: string, pattern: RegExp): number | undefined {
  const value = pattern.exec(line)?.[1];
  return value === undefined ? undefined : Number(value.replaceAll(",", ""));
}

export function qualityBlockDrift(
  readme: string,
  coverage: Coverage,
  mutation: Mutation,
): string[] {
  const from = readme.indexOf(start);
  const to = readme.indexOf(end);
  if (from === -1 || to === -1 || to < from)
    return [`README.md lacks the ${start} ... ${end} block`];
  const block = readme.slice(from, to);
  const problems: string[] = [];
  const expect = (label: string, name: string, pattern: RegExp, actual: number) => {
    const line = row(block, label);
    const found = line === undefined ? undefined : quoted(line, pattern);
    if (found !== actual)
      problems.push(
        `README "${label}" ${name}: quotes ${found ?? "nothing"}, ratchet has ${actual}`,
      );
  };
  for (const key of ["lines", "statements", "branches", "functions"] as const)
    expect("Coverage floors", key, new RegExp(`${key} (\\d+(?:\\.\\d+)?)`), coverage.floors[key]);
  expect("Mutation ratchet", "overall floor", /overall (\d+(?:\.\d+)?)/, mutation.floors.overall);
  expect(
    "Mutation ratchet",
    "permission floor",
    /permission (\d+(?:\.\d+)?)/,
    mutation.floors.permission,
  );
  expect(
    "Mutation ratchet",
    "recorded score",
    /recorded (\d+(?:\.\d+)?) %/,
    mutation.measured.overall,
  );
  expect(
    "Mutation ratchet",
    "recorded mutants",
    /over ([\d,]+) mutants/,
    mutation.measured.mutants,
  );
  return problems;
}
