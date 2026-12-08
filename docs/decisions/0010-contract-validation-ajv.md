---
status: proposed
date: 2026-12-06
decision-makers: planner (PBO-D4)
---

# ADR 0010: Contract validation with Ajv

Proposed with PBO-M4-4. Feedback is merged; operations (#195), product analytics v1 (#197)
and v2 follow in their own pull requests, and this ADR becomes accepted when they merge.

## Context and problem statement

Four hand-written validators (about 630 lines) re-implemented the committed assistant API JSON
Schemas. They drifted from the schemas by construction and each new field needed edits in two
places. The schemas under `contracts/assistant-api/` are already pinned by `contract:check`, so
they are the natural source of truth. The privacy rule (no prompts, answers, credentials or
unknown keys in operational payloads) must hold at every nesting level.

## Decision drivers

- The schema stays the single source of truth; no second schema language.
- Unknown keys are rejected at every level, and a missing key is rejected exactly as before.
- Behaviour must not change: every accepted and rejected input stays the same.
- No generated JavaScript (the repository keeps zero `.js` files) and no paid or remote step.
- Compile cost at first use must stay small.

## Considered options

1. Ajv 8 compiled from the committed schema at start-up through one helper (chosen).
2. Ajv standalone code generation (rejected: emits JavaScript).
3. Zod 4 (rejected: a second schema source to keep in sync).
4. Keep the hand validators (rejected: drift and volume).

## Decision outcome

`src/shared/http/contract-validator.ts` exposes `compileContract(schema, options)`: strict mode,
no defaults, no meta-schema validation (`contract:check` pins the schema bytes).

- `requireAll: true` makes every closed object require all its properties, because the hand
  validators required every key while the generated schemas leave defaulted keys optional.
- `deferFormats` names `format` keywords (`date`, `date-time`) that the caller checks in code,
  so strict mode accepts them without a formats package. The v2 report uses it because
  `day()` and `timestamp()` also reject impossible dates and clock values that the format
  keywords would let through.
- Each adapter keeps only the semantics a JSON Schema cannot express: timestamp validity,
  counter consistency, uniqueness, calendar window and aggregate totals, semantic dimension
  rules. Ajv runs with `ownProperties: true`, so inherited keys fail `required` and
  `additionalProperties` at any depth; a plain-object guard on the root also rejects non-plain
  values. Inputs come from `JSON.parse`, so nested objects are plain.

Chosen option: 1, because it keeps the committed schema as the only source and emits no
generated JavaScript.

Migration was one contract at a time against the example corpus and a differential fuzz of old
against new (no behaviour difference on JSON-shaped input).

## Consequences

- Good: a large cut in hand-written validation code; schema changes need no validator edit.
- Good: closed objects are asserted for every committed schema by a test.
- Bad: Ajv compiles with `new Function`, which is server-side only here (the adapters never run
  in a browser) and consistent across validators.
- Bad: cold compile costs CPU time at first use: operations about 35 ms warm and 55 to 65 ms cold
  on a busy machine, and the largest schema (`product-analytics-v2`) about 75 ms cold. The test
  asserts a 100 ms CPU-time ceiling per contract; the roadmap target of 50 ms is for an idle host
  and should be re-measured on CI.

## Confirmation

- `tests/unit/contract-validators.test.ts`: every object in every committed schema is closed;
  the feedback privacy property test; a per-contract cold-compile CPU-time ceiling in a fresh
  process (its `migrated` list grows as each contract's pull request merges).
- `tests/unit/operations-contract.test.ts`: the committed operations example is accepted, every
  missing key and a set of negative mutations are rejected, boundary values stay accepted,
  non-plain prototypes and inherited keys (root and nested) are rejected, and fast-check properties show no key outside the contract
  passes (root and nested).
- `tests/unit/product-analytics-contract.test.ts` and `tests/unit/product-report-contract.test.ts`:
  the same missing-key, negative-mutation, prototype and privacy-property checks for v1 and v2
  (no committed example exists for them; the existing fixture tests cover accepted inputs).
