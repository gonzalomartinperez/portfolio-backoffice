import Ajv from "ajv";

type Schema = Record<string, unknown>;

/**
 * Hand validators required every declared key; the generated schemas leave defaulted keys
 * optional. Closed objects (`additionalProperties: false`) therefore require all properties, so
 * a payload missing any key is rejected exactly as before.
 */
function requireEveryKey(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(requireEveryKey);
  if (typeof node !== "object" || node === null) return node;
  const copy: Schema = Object.fromEntries(
    Object.entries(node).map(([key, value]) => [key, requireEveryKey(value)]),
  );
  const properties = copy.properties;
  if (copy.additionalProperties === false && typeof properties === "object" && properties)
    copy.required = Object.keys(properties);
  return copy;
}

/**
 * Compiles a committed JSON Schema into a boolean validator at start-up. The schema is never
 * mutated; defaults are not applied and unknown keywords fail compilation. The generated
 * schemas use only the draft-07 subset, which the default `Ajv` class (draft-07) supports.
 * Meta-schema validation is skipped (`contract:check` pins the schema bytes) to cut compile
 * cost. Compile cost is measured, not guaranteed: the roadmap target is 50 ms on an idle
 * machine, and `contract-validators.test.ts` asserts a CPU-time budget in a fresh process, with
 * headroom for busy runners (importing Ajv itself is extra).
 * `requireAll` must be set per contract, only when its hand validator required every key.
 * `deferFormats` names the `format` keywords (such as `date`) that the caller checks in code,
 * so strict mode accepts them without pulling in a formats package.
 */
export function compileContract(
  schema: Schema,
  { requireAll, deferFormats = [] }: { requireAll: boolean; deferFormats?: readonly string[] },
): (value: unknown) => boolean {
  const ajv = new Ajv({
    strict: true,
    strictTypes: false,
    useDefaults: false,
    validateSchema: false,
    // `required`, `properties` and `additionalProperties` see only own keys, so an object whose
    // keys come from its prototype chain never conforms (nested objects included).
    ownProperties: true,
    formats: Object.fromEntries(deferFormats.map((name) => [name, () => true])),
  });
  const validate = ajv.compile(requireAll ? (requireEveryKey(schema) as Schema) : schema);
  return (value) => validate(value);
}
