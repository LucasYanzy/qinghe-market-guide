import { useEffect, useMemo, useRef, useState } from "react";
import {
  Upload,
  Download,
  FileSpreadsheet,
  CheckCircle2,
  Database,
  NotebookPen,
  ArrowRight,
  FileCheck2,
} from "lucide-react";
import {
  type Dataset,
  type RecordKind,
  datasetSchema,
  mergeRecords,
  sales,
  summary,
} from "../shared/domain.ts";
import {
  createBackupFiles,
  MAX_BACKUP_BYTES,
  MAX_BACKUP_MIB,
} from "../shared/backup.ts";
import {
  type RawTable,
  type ImportIssue,
  type WorkbookOptions,
  ImportValidationError,
  readWorkbook,
  columnsFor,
  guessMapping,
  detectKind,
  prepareImport,
  prepareWorkbook,
  download,
  delimited,
  exportDelimited,
  today,
} from "./data";
import "./exchange.css";
import type { WriteRecords } from "./recordWrites";
type T = (a: string, b: string) => string;
const recordKinds = ["sessions", "inventory", "quotes"] as const;
const previewPageSize = 8;
export function Exchange({
  t,
  state,
  mode,
  busy,
  connected,
  exportFile,
  mutate,
  setError,
  onOpenRecords,
}: {
  t: T;
  state: Dataset;
  mode: string;
  busy: boolean;
  connected: boolean;
  exportFile: (options?: WorkbookOptions) => void;
  mutate: WriteRecords;
  setError: (s: string) => void;
  onOpenRecords: (kind: RecordKind | "overview") => void;
}) {
  const [tables, setTables] = useState<Record<string, RawTable>>({}),
    [sheet, setSheet] = useState(""),
    [file, setFile] = useState("");
  const excelFile = useRef<File | null>(null);
  const [headerOverrides, setHeaderOverrides] = useState<
    Record<string, RawTable>
  >({});
  const [backup, setBackup] = useState<{ files: Blob[]; name: string } | null>(
    null,
  );
  const [kind, setKind] = useState<RecordKind>("sessions"),
    [mapping, setMapping] = useState<Record<string, string>>({}),
    [zero, setZero] = useState(false);
  const [pendingPreview, setPreview] = useState<{
      source: Dataset;
      scope: string;
    } | null>(null),
    [saveError, setSaveError] = useState(""),
    [selectedPreviewKind, setPreviewKind] = useState<RecordKind | null>(null),
    [previewPage, setPreviewPage] = useState(0),
    [reading, setReading] = useState(false),
    [error, setLocalError] = useState(""),
    [issues, setIssues] = useState<ImportIssue[]>([]);
  const [outKind, setOutKind] = useState<RecordKind>("sessions");
  const [workbookContents, setWorkbookContents] = useState<
    "report" | "records"
  >("report");
  const [imported, setImported] = useState<Dataset | null>(null);
  const [dragging, setDragging] = useState(false);
  const feedback = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (pendingPreview || error || imported) {
      feedback.current?.scrollIntoView({ block: "nearest" });
      feedback.current?.focus({ preventScroll: true });
    }
  }, [pendingPreview, error, imported]);
  const activeTables = { ...tables, ...headerOverrides };
  const exportLocked = busy || (mode === "actual" && !connected);
  const table = Object.hasOwn(activeTables, sheet)
      ? activeTables[sheet]
      : undefined,
    columns = columnsFor(kind);
  const isExcel = file.toLowerCase().endsWith(".xlsx");
  const worksheets = Object.entries(activeTables).map(([name, source]) => ({
    name,
    count: source.rows.length,
    headerRow: source.headerRow,
    kind: detectKind(source),
  }));
  const batchSheets = isExcel
    ? worksheets.filter(
        (item): item is typeof item & { kind: RecordKind } =>
          item.kind !== null,
      )
    : [];
  const required =
    kind === "sessions"
      ? [
          "date",
          "market",
          ...(!zero
            ? [
                "cash_usd",
                "credit_usd",
                "snap_usd",
                "market_bucks_usd",
                "wic_usd",
                "other_usd",
              ]
            : []),
        ]
      : kind === "inventory"
        ? [
            "date",
            "market",
            "product",
            "unit",
            "opening",
            "received",
            "sold",
            "donated",
            "spoiled",
            "transferred",
            "closing",
          ]
        : columns.filter((key) => !["id", "source_ref", "notes"].includes(key));
  const missing = required.filter((key) => !mapping[key]);
  const label = (k: RecordKind) =>
    ({
      sessions: t("Market days", "场次"),
      inventory: t("Inventory", "库存"),
      quotes: t("Supplier quotes", "供应商报价"),
    })[k];
  function resetPreview() {
    setSaveError("");
    setImported(null);
    setPreview(null);
    setLocalError("");
    setIssues([]);
  }
  function choose(
    s: string,
    k: RecordKind = detectKind(activeTables[s]) ?? kind,
  ) {
    setSheet(s);
    setKind(k);
    setMapping(guessMapping(activeTables[s].headers, columnsFor(k)));
    setZero(false);
    resetPreview();
  }
  function review(data: Dataset, scope: string) {
    setPreviewKind(null);
    setPreviewPage(0);
    setPreview({ source: data, scope });
  }
  function fail(e: any) {
    setPreview(null);
    setLocalError(e.message);
    setIssues(e instanceof ImportValidationError ? e.issues : []);
  }
  async function useHeaderRow(row: number) {
    if (!excelFile.current || !Number.isInteger(row) || row < 1) return;
    setReading(true);
    resetPreview();
    try {
      const result = await readWorkbook(excelFile.current, mode !== "actual", {
        sheet,
        row,
      });
      const updated = result[sheet];
      setHeaderOverrides((previous) => ({ ...previous, [sheet]: updated }));
      const detected = detectKind(updated) ?? kind;
      setKind(detected);
      setMapping(guessMapping(updated.headers, columnsFor(detected)));
      setZero(false);
    } catch (e) {
      fail(e);
    } finally {
      setReading(false);
    }
  }
  function exportBackup() {
    try {
      const files = createBackupFiles(
        state,
        mode === "demo" ? "synthetic" : "recorded",
      );
      const name = `market-operations-${mode}-${today()}`;
      if (files.length === 1) {
        setBackup(null);
        download(files[0], name + ".json");
      } else {
        setBackup({ files, name });
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }
  async function load(f?: File) {
    if (!f || reading || busy) return;
    setReading(true);
    setError("");
    resetPreview();
    setTables({});
    setHeaderOverrides({});
    excelFile.current = null;
    setFile(f.name);
    try {
      if (!/\.(xlsx|csv|tsv|json)$/i.test(f.name))
        throw new Error(
          t(
            "Choose an Excel, CSV, TSV or JSON file.",
            "请选择 Excel、CSV、TSV 或 JSON 文件。",
          ),
        );
      if (f.name.toLowerCase().endsWith(".json")) {
        if (f.size > MAX_BACKUP_BYTES)
          throw new Error(
            t(
              `JSON backup files must be ${MAX_BACKUP_MIB} MiB or smaller.`,
              `每个 JSON 备份文件不能超过 ${MAX_BACKUP_MIB} MiB。`,
            ),
          );
        const v = JSON.parse(await f.text());
        if (
          v.kind !== "qinghe-operations-backup-v1" ||
          !["recorded", "synthetic"].includes(v.provenance)
        )
          throw new Error("Not a Market Operations backup");
        if (mode === "actual" && v.provenance === "synthetic")
          throw new Error(
            t(
              "Example backups cannot be imported into actual records.",
              "演示备份不能导入真实记录。",
            ),
          );
        review(
          datasetSchema.parse(v.data),
          t("Complete JSON backup", "完整 JSON 备份"),
        );
      } else {
        const result = await readWorkbook(f, mode !== "actual");
        if (f.name.toLowerCase().endsWith(".xlsx")) excelFile.current = f;
        setTables(result);
        const s =
            Object.keys(result).find((k) => detectKind(result[k])) ??
            Object.keys(result)[0],
          k = detectKind(result[s]) ?? "sessions";
        setSheet(s);
        setKind(k);
        setMapping(guessMapping(result[s].headers, columnsFor(k)));
        setZero(false);
      }
    } catch (e) {
      fail(e);
    } finally {
      setReading(false);
    }
  }
  function validate(all = false) {
    if (reading || !table) return;
    resetPreview();
    try {
      if (all) {
        const r = prepareWorkbook(activeTables, file);
        review(
          r.data,
          t("Sheets: ", "工作表：") +
            r.sheets.join(", ") +
            (r.ignored.length
              ? t(" · ignored: ", " · 已忽略：") + r.ignored.join(", ")
              : ""),
        );
      } else
        review(prepareImport(table, mapping, kind, file, zero, sheet), sheet);
    } catch (e) {
      fail(e);
    }
  }
  const validation = useMemo(() => {
    if (!pendingPreview) return null;
    try {
      const result = mergeRecords(state, pendingPreview.source);
      return {
        ok: true as const,
        preview: {
          ...pendingPreview,
          added: result.added,
          skipped: result.skipped,
          additions: {
            sessions: result.data.sessions.slice(state.sessions.length),
            inventory: result.data.inventory.slice(state.inventory.length),
            quotes: result.data.quotes.slice(state.quotes.length),
          },
        },
      };
    } catch (error) {
      return {
        ok: false as const,
        message: error instanceof Error ? error.message : String(error),
      };
    }
  }, [pendingPreview, state]);
  const preview = validation?.ok ? validation.preview : null;
  const additions = preview?.additions ?? imported;
  const impact = useMemo(() => {
    if (!additions?.sessions.length) return null;
    const { held, total, days } = summary(additions.sessions);
    return {
      sales: new Intl.NumberFormat("en-US", {
        style: "currency",
        currency: "USD",
      }).format(total / 100),
      held: held.length,
      days,
      cancelled: additions.sessions.length - held.length,
    };
  }, [additions]);
  const salesImpact = impact && (
    <div className="sales-impact">
      <div>
        <b>{t("Sales from new sessions", "新增场次销售额")}</b>
        <small>
          {t(
            `${impact.held} held · ${impact.days} market ${impact.days === 1 ? "day" : "days"} · ${impact.cancelled} cancelled`,
            `已开市 ${impact.held} 场 · ${impact.days} 个开市日 · 取消 ${impact.cancelled} 场`,
          )}
        </small>
      </div>
      <strong>{impact.sales}</strong>
    </div>
  );
  const previewKind =
    selectedPreviewKind ??
    recordKinds.find((kind) => preview?.additions[kind].length) ??
    "sessions";
  const previewRows = preview?.additions[previewKind] ?? [];
  const shownPage = Math.min(
    previewPage,
    Math.max(0, Math.ceil(previewRows.length / previewPageSize) - 1),
  );
  const previewStart = shownPage * previewPageSize;
  return (
    <div className="exchange-grid">
      <section className="card import-card">
        <div className="card-head">
          <div>
            <h2>{t("Import a spreadsheet", "导入表格")}</h2>
            <p>
              {t(
                `Excel (.xlsx), CSV and TSV up to 8 MiB, or JSON backup files up to ${MAX_BACKUP_MIB} MiB each.`,
                `Excel（.xlsx）、CSV 和 TSV 最大 8 MiB，每个 JSON 备份文件最大 ${MAX_BACKUP_MIB} MiB。`,
              )}
            </p>
          </div>
          <FileSpreadsheet size={27} />
        </div>
        <label
          className={`upload-zone ${dragging ? "is-dragging" : ""} ${file ? "has-file" : ""}`}
          onDragOver={(event) => {
            event.preventDefault();
            if (!reading && !busy) setDragging(true);
          }}
          onDragLeave={(event) => {
            if (
              !event.currentTarget.contains(event.relatedTarget as Node | null)
            )
              setDragging(false);
          }}
          onDrop={(event) => {
            event.preventDefault();
            setDragging(false);
            if (reading || busy || !event.dataTransfer.files.length) return;
            if (event.dataTransfer.files.length === 1)
              void load(event.dataTransfer.files[0]);
            else {
              resetPreview();
              setLocalError(
                t("Choose one file at a time.", "请一次选择一个文件。"),
              );
            }
          }}
        >
          <span className="upload-icon">
            <Upload size={23} />
          </span>
          <b>
            {reading
              ? t("Reading file…", "读取中…")
              : file
                ? t("Replace file", "更换文件")
                : t("Choose your file", "选择文件")}
          </b>
          <span>
            {t("Drop a file here, or click to browse", "拖入文件，或点击选择")}
          </span>
          <input
            aria-label={t("Import file", "导入文件")}
            type="file"
            accept=".csv,.tsv,.xlsx,.json"
            onChange={(event) => {
              void load(event.currentTarget.files?.[0]);
              event.currentTarget.value = "";
            }}
            disabled={reading || busy}
          />
        </label>
        {file && (
          <div className="import-file-summary">
            <FileSpreadsheet size={20} aria-hidden="true" />
            <span>
              <b>{file}</b>
              {!!worksheets.length && (
                <small>
                  {isExcel
                    ? t(
                        worksheets.length === 1
                          ? "1 readable worksheet"
                          : `${worksheets.length} readable worksheets`,
                        `${worksheets.length} 张可读取的工作表`,
                      )
                    : `${worksheets[0].count} ${t("rows", "行")}`}
                </small>
              )}
            </span>
            <button
              className="text-btn"
              disabled={reading || busy}
              onClick={() => {
                setTables({});
                setHeaderOverrides({});
                excelFile.current = null;
                setSheet("");
                setFile("");
                setMapping({});
                setZero(false);
                resetPreview();
              }}
            >
              {t("Clear file", "清除文件")}
            </button>
          </div>
        )}
        <p className="form-help import-merge-help">
          {t(
            "Identical records are skipped. Resolve conflicting records before importing.",
            "相同记录会自动跳过。有冲突时，请先核对并修正原记录或表格。",
          )}
        </p>
        {table && (
          <>
            {!!batchSheets.length && (
              <section className="batch-import">
                <h3>
                  <FileCheck2 size={18} />
                  {t("Workbook detected", "已识别工作簿")}
                </h3>
                <ul className="import-sheet-list">
                  {batchSheets.map((item) => (
                    <li key={item.name}>
                      <b>{item.name}</b>
                      <small>
                        {item.name.toLowerCase() !==
                          label(item.kind).toLowerCase() &&
                          `${label(item.kind)} · `}
                        {t(
                          item.count === 1 ? "1 row" : `${item.count} rows`,
                          `${item.count} 行`,
                        )}
                        {(item.headerRow ?? 1) > 1 &&
                          t(
                            ` · header row ${item.headerRow}`,
                            ` · 第 ${item.headerRow} 行为表头`,
                          )}
                      </small>
                    </li>
                  ))}
                </ul>
                {worksheets.length > batchSheets.length && (
                  <details className="excluded-sheets">
                    <summary>
                      {t(
                        "Sheets excluded from batch import",
                        "整批导入时跳过的工作表",
                      )}
                    </summary>
                    <p>
                      {worksheets
                        .filter((item) => !item.kind)
                        .map((item) => item.name)
                        .join(" · ")}
                    </p>
                  </details>
                )}
                <button
                  className="btn primary"
                  disabled={busy || reading}
                  onClick={() => validate(true)}
                >
                  {t("Validate all record sheets", "校验所有记录表")}
                  <ArrowRight size={16} />
                </button>
                <p className="form-help">
                  {t(
                    "Batch validation uses the selected header rows and automatic column matching. Use the single-sheet preview for custom mappings.",
                    "整批校验使用已选表头，自动匹配列名。手动映射列名时，请用单表校验并预览。",
                  )}
                </p>
              </section>
            )}
            <details className="manual-import" open={!batchSheets.length}>
              <summary>
                {t("Map columns for one sheet", "单表列名映射")}
              </summary>
              <fieldset
                disabled={busy || reading}
                className="manual-import-fields"
              >
                <div className="form-grid">
                  <label className="field">
                    {t("Worksheet", "工作表")}
                    <select
                      value={sheet}
                      onChange={(e) => choose(e.target.value)}
                    >
                      {Object.keys(tables).map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="field">
                    {t("Record type", "记录类型")}
                    <select
                      value={kind}
                      onChange={(e) =>
                        choose(sheet, e.target.value as RecordKind)
                      }
                    >
                      {recordKinds.map((k) => (
                        <option key={k} value={k}>
                          {label(k)}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                {isExcel && table.headerRow && (
                  <form
                    key={sheet}
                    className="form-grid"
                    onSubmit={(event) => {
                      event.preventDefault();
                      const row = new FormData(event.currentTarget).get(
                        "headerRow",
                      );
                      void useHeaderRow(Number(row));
                    }}
                  >
                    <label className="field">
                      {t("Header row", "表头行号")}
                      <input
                        name="headerRow"
                        type="number"
                        min={1}
                        step={1}
                        defaultValue={table.headerRow}
                        required
                      />
                    </label>
                    <button type="submit" className="btn secondary">
                      {t("Use header row", "使用此表头")}
                    </button>
                  </form>
                )}
                <details className="source-preview">
                  <summary>
                    {t("Preview source rows", "查看原表样例")} · {sheet}
                    {table.headerRow &&
                      t(
                        ` · header row ${table.headerRow}`,
                        ` · 第 ${table.headerRow} 行为表头`,
                      )}
                  </summary>
                  <p className="form-help">
                    {t(
                      "First 3 data rows, before column mapping.",
                      "列名映射前的前三条数据。",
                    )}
                  </p>
                  <div
                    className="table-scroll"
                    role="region"
                    aria-label={t("Worksheet sample", "工作表样例")}
                    tabIndex={0}
                  >
                    <table>
                      <thead>
                        <tr>
                          <th scope="col">{t("Row", "行")}</th>
                          {table.headers.map((header) => (
                            <th key={header} scope="col">
                              {header}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {table.rows.slice(0, 3).map((row, i) => (
                          <tr key={i}>
                            <th scope="row">
                              {table.rowNumbers?.[i] ?? i + 2}
                            </th>
                            {table.headers.map((header) => (
                              <td key={header}>{row[header] || "—"}</td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </details>
                <div
                  className={`mapping-progress ${missing.length ? "needs-attention" : ""}`}
                  aria-live="polite"
                >
                  <b>
                    {Object.values(mapping).filter(Boolean).length} /{" "}
                    {columns.length} {t("fields mapped", "个字段已映射")}
                  </b>
                  <p>
                    {missing.length
                      ? `${t("Required fields still needed: ", "仍需映射的必填字段：")}${missing.join(", ")}`
                      : t(
                          "Required columns are mapped. Validate to check every row.",
                          "必填列已映射，请校验每一行的内容。",
                        )}
                  </p>
                </div>
                <div className="mapping-list">
                  {columns.map((c) => (
                    <label key={c}>
                      <span>
                        {c}
                        <small>
                          {c.endsWith("_usd") ? "USD · " : ""}
                          {required.includes(c)
                            ? t("Required", "必填")
                            : t("Optional / default", "选填 / 有默认值")}
                        </small>
                        {mapping[c] && (
                          <small>
                            {t("Sample: ", "样例：")}
                            {table.rows[0]?.[mapping[c]] || t("Blank", "空白")}
                          </small>
                        )}
                      </span>
                      <ArrowRight size={13} />
                      <select
                        aria-label={"Map " + c}
                        value={mapping[c] ?? ""}
                        onChange={(e) => {
                          setMapping({ ...mapping, [c]: e.target.value });
                          resetPreview();
                        }}
                      >
                        <option value="">{t("Not mapped", "未映射")}</option>
                        {table.headers.map((h) => (
                          <option
                            key={h}
                            value={h}
                            disabled={Object.entries(mapping).some(
                              ([key, value]) => key !== c && value === h,
                            )}
                          >
                            {h}
                          </option>
                        ))}
                      </select>
                    </label>
                  ))}
                </div>
                <p className="form-help">
                  {t(
                    "Use Excel dates or YYYY-MM-DD. Leave unknown costs and transactions blank.",
                    "日期可使用 Excel 日期或 YYYY-MM-DD。未知成本和交易笔数请留空。",
                  )}
                </p>
                {kind === "sessions" && (
                  <label className="check-label">
                    <input
                      type="checkbox"
                      checked={zero}
                      onChange={(e) => {
                        setZero(e.target.checked);
                        resetPreview();
                      }}
                    />
                    {t(
                      "I confirm that payment methods without mapped columns were not used (0).",
                      "我确认未映射的支付方式没有使用（金额为 0）。",
                    )}
                  </label>
                )}
                <button
                  className="btn secondary"
                  disabled={busy}
                  onClick={() => validate()}
                >
                  {t("Validate & preview", "校验并预览")}
                  <ArrowRight size={16} />
                </button>
              </fieldset>
            </details>
          </>
        )}
        <div className="import-feedback" ref={feedback} tabIndex={-1}>
          {imported && (
            <section
              className="import-complete"
              aria-label={t("Import complete", "导入完成")}
            >
              <h3>
                <CheckCircle2 size={18} />
                {t("Records saved. What next?", "记录已保存，接着做什么？")}
              </h3>
              {salesImpact}
              <div className="button-row">
                {!!imported.sessions.length && (
                  <button
                    className="btn primary"
                    onClick={() => onOpenRecords("overview")}
                  >
                    {t("View updated overview", "查看更新后的概览")}
                    <ArrowRight size={14} />
                  </button>
                )}
                {!!imported.sessions.length && (
                  <button
                    className="btn secondary"
                    onClick={() => onOpenRecords("sessions")}
                  >
                    {t("View market log", "查看场次记录")}
                    <ArrowRight size={14} />
                  </button>
                )}
                {!!imported.inventory.length && (
                  <button
                    className="btn secondary"
                    onClick={() => onOpenRecords("inventory")}
                  >
                    {t("View inventory", "查看库存流水")}
                    <ArrowRight size={14} />
                  </button>
                )}
                {!!imported.quotes.length && (
                  <button
                    className="btn secondary"
                    onClick={() => onOpenRecords("quotes")}
                  >
                    {t("Compare supplier quotes", "比较供应商报价")}
                    <ArrowRight size={14} />
                  </button>
                )}
              </div>
            </section>
          )}
          {error && (
            <div className="alert error" role="alert">
              {error}
            </div>
          )}
          {!!issues.length && (
            <div className="import-errors">
              <button
                className="btn secondary"
                onClick={() =>
                  download(
                    new Blob(
                      [
                        delimited(
                          ["sheet", "row", "error"],
                          issues.map((i) => [i.sheet, i.row, i.message]),
                        ),
                      ],
                      { type: "text/csv;charset=utf-8" },
                    ),
                    `import-errors-${today()}.csv`,
                  )
                }
              >
                <Download size={16} />
                {t("Download error report", "下载错误清单")} ({issues.length})
              </button>
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>{t("Sheet", "工作表")}</th>
                      <th>{t("Row", "行")}</th>
                      <th>{t("Error", "错误")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {issues.slice(0, 50).map((i, n) => (
                      <tr key={n}>
                        <td>{i.sheet}</td>
                        <td>{i.row}</td>
                        <td>{i.message}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="form-help">
                {t(
                  "Showing first 50 errors; download contains every error. No rows have been saved.",
                  "最多显示 50 项，下载包含全部错误。尚未保存任何行。",
                )}
              </p>
            </div>
          )}
          {validation?.ok === false && (
            <div className="alert error" role="alert">
              {validation.message}
            </div>
          )}
          {preview && (
            <div className="preview-box">
              <h3>
                <CheckCircle2 size={18} />
                {t("Ready to review", "待核对导入")}
              </h3>
              <p>
                {file}
                {preview.scope !== file && " · " + preview.scope}
              </p>
              <div className="import-totals">
                <b>
                  {preview.added} {t("to add", "条新增")}
                </b>
                <span>
                  {preview.skipped} {t("duplicates to skip", "条相同记录跳过")}
                </span>
              </div>
              {salesImpact}
              {saveError && (
                <div className="alert error" role="alert">
                  {saveError}
                </div>
              )}
              {preview.added > 0 ? (
                <>
                  <fieldset className="preview-kinds">
                    <legend>
                      {t("New records by type", "按类型核对新增记录")}
                    </legend>
                    {recordKinds
                      .filter((k) => preview.source[k].length)
                      .map((k) => (
                        <label key={k}>
                          <input
                            type="radio"
                            name="import-preview-kind"
                            checked={previewKind === k}
                            onChange={() => {
                              setPreviewKind(k);
                              setPreviewPage(0);
                            }}
                          />
                          {label(k)} <b>{preview.additions[k].length}</b>
                        </label>
                      ))}
                  </fieldset>
                  {previewRows.length > 0 ? (
                    <>
                      <div
                        className="table-scroll"
                        role="region"
                        tabIndex={0}
                        aria-label={t("New records", "新增记录")}
                      >
                        <table>
                          <thead>
                            <tr>
                              <th scope="col">{t("Date", "日期")}</th>
                              <th scope="col">
                                {previewKind === "quotes"
                                  ? t("Supplier", "供应商")
                                  : t("Market / session", "点位 / 场次")}
                              </th>
                              <th scope="col">
                                {previewKind === "sessions"
                                  ? t("Sales", "销售")
                                  : t("Product / unit", "商品 / 单位")}
                              </th>
                            </tr>
                          </thead>
                          <tbody>
                            {previewRows
                              .slice(
                                previewStart,
                                previewStart + previewPageSize,
                              )
                              .map((r) => (
                                <tr key={r.id}>
                                  <td>{r.date}</td>
                                  <td>
                                    {"supplier" in r
                                      ? r.supplier
                                      : `${r.market} / ${r.session}`}
                                  </td>
                                  <td
                                    className={
                                      "tenders" in r ? "preview-money" : ""
                                    }
                                  >
                                    {"tenders" in r
                                      ? "$" + (sales(r) / 100).toFixed(2)
                                      : r.product + " / " + r.unit}
                                  </td>
                                </tr>
                              ))}
                          </tbody>
                        </table>
                      </div>
                      {previewRows.length > previewPageSize && (
                        <div className="preview-pages">
                          <button
                            className="btn secondary"
                            disabled={shownPage === 0}
                            onClick={() => setPreviewPage(shownPage - 1)}
                          >
                            {t("Previous", "上一页")}
                          </button>
                          <span aria-live="polite">
                            {previewStart + 1}–
                            {Math.min(
                              previewStart + previewPageSize,
                              previewRows.length,
                            )}{" "}
                            / {previewRows.length}
                          </span>
                          <button
                            className="btn secondary"
                            disabled={
                              previewStart + previewPageSize >=
                              previewRows.length
                            }
                            onClick={() => setPreviewPage(shownPage + 1)}
                          >
                            {t("Next", "下一页")}
                          </button>
                        </div>
                      )}
                    </>
                  ) : (
                    <p>
                      {t(
                        "This record type has no new rows.",
                        "此类型没有新增记录。",
                      )}
                    </p>
                  )}
                  <button
                    className="btn primary"
                    disabled={busy || (mode === "actual" && !connected)}
                    onClick={async () => {
                      setSaveError("");
                      const result = await mutate({
                        type: "import",
                        data: preview.source,
                      });
                      if (result.ok) {
                        setImported(preview.additions);
                        setPreview(null);
                      } else setSaveError(result.message);
                    }}
                  >
                    {t("Confirm import", "确认导入")}
                  </button>
                </>
              ) : (
                <p>
                  {preview.skipped
                    ? t(
                        "All rows match existing records.",
                        "所有记录均已存在。",
                      )
                    : t(
                        "This file contains no data rows.",
                        "文件中没有数据行。",
                      )}
                </p>
              )}
            </div>
          )}
        </div>
      </section>
      <div className="export-stack">
        <section className="card">
          <div className="card-head">
            <div>
              <h2>{t("Export & backup", "导出与备份")}</h2>
              <p>
                {t(
                  "These exports include the entire workspace. Use the register export buttons for filtered rows.",
                  "此处导出整个工作区；筛选后的记录可从台账导出。",
                )}
              </p>
            </div>
          </div>
          <div className="export-buttons">
            <label className="field workbook-contents">
              {t("Excel workbook contents", "Excel 工作簿内容")}
              <select
                value={workbookContents}
                onChange={(e) =>
                  setWorkbookContents(e.target.value as typeof workbookContents)
                }
              >
                <option value="report">
                  {t("Report and records", "分析报表和原始记录")}
                </option>
                <option value="records">
                  {t("Records only", "仅原始记录")}
                </option>
              </select>
            </label>
            <button
              disabled={exportLocked}
              onClick={() => exportFile({ contents: workbookContents })}
            >
              <span className="file-icon">
                <FileSpreadsheet size={20} />
              </span>
              <span>
                <b>{t("Excel workbook", "Excel 工作簿")}</b>
                <small>
                  {workbookContents === "report"
                    ? t(
                        "Summary, daily / weekly / monthly sales, payment mix, market performance and all records",
                        "汇总、日周月销售、支付构成、点位表现与全部记录",
                      )
                    : t(
                        "Market days, inventory, supplier quotes and field definitions",
                        "场次、库存、供应商报价与字段说明",
                      )}
                </small>
              </span>
              <Download size={18} />
            </button>
            <button disabled={exportLocked} onClick={exportBackup}>
              <span className="file-icon">
                <Database size={20} />
              </span>
              <span>
                <b>{t("Complete backup", "完整记录备份")}</b>
                <small>
                  {t(
                    "JSON · sessions, inventory and supplier quotes",
                    "JSON · 场次、库存与供应商报价",
                  )}
                </small>
              </span>
              <Download size={18} />
            </button>
            {backup && (
              <div
                className="backup-parts"
                role="group"
                aria-label={t("Backup files", "备份文件")}
              >
                <p className="form-help">
                  {t(
                    "Download every part and import each file individually to restore the backup.",
                    "请下载所有分卷，恢复时逐个导入。",
                  )}
                </p>
                {backup.files.map((blob, index) => {
                  const part = index + 1;
                  return (
                    <button
                      key={part}
                      className="btn secondary"
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        download(
                          blob,
                          `${backup.name}-part-${part}-of-${backup.files.length}.json`,
                        )
                      }
                    >
                      {t(
                        `Download part ${part} of ${backup.files.length}`,
                        `下载第 ${part} / ${backup.files.length} 卷`,
                      )}
                      <Download size={18} />
                    </button>
                  );
                })}
              </div>
            )}
            <button
              disabled={busy}
              onClick={() => exportFile({ contents: "template" })}
            >
              <span className="file-icon">
                <NotebookPen size={20} />
              </span>
              <span>
                <b>{t("Blank import template", "空白录入模板")}</b>
                <small>
                  {t(
                    "Three input sheets + field definitions",
                    "三类录入表与字段说明",
                  )}
                </small>
              </span>
              <Download size={18} />
            </button>
          </div>
          <div className="delimited-export">
            <h3>{t("CSV / TSV tables", "CSV / TSV 表格")}</h3>
            <label className="field">
              {t("Export record type", "导出记录类型")}
              <select
                aria-label="Export record type"
                value={outKind}
                onChange={(e) => setOutKind(e.target.value as RecordKind)}
              >
                {recordKinds.map((k) => (
                  <option key={k} value={k}>
                    {label(k)} ({state[k].length})
                  </option>
                ))}
              </select>
            </label>
            <div className="button-row">
              {(["csv", "tsv"] as const).map((ext) => (
                <button
                  key={ext}
                  className="btn secondary"
                  disabled={exportLocked}
                  onClick={() =>
                    exportDelimited(state, outKind, mode === "demo", ext)
                  }
                >
                  <Download size={16} />
                  {ext.toUpperCase()}
                </button>
              ))}
            </div>
          </div>
        </section>
        <section className="guide-card">
          <h3>{t("Keep the meaning of your records", "保留数据原意")}</h3>
          <p>
            {t(
              "SNAP, Market Bucks and WIC are already part of sales. Sales belong to the seller being tracked. These records are not a grant ledger or organization-wide profit statement.",
              "SNAP、Market Bucks 和 WIC 已包含于销售；销售归于所跟踪的销售主体。此台账不替代资助账或机构利润表。",
            )}
          </p>
          <p>
            {t(
              "Public-site records stay in this browser. They are not uploaded or synchronized between people or devices. Export before clearing browser data or moving devices. The local service version saves to this computer.",
              "公开站点的记录仅存此浏览器，不上传、不跨人员或设备同步。清理浏览器或换设备前请导出备份；本地服务版保存在本机。",
            )}
          </p>
          <p>
            {t(
              "Handling is charged per pack and delivery per order. Save or restore purchasing assumptions in Procurement.",
              "供应商报价的处理费按包计算，配送费按订单计算。在「采购与供应商」中可以单独保存和恢复采购假设。",
            )}
          </p>
        </section>
      </div>
    </div>
  );
}
