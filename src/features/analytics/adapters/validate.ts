import schema from "../../../../contracts/assistant-api/product-analytics.schema.json" with {
  type: "json",
};
import type { components } from "../../../../contracts/assistant-api/product-analytics.types";
import { compileContract } from "../../../shared/http/contract-validator.ts";
import { type ProductSnapshot, validSemanticDimensions } from "../domain/models.ts";

type Wire = components["schemas"]["ProductSnapshot"];

// Structure, closed objects, enums, bounds and the fixed header values come from the committed
// schema; calendar validity, semantic dimensions, uniqueness and the total stay in code.
const conforms = compileContract(schema, { requireAll: true });

function validDay(day: string): boolean {
  return Number.isFinite(Date.parse(day)) && new Date(day).toISOString().slice(0, 10) === day;
}

export function parseProductSnapshot(value: unknown): ProductSnapshot {
  // Ajv reads inherited and non-enumerable properties; JSON bodies are plain objects.
  const proto = typeof value === "object" && value !== null ? Object.getPrototypeOf(value) : 0;
  if ((proto !== Object.prototype && proto !== null) || !conforms(value))
    throw new Error("Invalid analytics payload");
  const keys = new Set<string>();
  let total = 0;
  return {
    counts: (value as Wire).counts.map((row) => {
      if (!validDay(row.day)) throw new Error("Invalid analytics count");
      if (!validSemanticDimensions(row.event_name, row.section, row.target))
        throw new Error("Invalid analytics combination");
      const key = [row.day, row.event_name, row.section, row.locale, row.target].join("|");
      if (keys.has(key)) throw new Error("Duplicate analytics cell");
      keys.add(key);
      total += row.count;
      if (total > 70000) throw new Error("Invalid analytics total");
      return {
        day: row.day,
        eventName: row.event_name,
        section: row.section,
        locale: row.locale,
        target: row.target,
        count: row.count,
      };
    }),
  };
}
