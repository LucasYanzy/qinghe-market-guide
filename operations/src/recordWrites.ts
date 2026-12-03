import type { Dataset, MarketRecord, RecordKind } from "../shared/domain.ts";

export type RecordWrite =
  | {
      type: "save";
      kind: RecordKind;
      record: MarketRecord;
      original?: MarketRecord;
    }
  | { type: "delete"; kind: RecordKind; original: MarketRecord }
  | { type: "import"; data: Dataset };

export type WriteResult = { ok: true } | { ok: false; message: string };
export type WriteRecords = (write: RecordWrite) => Promise<WriteResult>;

export class StaleRecordsError extends Error {
  constructor() {
    super("Records changed in another tab. Refresh before saving.");
  }
}

type RecordValue = string | number | null;
type FieldChange = {
  field: string;
  previous: RecordValue;
  latest: RecordValue;
};
export type RecordConflict =
  { type: "deleted" } | { type: "changed"; fields: FieldChange[] };

function fields(record: MarketRecord) {
  const values = new Map<string, RecordValue>();
  for (const [key, value] of Object.entries(record)) {
    if (key === "id") continue;
    if (value !== null && typeof value === "object") {
      for (const [field, amount] of Object.entries(value))
        values.set(key + "." + field, amount);
    } else values.set(key, value);
  }
  return values;
}

export function recordConflict(
  data: Dataset,
  kind: RecordKind,
  original?: MarketRecord,
): RecordConflict | null {
  if (!original) return null;
  const latest = data[kind].find((record) => record.id === original.id);
  if (!latest) return { type: "deleted" };
  if (latest === original) return null;
  const updated = fields(latest);
  const changes: FieldChange[] = [];
  for (const [field, previous] of fields(original)) {
    const value = updated.get(field) ?? null;
    if (value !== previous) changes.push({ field, previous, latest: value });
  }
  return changes.length ? { type: "changed", fields: changes } : null;
}
