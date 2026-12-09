import type { Dataset } from "./domain.ts";

export const MAX_BACKUP_MIB = 16;
export const MAX_BACKUP_BYTES = MAX_BACKUP_MIB * 1024 * 1024;

export function createBackupFiles(
  data: Dataset,
  provenance: "recorded" | "synthetic",
  maxBytes = MAX_BACKUP_BYTES,
) {
  const metadata = {
    kind: "qinghe-operations-backup-v1",
    provenance,
    exported_at: new Date().toISOString(),
  };
  const empty = { sessions: [], inventory: [], quotes: [] } satisfies Dataset;
  const overhead = new Blob([JSON.stringify({ ...metadata, data: empty })])
    .size;
  const files: Blob[] = [];
  let part: Dataset = { sessions: [], inventory: [], quotes: [] };
  let bytes = overhead;
  const finishPart = () => {
    files.push(
      new Blob([JSON.stringify({ ...metadata, data: part })], {
        type: "application/json",
      }),
    );
    part = { sessions: [], inventory: [], quotes: [] };
    bytes = overhead;
  };
  const encoder = new TextEncoder();
  for (const kind of ["sessions", "inventory", "quotes"] as const) {
    for (const record of data[kind]) {
      const recordBytes = encoder.encode(JSON.stringify(record)).byteLength;
      if (overhead + recordBytes > maxBytes)
        throw new Error("A record is too large to back up.");
      if (bytes + recordBytes + Number(part[kind].length > 0) > maxBytes)
        finishPart();
      bytes += recordBytes + Number(part[kind].length > 0);
      (part[kind] as Dataset[typeof kind][number][]).push(record);
    }
  }
  finishPart();
  return files;
}
