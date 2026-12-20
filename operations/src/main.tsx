import React, {
  useState,
  useEffect,
  useMemo,
  useRef,
  type MouseEvent,
} from "react";
import { createRoot } from "react-dom/client";
import {
  BarChart,
  Bar,
  CartesianGrid,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  AreaChart,
  Area,
  PieChart,
  Pie,
  Cell,
  LineChart,
  Line,
  ReferenceLine,
} from "recharts";
import {
  Leaf,
  LayoutDashboard,
  CalendarDays,
  Wallet,
  Trophy,
  HeartHandshake,
  Globe2,
  Truck,
  MapPin,
  NotebookPen,
  PackageOpen,
  ArrowLeftRight,
  ChartNoAxesCombined,
  Plus,
  Download,
  ArrowUpRight,
  ArrowRight,
  Check,
  ChevronDown,
  Info,
  Upload,
  FileSpreadsheet,
  X,
  Trash2,
  Pencil,
  Menu,
  Database,
  CheckCircle2,
  SlidersHorizontal,
} from "lucide-react";
import {
  type Dataset,
  type Session,
  type Inventory,
  type Tender,
  type Cost,
  type MarketRecord,
  tenderKeys,
  costKeys,
  summary,
  sales,
  totalCosts,
  grouped,
  crossSubsidy,
  sessionSchema,
  inventorySchema,
  datasetSchema,
  mergeRecords,
  recordKey,
  centsFrom,
} from "../shared/domain.ts";
import {
  today,
  exampleData,
  download,
  exportWorkbook,
  type WorkbookOptions,
  exportDelimited,
  delimited,
} from "./data";
import "./style.css";
import { Exchange } from "./Exchange";
import { Dialog as Modal } from "./Dialog";
import "./usability.css";
import { Insights, InventoryVisuals } from "./Insights";
import { Procurement } from "./Procurement";
import { readBrowserRecords, saveBrowserRecords } from "./browserStorage";
import {
  emptyScope,
  filterInventory,
  filterSessions,
  inScope,
  matchesMarket,
  periodRange,
  type Page,
  type Period,
  type RegisterFilters,
} from "./workflow";
import { pageHref, useWorkspaceView } from "./useWorkspaceView";
import { RecordFeedback, DeleteRecordDialog } from "./RecordFeedback";
import {
  recordConflict,
  StaleRecordsError,
  type RecordConflict,
  type WriteRecords,
  type WriteResult,
} from "./recordWrites";
const browserHosted = import.meta.env.VITE_OPERATIONS_STORAGE === "browser";
const colors = [
  "#18634e",
  "#79b79b",
  "#e7a242",
  "#b97861",
  "#8586b9",
  "#72828b",
];
type State = Dataset & { revision: number };
const currency = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
});
const compactUSD = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  notation: "compact",
  maximumFractionDigits: 1,
});
const money = (n: number | null | undefined) =>
  n == null ? "—" : currency.format(n / 100);
const axisUSD = (value: number) =>
  Math.abs(value) >= 10000 ? compactUSD.format(value) : "$" + value;
const amount = (n: number) => money(n * 100);
const empty: State = { sessions: [], inventory: [], quotes: [], revision: 0 };
function usePreference(key: string, initial: string) {
  const [value, setValue] = useState(() => {
    try {
      return localStorage.getItem(key) ?? initial;
    } catch {
      return initial;
    }
  });
  return [
    value,
    (next: string) => {
      setValue(next);
      try {
        localStorage.setItem(key, next);
      } catch {
        // Preferences can still apply to this tab when browser storage is unavailable.
      }
    },
  ] as const;
}
async function readActualRecords(): Promise<State> {
  if (browserHosted) return readBrowserRecords(localStorage);
  const response = await fetch("/api/state");
  if (!response.ok) throw new Error("Unable to read records");
  const { revision, ...data } = await response.json();
  return { ...datasetSchema.parse(data), revision };
}
function App() {
  const [language, setLanguage] = usePreference("operations-language", "en");
  const zh = language === "zh";
  const [sidebarTone, setSidebarTone] = usePreference(
    "operations-sidebar-tone",
    "green",
  );
  const [landscape, setLandscape] = usePreference(
    "operations-sidebar-fields",
    "on",
  );
  const t = (en: string, cn: string) => (zh ? cn : en);
  const workspace = useWorkspaceView();
  const {
    page,
    scope,
    filters,
    period,
    registerPage,
    pageSize,
    drill,
    inventoryChartId,
    chartTables,
  } = workspace.view;
  const { market, from, to } = scope;
  const {
    search,
    status: registerStatus,
    sort: registerSort,
    tender: registerTender,
    cost: registerCost,
    session: registerSession,
  } = filters;
  const { pageTitle, reviewRecords, updateFilters, updateScope } = workspace;
  const [mode, setMode] = useState<"demo" | "actual">("demo");
  const [demo, setDemo] = useState<State>(() => {
    try {
      const saved = localStorage.getItem("operations-demo-v1");
      return {
        ...(saved
          ? datasetSchema.parse({
              ...JSON.parse(saved),
              quotes: JSON.parse(saved).quotes ?? exampleData().quotes,
            })
          : exampleData()),
        revision: 0,
      };
    } catch {
      return { ...exampleData(), revision: 0 };
    }
  });
  const [actual, setActual] = useState<State>(empty);
  const [loading, setLoading] = useState(false);
  const [connected, setConnected] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [downloadResult, setDownloadResult] = useState<{
    name: string;
    success: boolean;
  } | null>(null);
  useEffect(() => {
    const show = (event: Event) =>
      setDownloadResult(
        (event as CustomEvent<{ name: string; success: boolean }>).detail,
      );
    window.addEventListener("operations-download", show);
    return () => window.removeEventListener("operations-download", show);
  }, []);
  const [editor, setEditor] = useState<{
    kind: "sessions" | "inventory";
    record?: Session | Inventory;
  } | null>(null);
  const [remove, setRemove] = useState<{
    kind: "sessions" | "inventory";
    record: Session | Inventory;
  } | null>(null);
  const [paymentAmounts, setPaymentAmounts] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [navOpen, setNavOpen] = useState(false);
  const navToggle = useRef<HTMLButtonElement>(null);
  const sidebar = useRef<HTMLElement>(null);
  const registerHeading = useRef<HTMLHeadingElement>(null);
  const pageTurn = useRef(false);
  function closeNavigation() {
    setNavOpen(false);
    requestAnimationFrame(() => navToggle.current?.focus());
  }
  useEffect(() => {
    if (!navOpen) return;
    sidebar.current
      ?.querySelector<HTMLElement>('[aria-current="page"]')
      ?.focus();
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeNavigation();
    };
    const desktop = window.matchMedia("(min-width: 901px)");
    const closeOnResize = (event: MediaQueryListEvent) => {
      if (event.matches) setNavOpen(false);
    };
    window.addEventListener("keydown", closeOnEscape);
    desktop.addEventListener("change", closeOnResize);
    return () => {
      window.removeEventListener("keydown", closeOnEscape);
      desktop.removeEventListener("change", closeOnResize);
    };
  }, [navOpen]);
  useEffect(() => {
    const closeOnBack = () => {
      setNavOpen(false);
      setExportOpen(false);
    };
    window.addEventListener("popstate", closeOnBack);
    return () => window.removeEventListener("popstate", closeOnBack);
  }, []);
  function openPage(event: MouseEvent<HTMLAnchorElement>, next: Page) {
    if (
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    )
      return;
    event.preventDefault();
    setNavOpen(false);
    workspace.navigate(next);
  }
  function reviewPeriod(key: string, bucket: Period, tender: Tender | "" = "") {
    reviewRecords("sessions", {
      label: ["Chart selection · " + key, "图表所选时期 · " + key],
      ...periodRange(key, bucket, { from, to }),
      status: "held",
      tender,
    });
  }
  const state = mode === "demo" ? demo : actual;
  async function refresh() {
    setLoading(true);
    setError("");
    try {
      setActual(await readActualRecords());
      setConnected(true);
    } catch (e: any) {
      setConnected(false);
      setError(
        browserHosted
          ? e.message
          : t(
              "Cannot reach the local records service. Start the app with npm run dev or npm start, then retry.",
              "无法连接本地记录服务。启动完整应用后重试。",
            ),
      );
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    if (mode === "actual") void refresh();
  }, [mode]);
  useEffect(() => {
    document.documentElement.lang = zh ? "zh-CN" : "en";
  }, [zh]);
  const mutate: WriteRecords = async (write) => {
    setBusy(true);
    setDownloadResult(null);
    setError("");
    setNotice("");
    try {
      if (mode === "demo") {
        let next: Dataset = {
          sessions: demo.sessions,
          inventory: demo.inventory,
          quotes: demo.quotes,
        };
        let added: number | undefined;
        if (write.type === "import") {
          const merged = mergeRecords(next, write.data);
          next = merged.data;
          added = merged.added;
        } else if (write.type === "delete") {
          next = {
            ...next,
            [write.kind]: next[write.kind].filter(
              (r) => r.id !== write.original.id,
            ),
          };
        } else {
          const row = write.record;
          const list: MarketRecord[] = [...next[write.kind]];
          if (
            list.some((r) => r.id !== row.id && recordKey(r) === recordKey(row))
          )
            throw new Error(
              t(
                "A record with the same identifying fields already exists.",
                "识别字段相同的记录已存在。",
              ),
            );
          const index = list.findIndex((r) => r.id === row.id);
          if (index >= 0) list[index] = row;
          else list.push(row);
          next = { ...next, [write.kind]: list };
        }
        next = datasetSchema.parse(next);
        localStorage.setItem("operations-demo-v1", JSON.stringify(next));
        setDemo({ ...next, revision: demo.revision + 1 });
        setNotice(
          added === undefined
            ? t("Saved in example workspace.", "已保存到演示区。")
            : t(
                `${added} records imported into example workspace.`,
                `${added} 条记录已导入演示区。`,
              ),
        );
      } else {
        if (!connected)
          throw new Error(
            t("Refresh records before saving.", "请刷新记录后再保存。"),
          );
        // Compare against the version seen when this editor or confirmation opened.
        // Storage checks the revision again if another write happens after this comparison.
        if (
          write.type !== "import" &&
          recordConflict(actual, write.kind, write.original)
        )
          return {
            ok: false,
            message: t(
              "Review the latest record before making changes.",
              "请先查看最新记录，再进行修改。",
            ),
          };
        const action =
          write.type === "import"
            ? "import"
            : write.type === "save"
              ? "records/" + write.kind
              : "delete/" +
                write.kind +
                "/" +
                encodeURIComponent(write.original.id);
        const payload =
          write.type === "import"
            ? { data: write.data }
            : write.type === "save"
              ? { record: write.record }
              : {};
        let data: State & { added?: number; skipped?: number };
        if (browserHosted) {
          data = await saveBrowserRecords(action, payload, actual.revision);
        } else {
          const response = await fetch("/api/" + action, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ ...payload, revision: actual.revision }),
          });
          if (response.status === 409) throw new StaleRecordsError();
          const body = await response.json();
          if (!response.ok)
            throw new Error(body.error ?? t("Unable to save.", "保存失败。"));
          data = body;
        }
        setActual(data);
        setNotice(
          data.added === undefined
            ? t(
                browserHosted
                  ? "Saved in this browser. Export a backup to keep a portable copy."
                  : "Saved to the local database.",
                browserHosted
                  ? "已保存在此浏览器，导出备份可保留可迁移的副本。"
                  : "已保存到本地数据库。",
              )
            : t(
                `${data.added} added · ${data.skipped} duplicates skipped.`,
                `${data.added} 条新增，跳过 ${data.skipped} 条重复记录。`,
              ),
        );
      }
      return { ok: true };
    } catch (error) {
      if (error instanceof StaleRecordsError) {
        try {
          // Reload data without replacing the mounted form or import preview.
          setActual(await readActualRecords());
          return {
            ok: false,
            message: t(
              "Records changed in another tab. Latest records loaded. Review this screen and try again.",
              "记录已在另一个标签页更新。已载入最新记录，请核对当前页面后重试。",
            ),
          };
        } catch {
          return {
            ok: false,
            message: t(
              "Records changed in another tab. The latest records could not be loaded. Your changes are kept here. Try again to reconnect.",
              "记录已在另一个标签页更新，暂时无法载入最新记录。当前修改仍保留，请重试连接。",
            ),
          };
        }
      }
      return {
        ok: false,
        message:
          error instanceof Error
            ? error.message
            : t("Unable to save.", "保存失败。"),
      };
    } finally {
      setBusy(false);
    }
  };
  function switchMode(next: "demo" | "actual") {
    if (next === mode) return;
    if (next === "actual") {
      setLoading(true);
      setConnected(false);
    }
    setMode(next);
    workspace.resetWorkspace();
    setNotice("");
    setError("");
    setEditor(null);
    setRemove(null);
  }
  const sites = useMemo(() => {
    const labels = new Map<string, string>();
    for (const s of [...state.sessions, ...state.inventory]) {
      const key = s.market.toLowerCase();
      if (!labels.has(key)) labels.set(key, s.market);
    }
    return [...labels.values()].sort();
  }, [state.sessions, state.inventory]);
  const selectedSite =
    market && sites.find((site) => matchesMarket({ market: site }, market));
  const rows = useMemo(
    () => state.sessions.filter((row) => inScope(row, scope)),
    [state.sessions, scope],
  );
  const inventory = useMemo(
    () => state.inventory.filter((row) => inScope(row, scope)),
    [state.inventory, scope],
  );
  const foundSessions = useMemo(
    () => filterSessions(rows, filters),
    [rows, filters],
  );
  const foundInventory = useMemo(
    () => filterInventory(inventory, filters),
    [inventory, filters],
  );
  const registerCount =
    page === "inventory" ? foundInventory.length : foundSessions.length;
  const lastPage = Math.max(1, Math.ceil(registerCount / pageSize)),
    safePage = Math.min(registerPage, lastPage),
    offset = (safePage - 1) * pageSize;
  useEffect(() => {
    if (!pageTurn.current) return;
    pageTurn.current = false;
    registerHeading.current?.focus({ preventScroll: true });
    registerHeading.current?.scrollIntoView({ block: "start" });
  }, [safePage]);
  function turnRegisterPage(next: number) {
    pageTurn.current = true;
    workspace.setRegisterPage(next);
  }
  const stats = useMemo(() => summary(rows), [rows]);
  const daily = useMemo(() => grouped(rows, "day"), [rows]);
  const monthly = useMemo(() => grouped(rows, "month"), [rows]);
  const chart = useMemo(
    () =>
      period === "month"
        ? monthly
        : period === "day"
          ? daily
          : grouped(rows, "week"),
    [rows, period, daily, monthly],
  );
  const topDays = useMemo(
    () =>
      [...daily]
        .sort((a, b) => b.total - a.total)
        .slice(0, 5)
        .map((day) => ({
          ...day,
          count: stats.held.filter((s) => s.date === day.date).length,
        })),
    [daily, stats],
  );
  const tenders = tenderKeys.map((k, i) => ({
    name: {
      cash: t("Cash", "现金"),
      credit: t("Credit / debit", "银行卡"),
      snap: "SNAP / EBT",
      market_bucks: "Market Bucks",
      wic: "WIC / FMNP",
      other: t("Other", "其他"),
    }[k],
    value: stats.payments[k] / 100,
    color: colors[i],
    key: k,
  }));
  const nav = [
    { id: "overview", icon: LayoutDashboard, en: "Overview", cn: "运营概览" },
    {
      id: "procurement",
      icon: Truck,
      en: "Procurement",
      cn: "采购与供应商",
    },
    { id: "sessions", icon: NotebookPen, en: "Market log", cn: "场次记录" },
    { id: "inventory", icon: PackageOpen, en: "Inventory", cn: "库存与损耗" },
    {
      id: "exchange",
      icon: ArrowLeftRight,
      en: "Import & export",
      cn: "导入与导出",
    },
    {
      id: "planning",
      icon: ChartNoAxesCombined,
      en: "Scenario lab",
      cn: "情景测算",
    },
  ] as const;
  const hasScope =
    page === "overview" || page === "sessions" || page === "inventory";
  const filtersActive = !!(market || from || to);
  const invalidRange = Boolean(from && to && from > to);
  const extraFilters = !!(
    search ||
    registerStatus ||
    registerTender ||
    registerCost ||
    registerSession
  );
  const selectedTender = tenders.find((x) => x.key === registerTender);
  const salesLabels = [
    t("Date / market", "日期 / 点位"),
    t("Sales", "销售额"),
    selectedTender?.name ?? "SNAP",
    t("Transactions", "交易笔数"),
    t("Recorded costs", "成本合计"),
    t("Contribution", "场次贡献"),
    t("Source", "来源"),
    t("Actions", "操作"),
  ];
  const inventoryLabels = [
    t("Date / market", "日期 / 点位"),
    t("Product / unit", "商品 / 单位"),
    t("Opening", "期初"),
    t("Received", "入库"),
    t("Sold", "售出"),
    t("Donated", "捐赠"),
    t("Spoiled", "损耗"),
    t("Transferred", "调出"),
    t("Closing", "期末"),
    t("Actions", "操作"),
  ];
  const registerTotals = useMemo(() => {
    if (page !== "sessions") return null;
    const totals = {
      sales: 0,
      payment: 0,
      contribution: 0,
      complete: 0,
      held: 0,
    };
    for (const row of foundSessions) {
      if (row.status !== "held") continue;
      totals.held++;
      totals.sales += sales(row);
      if (registerTender) totals.payment += row.tenders[registerTender];
      const costs = totalCosts(row);
      if (costs !== null) {
        totals.contribution += sales(row) - costs;
        totals.complete++;
      }
    }
    return totals;
  }, [page, foundSessions, registerTender]);
  const latestDate = useMemo(() => {
    const available =
      page === "inventory"
        ? state.inventory
        : page === "sessions"
          ? state.sessions
          : [...state.sessions, ...state.inventory];
    let latest = "";
    for (const s of available)
      if (matchesMarket(s, market) && s.date > latest) latest = s.date;
    return latest;
  }, [state.sessions, state.inventory, page, market]);
  const latestVisible = useMemo(
    () =>
      [...rows, ...inventory].reduce(
        (last, row) => (row.date > last ? row.date : last),
        "",
      ),
    [rows, inventory],
  );
  const latestMonth = latestDate ? periodRange(latestDate, "month") : null;
  const missingCosts = rows.filter(
    (s) => s.status === "held" && totalCosts(s) === null,
  ).length;
  const spoiledRecords = inventory.filter((s) => s.spoiled > 0).length;
  const clearRegisterFilters = workspace.clearFilters;
  async function exportFile(options?: WorkbookOptions, data: Dataset = state) {
    setBusy(true);
    setError("");
    try {
      await exportWorkbook(data, mode === "demo", options);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="app-shell">
      {downloadResult && (
        <div
          className={`download-feedback ${downloadResult.success ? "" : "is-error"}`}
          role={downloadResult.success ? "region" : "alert"}
          aria-label={t("Download result", "下载结果")}
          aria-live="polite"
        >
          <Download size={20} className="download-icon" />
          <div>
            <strong>
              {downloadResult.success
                ? t("File ready", "文件已生成")
                : t("Download could not start", "未能开始下载")}
            </strong>
            <small>{downloadResult.name}</small>
            <small>
              {downloadResult.success
                ? t(
                    "Find it in your browser downloads.",
                    "请在浏览器下载列表中查看。",
                  )
                : t("Please try the export again.", "请重新尝试导出。")}
            </small>
          </div>
          <button
            className="icon-btn"
            aria-label={t("Dismiss download notice", "关闭下载提示")}
            onClick={() => setDownloadResult(null)}
          >
            <X size={18} />
          </button>
        </div>
      )}
      {navOpen && (
        <div
          className="nav-backdrop"
          aria-hidden="true"
          onClick={closeNavigation}
        />
      )}
      <aside
        id="workspace-sidebar"
        ref={sidebar}
        data-tone={sidebarTone === "light" ? "light" : "green"}
        className={"sidebar " + (navOpen ? "nav-open" : "")}
      >
        <a
          className="brand"
          href={pageHref("overview")}
          onClick={(event) => openPage(event, "overview")}
        >
          <span className="brand-symbol">
            <Leaf size={27} />
          </span>
          <span>
            Healthy Harvest
            <span className="brand-sub">MARKET OPERATIONS</span>
          </span>
        </a>
        {navOpen && (
          <button
            className="icon-btn nav-close"
            type="button"
            aria-label={t("Close navigation", "关闭导航")}
            onClick={closeNavigation}
          >
            <X size={19} />
          </button>
        )}
        <div className="workspace-label">{t("WORKSPACE", "工作空间")}</div>
        <nav aria-label={t("Workspace", "工作空间")}>
          {nav.map(({ id, icon: Icon, en, cn }) => (
            <a
              key={id}
              href={pageHref(id)}
              aria-current={page === id ? "page" : undefined}
              onClick={(event) => openPage(event, id)}
            >
              <Icon size={19} aria-hidden="true" />
              <span>{t(en, cn)}</span>
            </a>
          ))}
        </nav>
        <details className="appearance">
          <summary>
            <SlidersHorizontal size={17} aria-hidden="true" />
            {t("Appearance", "外观")}
            <ChevronDown size={15} aria-hidden="true" />
          </summary>
          <button
            type="button"
            role="switch"
            aria-checked={sidebarTone !== "light"}
            onClick={() =>
              setSidebarTone(sidebarTone === "light" ? "green" : "light")
            }
          >
            {t("Deep green sidebar", "深绿色侧栏")}
          </button>
          <button
            type="button"
            role="switch"
            aria-checked={landscape !== "off"}
            onClick={() => setLandscape(landscape === "off" ? "on" : "off")}
          >
            {t("Field illustration", "田野插画")}
          </button>
        </details>
        {landscape !== "off" && (
          <div className="market-landscape" aria-hidden="true" />
        )}
        <div className="sidebar-footer">
          <span className="avatar">RC</span>
          <div>
            Rutgers Community Farmers Market
            <span>{t("Healthy Harvest team", "Healthy Harvest 团队")}</span>
          </div>
        </div>
      </aside>
      <main inert={navOpen}>
        <header className="topbar">
          <button
            className="mobile-menu icon-btn"
            ref={navToggle}
            aria-label={t("Open navigation", "打开导航")}
            aria-controls="workspace-sidebar"
            aria-expanded={navOpen}
            onClick={() => setNavOpen(!navOpen)}
          >
            <Menu size={21} />
          </button>
          <div className="mode-banner">
            <div>
              <span
                className={"status-dot " + (mode === "actual" ? "actual" : "")}
              />
              <b>
                {mode === "demo"
                  ? t("Example workspace", "演示工作区")
                  : t("Recorded data", "真实记录")}
              </b>
              <span>
                {mode === "demo"
                  ? t(
                      "Synthetic figures · separate from your records",
                      "合成示例，与真实记录分开保存",
                    )
                  : connected
                    ? t(
                        browserHosted
                          ? "Saved in this browser · export to back up"
                          : "Saved on this computer · no customer details",
                        browserHosted
                          ? "保存在此浏览器，请导出备份"
                          : "保存在本机，不收集顾客个人信息",
                      )
                    : t(
                        browserHosted
                          ? "Browser records unavailable · refresh to retry"
                          : "Local service connection required",
                        browserHosted
                          ? "浏览器记录不可用，请刷新重试"
                          : "需要连接本地服务",
                      )}
              </span>
            </div>
            <div className="segmented">
              <button
                disabled={busy}
                aria-pressed={mode === "demo"}
                className={mode === "demo" ? "selected" : ""}
                onClick={() => switchMode("demo")}
              >
                {t("Example", "演示")}
              </button>
              <button
                disabled={busy}
                aria-pressed={mode === "actual"}
                className={mode === "actual" ? "selected" : ""}
                onClick={() => switchMode("actual")}
              >
                {t("My records", "真实记录")}
              </button>
            </div>
          </div>
          <button
            className="language"
            onClick={() => setLanguage(zh ? "en" : "zh")}
          >
            <Globe2 size={16} aria-hidden="true" /> {zh ? "EN" : "中文"}
          </button>
        </header>
        <div className="page-content">
          <div className="page-title">
            <div>
              <h1 ref={pageTitle} tabIndex={-1}>
                {page === "overview"
                  ? t("Market overview", "市集运营概览")
                  : page === "sessions"
                    ? t(
                        "Every market day, recorded.",
                        "把每一场市集，记录清楚。",
                      )
                    : page === "inventory"
                      ? t("A place for every pound.", "让每一份库存都有去向。")
                      : page === "exchange"
                        ? t(
                            "Your spreadsheet, connected.",
                            "从熟悉的表格开始。",
                          )
                        : page === "procurement"
                          ? t(
                              "Buy with the full cost in view.",
                              "看清完整成本，再决定采购。",
                            )
                          : t(
                              "Plan the next decision.",
                              "为下一步决策做测算。",
                            )}
              </h1>
              <p>
                {page === "overview" ? (
                  latestVisible ? (
                    <>
                      {t("Latest record", "最近记录")} · {latestVisible}{" "}
                      <span className="record-count">
                        {t(
                          rows.length === 1
                            ? "1 session"
                            : `${rows.length} sessions`,
                          `${rows.length} 个场次`,
                        )}
                      </span>
                    </>
                  ) : filtersActive ? (
                    t("No records in this selection.", "当前筛选没有记录。")
                  ) : (
                    t(
                      "Log a market day or import a spreadsheet to get started.",
                      "录入场次或导入表格开始使用。",
                    )
                  )
                ) : page === "sessions" ? (
                  t(
                    "One record per date, market and session. All amounts in USD.",
                    "每个日期、点位、场次一条记录。金额单位：美元。",
                  )
                ) : page === "inventory" ? (
                  t(
                    "Track sales, donations, waste and transfers in consistent product units.",
                    "按一致商品单位，追踪售出、捐赠、损耗和调拨。",
                  )
                ) : page === "exchange" ? (
                  t(
                    "Bring in existing records. Keep a complete, portable copy.",
                    "导入已有记录，也随时带走完整、可复用的副本。",
                  )
                ) : page === "procurement" ? (
                  t(
                    "Compare like-for-like supplier offers and test demand, loss and whole-pack orders.",
                    "统一规格比较报价，测算需求、损耗与整包采购。",
                  )
                ) : (
                  t(
                    "Test assumptions before using them to make a commitment.",
                    "把假设写明白，再观察它们如何影响结果。",
                  )
                )}
              </p>
            </div>
            <div className="title-actions">
              {page === "overview" && (
                <button
                  className="btn secondary"
                  disabled={
                    busy ||
                    loading ||
                    invalidRange ||
                    (mode === "actual" && !connected)
                  }
                  aria-haspopup={filtersActive ? "dialog" : undefined}
                  onClick={() =>
                    filtersActive ? setExportOpen(true) : exportFile()
                  }
                >
                  <Download size={16} />
                  {t("Export workbook", "导出工作簿")}
                </button>
              )}
              {hasScope && (
                <button
                  className="btn primary"
                  disabled={busy || (mode === "actual" && !connected)}
                  onClick={() =>
                    setEditor({
                      kind: page === "inventory" ? "inventory" : "sessions",
                    })
                  }
                >
                  <Plus size={17} />
                  {page === "inventory"
                    ? t("Add inventory", "录入库存")
                    : t("Log market day", "录入场次")}
                </button>
              )}
            </div>
          </div>
          {error && (
            <div className="alert error" role="alert">
              {error}
              {mode === "actual" && (
                <button onClick={() => refresh()}>
                  {t("Refresh records", "刷新记录")}
                </button>
              )}
              <button
                className="icon-btn"
                aria-label="Dismiss error"
                onClick={() => setError("")}
              >
                <X size={16} />
              </button>
            </div>
          )}
          {notice && (
            <div className="alert success" role="status">
              <CheckCircle2 size={17} />
              {notice}
              <button
                className="icon-btn"
                aria-label="Dismiss notice"
                onClick={() => setNotice("")}
              >
                <X size={16} />
              </button>
            </div>
          )}
          {loading ? (
            <div className="empty-state">
              {t("Loading records…", "正在读取记录…")}
            </div>
          ) : (
            <>
              {hasScope && (
                <>
                  <div className="filter-bar">
                    <div>
                      <MapPin size={16} aria-hidden="true" />
                      <label className="sr-only" htmlFor="market-filter">
                        {t("Market", "市集点位")}
                      </label>
                      <select
                        id="market-filter"
                        value={selectedSite || market}
                        onChange={(e) =>
                          updateScope({ market: e.target.value })
                        }
                      >
                        <option value="">
                          {t("All market stops", "所有点位")}
                        </option>
                        {market && !selectedSite && (
                          <option value={market} disabled>
                            {market} · {t("No records", "暂无记录")}
                          </option>
                        )}
                        {sites.map((s) => (
                          <option key={s} value={s}>
                            {s}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="date-range">
                      <label>
                        {t("From", "起始")}
                        <input
                          aria-label={t("From date", "起始日期")}
                          type="date"
                          value={from}
                          aria-invalid={invalidRange || undefined}
                          aria-describedby={
                            invalidRange ? "invalid-date-range" : undefined
                          }
                          onChange={(e) =>
                            updateScope({ from: e.target.value })
                          }
                        />
                      </label>
                      <span>→</span>
                      <label>
                        {t("To", "结束")}
                        <input
                          aria-label={t("To date", "结束日期")}
                          type="date"
                          value={to}
                          min={from}
                          aria-invalid={invalidRange || undefined}
                          aria-describedby={
                            invalidRange ? "invalid-date-range" : undefined
                          }
                          onChange={(e) => updateScope({ to: e.target.value })}
                        />
                      </label>
                    </div>
                    <div
                      className="date-shortcuts"
                      title={
                        latestDate
                          ? t("Latest record · ", "最近记录 · ") + latestDate
                          : undefined
                      }
                      role="group"
                      aria-label={t("Quick date selection", "快捷日期选择")}
                    >
                      <button
                        aria-pressed={!from && !to}
                        onClick={() => updateScope({ from: "", to: "" })}
                      >
                        {t("All dates", "全部日期")}
                      </button>
                      <button
                        disabled={!latestDate}
                        aria-pressed={
                          !!latestDate &&
                          from === latestDate &&
                          to === latestDate
                        }
                        onClick={() =>
                          updateScope({ from: latestDate, to: latestDate })
                        }
                      >
                        {t("Latest date", "最近记录日")}
                      </button>
                      <button
                        disabled={!latestMonth}
                        aria-pressed={
                          !!latestMonth &&
                          from === latestMonth.from &&
                          to === latestMonth.to
                        }
                        onClick={() => latestMonth && updateScope(latestMonth)}
                      >
                        {t("Latest month", "最近记录月")}
                      </button>
                    </div>
                    {filtersActive && (
                      <button
                        className="text-btn"
                        onClick={() => updateScope(emptyScope)}
                      >
                        {t("Clear", "清除")}
                      </button>
                    )}
                  </div>
                  {invalidRange && (
                    <p
                      id="invalid-date-range"
                      className="date-range-error"
                      role="alert"
                    >
                      {t(
                        "Choose an end date on or after the start date.",
                        "结束日期应在起始日期当天或之后。",
                      )}
                    </p>
                  )}
                </>
              )}
              {drill && (
                <section
                  className="drill-context"
                  aria-label={t("Chart to records", "从图表查看记录")}
                >
                  <button
                    className="btn secondary"
                    onClick={workspace.backToChart}
                  >
                    <ArrowRight size={15} className="back-arrow" />
                    {drill.fromPage === "inventory"
                      ? t("Back to inventory chart", "返回库存图表")
                      : t("Back to overview", "返回概览")}
                  </button>
                  <div>
                    <b>
                      {t("Opened from ", "来自图表 · ")}
                      {t(...drill.label)}
                    </b>
                    <span>
                      {registerCount}{" "}
                      {t(
                        "matching records · edit or export below",
                        "条匹配记录，可在下方编辑或导出",
                      )}
                    </span>
                  </div>
                </section>
              )}
              {["sessions", "inventory"].includes(page) && (
                <div className="register-toolbar">
                  <input
                    aria-label="Search records"
                    placeholder={t(
                      "Search records, products or sources…",
                      "搜索记录、商品或来源…",
                    )}
                    value={search}
                    onChange={(e) => updateFilters({ search: e.target.value })}
                  />
                  <select
                    aria-label="Record status"
                    value={registerStatus}
                    onChange={(e) =>
                      updateFilters({
                        status: e.target.value as RegisterFilters["status"],
                        cost: "",
                      })
                    }
                  >
                    <option value="">{t("All records", "全部记录")}</option>
                    {page === "sessions" ? (
                      <>
                        <option value="held">{t("Held", "已开市")}</option>
                        <option value="cancelled">
                          {t("Cancelled", "已取消")}
                        </option>
                        <option value="complete">
                          {t("Held · complete costs", "已开市 · 成本完整")}
                        </option>
                        <option value="incomplete">
                          {t("Held · incomplete costs", "已开市 · 成本未填全")}
                        </option>
                      </>
                    ) : (
                      <option value="spoiled">
                        {t("With spoilage", "有损耗")}
                      </option>
                    )}
                  </select>
                  {page === "sessions" && (
                    <>
                      <select
                        aria-label="Payment method filter"
                        value={registerTender}
                        onChange={(e) =>
                          updateFilters({
                            tender: e.target.value as Tender | "",
                          })
                        }
                      >
                        <option value="">
                          {t("All payment methods", "所有支付方式")}
                        </option>
                        {tenders.map((x) => (
                          <option key={x.key} value={x.key}>
                            {x.name}
                          </option>
                        ))}
                      </select>
                      {registerStatus === "incomplete" && (
                        <select
                          aria-label="Missing cost category"
                          value={registerCost}
                          onChange={(e) =>
                            updateFilters({ cost: e.target.value as Cost | "" })
                          }
                        >
                          <option value="">
                            {t("Any missing cost", "任一成本未填")}
                          </option>
                          {costKeys.map((key, i) => (
                            <option key={key} value={key}>
                              {t(
                                [
                                  "Produce consumed",
                                  "Labor",
                                  "Transport",
                                  "Other costs",
                                ][i],
                                ["商品耗用", "人工", "运输", "其他成本"][i],
                              )}
                            </option>
                          ))}
                        </select>
                      )}
                      {registerSession && (
                        <button
                          className="filter-chip"
                          onClick={() => updateFilters({ session: "" })}
                        >
                          {t("Session: ", "场次：")}
                          {registerSession}
                          <X size={13} />
                        </button>
                      )}
                    </>
                  )}
                  <select
                    aria-label="Sort records"
                    value={registerSort}
                    onChange={(e) =>
                      updateFilters({
                        sort: e.target.value as RegisterFilters["sort"],
                      })
                    }
                  >
                    <option value="date_desc">
                      {t("Newest first", "日期从新到旧")}
                    </option>
                    <option value="date_asc">
                      {t("Oldest first", "日期从旧到新")}
                    </option>
                    {page === "sessions" ? (
                      <option value="sales_desc">
                        {t("Highest sales", "销售从高到低")}
                      </option>
                    ) : (
                      <option value="product">
                        {t("Product name", "商品名称")}
                      </option>
                    )}
                  </select>
                  <button
                    className="btn secondary"
                    disabled={
                      busy ||
                      invalidRange ||
                      !registerCount ||
                      (mode === "actual" && !connected)
                    }
                    onClick={() =>
                      exportDelimited(
                        {
                          sessions: foundSessions,
                          inventory: foundInventory,
                          quotes: [],
                        },
                        page === "sessions" ? "sessions" : "inventory",
                        mode === "demo",
                        "csv",
                        "filtered",
                      )
                    }
                  >
                    <Download size={15} />
                    {t("Filtered CSV", "筛选 CSV")}
                  </button>
                  {(filtersActive || extraFilters) && (
                    <button
                      className="btn secondary clear-register"
                      onClick={clearRegisterFilters}
                    >
                      {t("Clear filters", "清除筛选")}
                    </button>
                  )}
                  <button
                    className="btn secondary"
                    disabled={
                      busy ||
                      invalidRange ||
                      !registerCount ||
                      (mode === "actual" && !connected)
                    }
                    onClick={() =>
                      exportFile(
                        {
                          scope: [
                            `${registerCount} filtered ${page} records across all pages`,
                            market && `Market: ${market}`,
                            from && `From: ${from}`,
                            to && `To: ${to}`,
                            registerStatus && `Status: ${registerStatus}`,
                            registerTender && `Payment: ${registerTender}`,
                            registerCost && `Missing cost: ${registerCost}`,
                            registerSession && `Session: ${registerSession}`,
                            search.trim() && "Search applied",
                          ]
                            .filter(Boolean)
                            .join(" | "),
                          tender: registerTender,
                        },
                        {
                          sessions: page === "sessions" ? foundSessions : [],
                          inventory: page === "inventory" ? foundInventory : [],
                          quotes: [],
                        },
                      )
                    }
                  >
                    <FileSpreadsheet size={15} />
                    {t("Filtered Excel", "筛选 Excel")}
                  </button>
                  <span>
                    {registerCount} {t("matching records", "条匹配记录")}
                  </span>
                </div>
              )}
              {invalidRange && hasScope ? null : page === "overview" ? (
                <>
                  {stats.held.length > 0 && (
                    <section className="metrics overview-metrics">
                      <Metric
                        icon={Wallet}
                        label={t("Total sales", "销售总额")}
                        value={money(stats.total)}
                        detail={`${stats.held.length} ${t(stats.held.length === 1 ? "held session" : "held sessions", "个已开市场次")} · USD`}
                        accent
                      />
                      <Metric
                        icon={CalendarDays}
                        label={t("Average per day", "平均每日销售")}
                        value={money(stats.averageDay)}
                        detail={`${stats.days} ${t(stats.days === 1 ? "market day" : "market days", "个开市日")}`}
                      />
                      <Metric
                        icon={Trophy}
                        label={t("Best sales day", "最佳销售日")}
                        value={money(stats.bestDay?.[1])}
                        detail={
                          stats.bestDay?.[0] ??
                          t("No held market days", "暂无已开市场次")
                        }
                      />
                      <Metric
                        icon={HeartHandshake}
                        label={t("Assistance share", "援助支付占比")}
                        value={
                          stats.share === null
                            ? "—"
                            : (stats.share * 100).toFixed(1) + "%"
                        }
                        detail="SNAP + Market Bucks + WIC"
                      />
                    </section>
                  )}
                  {!stats.held.length ? (
                    <Empty
                      title={
                        state.sessions.length
                          ? t(
                              "No held market days in this selection.",
                              "当前筛选没有已开市场次。",
                            )
                          : t(
                              "Your first market day starts here.",
                              "从第一条场次记录开始。",
                            )
                      }
                      detail={
                        state.sessions.length
                          ? t(
                              "Adjust the dates or market, or review recorded and cancelled sessions.",
                              "调整日期或点位，或查看已登记及已取消的场次。",
                            )
                          : t(
                              "Log a market day or import your existing spreadsheet. Missing records are never filled with example results.",
                              "录入一场市集，或导入已有表格。没有记录时保持空白。",
                            )
                      }
                      action={
                        state.sessions.length
                          ? () =>
                              reviewRecords("sessions", {
                                label: [
                                  "Records in this selection",
                                  "当前筛选的记录",
                                ],
                              })
                          : () => workspace.navigate("exchange")
                      }
                      label={
                        state.sessions.length
                          ? t("Review selected records", "查看筛选内记录")
                          : t("Import records", "导入记录")
                      }
                    />
                  ) : (
                    <>
                      <div className="chart-row">
                        <section className="card revenue-chart">
                          <div className="card-head">
                            <div>
                              <h2>{t("Sales over time", "销售趋势")}</h2>
                              <p>
                                {t(
                                  "Select a point to see records · USD",
                                  "点选数据点查看对应场次 · 美元",
                                )}
                              </p>
                            </div>
                            <div className="segmented">
                              {(["day", "week", "month"] as const).map(
                                (p, i) => (
                                  <button
                                    key={p}
                                    className={period === p ? "selected" : ""}
                                    aria-pressed={period === p}
                                    onClick={() => workspace.setPeriod(p)}
                                  >
                                    {t(
                                      ["Day", "Week", "Month"][i],
                                      ["日", "周", "月"][i],
                                    )}
                                  </button>
                                ),
                              )}
                            </div>
                          </div>
                          <div
                            className="chart-wrap"
                            role="group"
                            aria-label={t(
                              "Sales over time, US dollars",
                              "销售趋势，美元",
                            )}
                          >
                            <ResponsiveContainer width="100%" height={245}>
                              <AreaChart
                                data={chart}
                                onClick={(event) => {
                                  if (event.activeLabel != null)
                                    reviewPeriod(
                                      String(event.activeLabel),
                                      period,
                                    );
                                }}
                                margin={{
                                  top: 15,
                                  right: 12,
                                  bottom: 0,
                                  left: 0,
                                }}
                              >
                                <defs>
                                  <linearGradient
                                    id="salesFill"
                                    x1="0"
                                    y1="0"
                                    x2="0"
                                    y2="1"
                                  >
                                    <stop
                                      offset="0%"
                                      stopColor="#47a97a"
                                      stopOpacity={0.3}
                                    />
                                    <stop
                                      offset="100%"
                                      stopColor="#527b63"
                                      stopOpacity={0.01}
                                    />
                                  </linearGradient>
                                </defs>
                                <CartesianGrid
                                  vertical={false}
                                  stroke="#e9ece6"
                                />
                                <XAxis
                                  dataKey="date"
                                  tickFormatter={(v) =>
                                    period === "month"
                                      ? String(v)
                                      : String(v).slice(5)
                                  }
                                  tickLine={false}
                                  axisLine={false}
                                  minTickGap={30}
                                />
                                <YAxis
                                  tickFormatter={axisUSD}
                                  tickLine={false}
                                  axisLine={false}
                                  width={53}
                                />
                                <Tooltip
                                  formatter={(v: any) => [
                                    amount(Number(v)),
                                    t("Sales", "销售额"),
                                  ]}
                                  labelFormatter={(v) =>
                                    period === "week"
                                      ? t(`Week of ${v}`, `${v} 起的一周`)
                                      : v
                                  }
                                />
                                <Area
                                  type="linear"
                                  dataKey="total"
                                  stroke="#19694f"
                                  dot={
                                    chart.length <= 32
                                      ? { r: 4, fill: "#fff", strokeWidth: 2.5 }
                                      : false
                                  }
                                  strokeWidth={2.75}
                                  fill="url(#salesFill)"
                                  isAnimationActive={false}
                                  activeDot={{ r: 6, cursor: "pointer" }}
                                />
                              </AreaChart>
                            </ResponsiveContainer>
                          </div>
                          <div className="chart-foot">
                            <span
                              className="legend-dot"
                              style={{ background: "#315c48" }}
                            />
                            {t(
                              "Recorded sales only. Missing days are omitted. Weeks begin Monday.",
                              "仅含已有记录；缺失日期不填零；周一为每周起点。",
                            )}
                            <details
                              open={chartTables.sales ?? false}
                              onToggle={(event) =>
                                workspace.setChartTable(
                                  "sales",
                                  event.currentTarget.open,
                                )
                              }
                            >
                              <summary>
                                {t("View chart data", "查看图表数据")}
                              </summary>
                              <table>
                                <thead>
                                  <tr>
                                    <th>{t("Period", "时期")}</th>
                                    <th>USD</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {chart.map((r) => (
                                    <tr key={r.date}>
                                      <td>
                                        <button
                                          className="chart-record-link"
                                          onClick={() =>
                                            reviewPeriod(r.date, period)
                                          }
                                          aria-label={
                                            t(
                                              "View records for ",
                                              "查看对应记录：",
                                            ) + r.date
                                          }
                                        >
                                          {r.date}
                                          <ArrowUpRight size={13} />
                                        </button>
                                      </td>
                                      <td>{amount(r.total)}</td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </details>
                          </div>
                        </section>
                        <section className="card payment-chart">
                          <div className="card-head">
                            <div>
                              <h2>{t("How people paid", "支付构成")}</h2>
                              <p>
                                {t(
                                  "View records by method",
                                  "选择支付方式查看场次",
                                )}
                              </p>
                            </div>
                            <div
                              className="segmented"
                              role="group"
                              aria-label={t("Payment display", "支付显示方式")}
                            >
                              <button
                                className={!paymentAmounts ? "selected" : ""}
                                aria-pressed={!paymentAmounts}
                                aria-label={t(
                                  "Payment percentages",
                                  "显示支付占比",
                                )}
                                onClick={() => setPaymentAmounts(false)}
                              >
                                %
                              </button>
                              <button
                                className={paymentAmounts ? "selected" : ""}
                                aria-pressed={paymentAmounts}
                                aria-label={t(
                                  "Payment amounts",
                                  "显示支付金额",
                                )}
                                onClick={() => setPaymentAmounts(true)}
                              >
                                USD
                              </button>
                            </div>
                          </div>
                          <div className="donut-wrap">
                            {stats.total > 0 ? (
                              <ResponsiveContainer width="100%" height={192}>
                                <PieChart>
                                  <Pie
                                    data={tenders.filter((x) => x.value > 0)}
                                    dataKey="value"
                                    innerRadius={65}
                                    outerRadius={83}
                                    paddingAngle={2}
                                    stroke="none"
                                    cursor="pointer"
                                    isAnimationActive={false}
                                    onClick={(entry) => {
                                      const key = entry.payload?.key;
                                      if (tenderKeys.includes(key))
                                        reviewRecords("sessions", {
                                          label: [
                                            "Sessions using " + entry.name,
                                            "使用 " + entry.name + " 的场次",
                                          ],
                                          tender: key,
                                          status: "held",
                                        });
                                    }}
                                  >
                                    {tenders
                                      .filter((x) => x.value > 0)
                                      .map((x) => (
                                        <Cell key={x.key} fill={x.color} />
                                      ))}
                                  </Pie>
                                  <Tooltip
                                    formatter={(v: any) =>
                                      `${amount(Number(v))} · ${((Number(v) * 10000) / stats.total).toFixed(1)}%`
                                    }
                                  />
                                </PieChart>
                              </ResponsiveContainer>
                            ) : (
                              <div className="empty-donut" aria-hidden="true" />
                            )}
                            <div className="donut-center">
                              <span>
                                {stats.total
                                  ? t("Total sales", "销售总额")
                                  : t("No payments", "暂无收款")}
                              </span>
                              <b title={money(stats.total)}>
                                {stats.total >= 10000000
                                  ? compactUSD.format(stats.total / 100)
                                  : money(stats.total)}
                              </b>
                            </div>
                          </div>
                          <div className="payment-legend">
                            {tenders.map((x) => (
                              <button
                                key={x.key}
                                className="payment-record-link"
                                disabled={!x.value}
                                onClick={() =>
                                  reviewRecords("sessions", {
                                    label: [
                                      "Sessions using " + x.name,
                                      "使用 " + x.name + " 的场次",
                                    ],
                                    tender: x.key,
                                    status: "held",
                                  })
                                }
                                aria-label={
                                  t("View ", "查看 ") +
                                  x.name +
                                  t(" records", " 记录")
                                }
                              >
                                <span>
                                  <i style={{ background: x.color }} />
                                  {x.name}
                                </span>
                                <b>
                                  {paymentAmounts
                                    ? amount(x.value)
                                    : stats.total
                                      ? (
                                          (x.value * 10000) /
                                          stats.total
                                        ).toFixed(1) + "%"
                                      : "—"}{" "}
                                  <ArrowUpRight size={12} />
                                </b>
                              </button>
                            ))}
                          </div>
                        </section>
                      </div>
                    </>
                  )}
                  {(rows.length > 0 || inventory.length > 0) && (
                    <section
                      className="workflow-actions"
                      aria-label={t("Next actions", "下一步操作")}
                    >
                      <button
                        onClick={() =>
                          reviewRecords("sessions", {
                            label: missingCosts
                              ? [
                                  "Held sessions with missing costs",
                                  "待补成本的已开市场次",
                                ]
                              : stats.held.length
                                ? ["Held market days", "已开市场次"]
                                : ["Market days", "市集场次"],
                            status: missingCosts
                              ? "incomplete"
                              : stats.held.length
                                ? "held"
                                : "",
                          })
                        }
                      >
                        <NotebookPen size={20} />
                        <span>
                          <b>
                            {missingCosts
                              ? t("Complete missing costs", "补齐场次成本")
                              : t("Review market days", "检查场次记录")}
                          </b>
                          <small>
                            {missingCosts || stats.held.length || rows.length}{" "}
                            {t(
                              (missingCosts ||
                                stats.held.length ||
                                rows.length) === 1
                                ? "record"
                                : "records",
                              "条记录",
                            )}
                          </small>
                        </span>
                        <ArrowRight size={16} />
                      </button>
                      <button
                        onClick={() =>
                          reviewRecords("inventory", {
                            label: spoiledRecords
                              ? ["Inventory with spoilage", "有损耗的库存记录"]
                              : ["Inventory records", "库存记录"],
                            status: spoiledRecords ? "spoiled" : "",
                          })
                        }
                      >
                        <PackageOpen size={20} />
                        <span>
                          <b>
                            {spoiledRecords
                              ? t("Review spoilage", "检查库存损耗")
                              : t("Review inventory", "查看库存流水")}
                          </b>
                          <small>
                            {spoiledRecords || inventory.length}{" "}
                            {t(
                              (spoiledRecords || inventory.length) === 1
                                ? "record"
                                : "records",
                              "条记录",
                            )}
                          </small>
                        </span>
                        <ArrowRight size={16} />
                      </button>
                      <button onClick={() => workspace.navigate("exchange")}>
                        <Upload size={20} />
                        <span>
                          <b>{t("Import records", "导入已有表格")}</b>
                          <small>
                            {t(
                              "Preview → validate → save",
                              "预览 → 校验 → 保存",
                            )}
                          </small>
                        </span>
                        <ArrowRight size={16} />
                      </button>
                    </section>
                  )}
                  {stats.held.length > 0 && (
                    <>
                      <div className="secondary-row">
                        <section className="card">
                          <div className="card-head">
                            <div>
                              <h2>
                                {t("Monthly payment mix", "月度支付构成")}
                              </h2>
                              <p>
                                {t(
                                  "Actual tender amounts · USD",
                                  "各支付方式的记录金额 · 美元",
                                )}
                              </p>
                            </div>
                          </div>
                          <div className="chart-wrap">
                            <ResponsiveContainer width="100%" height={225}>
                              <BarChart
                                data={monthly}
                                margin={{ left: 0, right: 12, top: 10 }}
                              >
                                <CartesianGrid
                                  vertical={false}
                                  stroke="#e9ece6"
                                />
                                <XAxis
                                  dataKey="date"
                                  axisLine={false}
                                  tickLine={false}
                                />
                                <YAxis
                                  width={60}
                                  tickFormatter={axisUSD}
                                  axisLine={false}
                                  tickLine={false}
                                />
                                <Tooltip
                                  formatter={(v: any, n: any) => [
                                    amount(Number(v)),
                                    tenders.find((x) => x.key === n)?.name ?? n,
                                  ]}
                                />
                                {tenderKeys.map((k, i) => (
                                  <Bar
                                    key={k}
                                    dataKey={k}
                                    stackId="sales"
                                    fill={colors[i]}
                                    maxBarSize={50}
                                    isAnimationActive={false}
                                    onClick={(entry) => {
                                      if (entry.payload?.date)
                                        reviewPeriod(
                                          entry.payload.date,
                                          "month",
                                          k,
                                        );
                                    }}
                                    cursor="pointer"
                                  />
                                ))}
                              </BarChart>
                            </ResponsiveContainer>
                          </div>
                          <div className="monthly-key">
                            {tenders
                              .filter((x) => x.value > 0)
                              .map((x) => (
                                <span key={x.key}>
                                  <i style={{ background: x.color }} />
                                  {x.name}
                                </span>
                              ))}
                          </div>
                          <details
                            className="chart-data"
                            open={chartTables.monthly ?? false}
                            onToggle={(event) =>
                              workspace.setChartTable(
                                "monthly",
                                event.currentTarget.open,
                              )
                            }
                          >
                            <summary>
                              {t("View monthly records", "查看月度记录")}
                            </summary>
                            <div className="table-scroll">
                              <table>
                                <thead>
                                  <tr>
                                    <th>{t("Month", "月份")}</th>
                                    {tenders.map((x) => (
                                      <th key={x.key}>{x.name}</th>
                                    ))}
                                  </tr>
                                </thead>
                                <tbody>
                                  {monthly.map((row) => (
                                    <tr key={row.date}>
                                      <td>{row.date}</td>
                                      {tenders.map((x) => (
                                        <td key={x.key}>
                                          <button
                                            className="chart-record-link"
                                            disabled={!row[x.key]}
                                            aria-label={
                                              t("View ", "查看 ") +
                                              x.name +
                                              " " +
                                              row.date
                                            }
                                            onClick={() =>
                                              reviewPeriod(
                                                row.date,
                                                "month",
                                                x.key,
                                              )
                                            }
                                          >
                                            {amount(row[x.key])}
                                          </button>
                                        </td>
                                      ))}
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          </details>
                        </section>
                        <section className="card top-days">
                          <div className="card-head">
                            <div>
                              <h2>{t("Top market days", "销售最高的日期")}</h2>
                              <p>
                                {t(
                                  "Across the current selection · USD",
                                  "当前筛选内按每日合计排序 · 美元",
                                )}
                              </p>
                            </div>
                          </div>
                          {topDays.map((r, i) => (
                            <button
                              className="ranking"
                              key={r.date}
                              onClick={() => reviewPeriod(r.date, "day")}
                              aria-label={
                                t("View top day ", "查看高销售日 ") + r.date
                              }
                            >
                              <span className="rank-number">0{i + 1}</span>
                              <div>
                                <b>{r.date}</b>
                                <span>
                                  {r.count}{" "}
                                  {t(
                                    r.count === 1 ? "session" : "sessions",
                                    "场",
                                  )}
                                </span>
                              </div>
                              <strong>
                                {amount(r.total)} <ArrowUpRight size={13} />
                              </strong>
                            </button>
                          ))}
                        </section>
                      </div>
                      {missingCosts > 0 && (
                        <section className="follow-up">
                          <div className="follow-icon">
                            <Info size={21} />
                          </div>
                          <div>
                            <h3>
                              {t(
                                "Keep an eye on the gaps.",
                                "也看看记录中的空白。",
                              )}
                            </h3>
                            <p>
                              {t(
                                `Complete costs for ${missingCosts === 1 ? "1 session" : missingCosts + " sessions"} before interpreting contribution or funding needs. Payment assistance is already included in sales.`,
                                `${missingCosts} 个场次成本未填全，补齐后才能解释场次贡献或资金缺口。援助支付已计入销售额。`,
                              )}
                            </p>
                          </div>
                          <button
                            onClick={() =>
                              reviewRecords("sessions", {
                                label: [
                                  "Held sessions with missing costs",
                                  "待补成本的已开市场次",
                                ],
                                status: "incomplete",
                              })
                            }
                          >
                            {t("Review records", "检查记录")}
                            <ArrowRight size={17} />
                          </button>
                        </section>
                      )}
                    </>
                  )}
                  {!!rows.length && (
                    <Insights
                      rows={rows}
                      t={t}
                      onReview={(focus) => reviewRecords("sessions", focus)}
                    />
                  )}
                </>
              ) : page === "sessions" ? (
                <section className="card records-card session-log">
                  <div className="card-head">
                    <div>
                      <h2 ref={registerHeading} tabIndex={-1}>
                        {t("Market-day register", "场次台账")}
                      </h2>
                      <p>
                        {t(
                          "Revenue belongs to the seller recorded here. These are session contributions, not organization-wide profit.",
                          "按实际销售主体登记；此处是场次贡献，不是机构整体利润。",
                        )}
                      </p>
                    </div>
                  </div>
                  {registerTotals && registerTotals.held > 0 && (
                    <dl
                      className="register-summary"
                      aria-live="polite"
                      aria-label={t("Filtered totals", "筛选结果合计")}
                    >
                      {selectedTender && (
                        <div className="selected-payment">
                          <dt>
                            <i style={{ background: selectedTender.color }} />
                            {selectedTender.name}
                          </dt>
                          <dd>{money(registerTotals.payment)}</dd>
                        </div>
                      )}
                      <div>
                        <dt>
                          {t("Sales · all methods", "销售额 · 全部支付方式")}
                        </dt>
                        <dd>{money(registerTotals.sales)}</dd>
                      </div>
                      <div>
                        <dt>
                          {t("Contribution", "场次贡献")} ·{" "}
                          {registerTotals.complete}/{registerTotals.held}{" "}
                          {t("complete", "成本完整")}
                        </dt>
                        <dd>
                          {money(
                            registerTotals.complete
                              ? registerTotals.contribution
                              : null,
                          )}
                        </dd>
                      </div>
                    </dl>
                  )}
                  {foundSessions.length ? (
                    <div
                      className="table-scroll"
                      tabIndex={0}
                      role="region"
                      aria-label={t("Market day details", "场次明细")}
                    >
                      <table>
                        <thead>
                          <tr>
                            {salesLabels.map((h) => (
                              <th key={h}>{h}</th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {foundSessions
                            .slice(offset, offset + pageSize)
                            .map((s) => (
                              <tr key={s.id}>
                                <td>
                                  <b>{s.date}</b>
                                  <span>{s.market}</span>
                                  <small>
                                    {s.session} ·{" "}
                                    {s.format === "mobile"
                                      ? t("mobile", "流动")
                                      : t("onsite", "固定")}{" "}
                                    ·{" "}
                                    {s.status === "held"
                                      ? t("held", "已开市")
                                      : t("cancelled", "已取消")}
                                  </small>
                                </td>
                                <td data-label={salesLabels[1]}>
                                  {money(sales(s))}
                                </td>
                                <td
                                  data-label={salesLabels[2]}
                                  className={
                                    selectedTender ? "selected-payment" : ""
                                  }
                                >
                                  {money(s.tenders[registerTender || "snap"])}
                                </td>
                                <td data-label={salesLabels[3]}>
                                  {s.transactions ?? "—"}
                                </td>
                                <td data-label={salesLabels[4]}>
                                  {money(totalCosts(s))}
                                </td>
                                <td
                                  data-label={salesLabels[5]}
                                  className={
                                    s.status === "held" &&
                                    totalCosts(s) !== null &&
                                    sales(s) - totalCosts(s)! < 0
                                      ? "negative"
                                      : ""
                                  }
                                >
                                  {s.status === "cancelled"
                                    ? "—"
                                    : totalCosts(s) === null
                                      ? t("Unknown", "未知")
                                      : money(sales(s) - totalCosts(s)!)}
                                </td>
                                <td
                                  data-label={salesLabels[6]}
                                  className="source-cell"
                                >
                                  {s.source_ref}
                                </td>
                                <td>
                                  <div className="row-actions">
                                    <button
                                      aria-label={`Edit ${s.date} ${s.market}`}
                                      onClick={() =>
                                        setEditor({
                                          kind: "sessions",
                                          record: s,
                                        })
                                      }
                                    >
                                      <Pencil size={15} />
                                    </button>
                                    <button
                                      aria-label={`Delete ${s.date} ${s.market}`}
                                      onClick={() =>
                                        setRemove({
                                          kind: "sessions",
                                          record: s,
                                        })
                                      }
                                    >
                                      <Trash2 size={15} />
                                    </button>
                                  </div>
                                </td>
                              </tr>
                            ))}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <Empty
                      title={
                        state.sessions.length
                          ? t("No matching market days.", "没有匹配的场次。")
                          : t("No market days yet.", "暂无场次记录。")
                      }
                      detail={t(
                        "Add a record or adjust your filters.",
                        "请新增记录，或调整筛选。",
                      )}
                      action={
                        state.sessions.length ? clearRegisterFilters : undefined
                      }
                      label={t("Clear filters", "清除筛选")}
                    />
                  )}
                </section>
              ) : page === "inventory" ? (
                <>
                  <div className="inventory-note">
                    <PackageOpen size={20} />
                    <p>
                      {t(
                        "Opening + received = sold + donated + spoiled + transferred out + closing. Keep each product and unit separate; unlike units are never totaled.",
                        "期初 + 入库 = 售出 + 捐赠 + 损耗 + 调出 + 期末。不同商品和单位分别登记，不混加数量。",
                      )}
                    </p>
                  </div>
                  <InventoryVisuals
                    rows={foundInventory}
                    t={t}
                    activeId={inventoryChartId}
                    onSelect={workspace.setInventoryChartId}
                    totalsOpen={chartTables.inventory ?? false}
                    onToggleTotals={(open) =>
                      workspace.setChartTable("inventory", open)
                    }
                    locked={busy || (mode === "actual" && !connected)}
                    onEdit={(record) =>
                      setEditor({ kind: "inventory", record })
                    }
                    onReviewSession={(record) =>
                      reviewRecords("sessions", {
                        label: [
                          "Market day for " + record.product,
                          record.product + " 对应的销售场次",
                        ],
                        market:
                          sites.find((market) =>
                            matchesMarket(record, market),
                          ) ?? record.market,
                        from: record.date,
                        to: record.date,
                        session: record.session,
                      })
                    }
                  />
                  <section className="card records-card">
                    <div className="card-head">
                      <div>
                        <h2 ref={registerHeading} tabIndex={-1}>
                          {t("Stock movement register", "库存流水")}
                        </h2>
                        <p>
                          {t(
                            "Transferred quantities are outbound. Record the receiving stop under received.",
                            "调拨数量为调出，接收点位在入库字段登记。",
                          )}
                        </p>
                      </div>
                    </div>
                    {foundInventory.length ? (
                      <div
                        className="table-scroll"
                        tabIndex={0}
                        role="region"
                        aria-label={t("Inventory details", "库存明细")}
                      >
                        <table>
                          <thead>
                            <tr>
                              {inventoryLabels.map((x) => (
                                <th key={x}>{x}</th>
                              ))}
                            </tr>
                          </thead>
                          <tbody>
                            {foundInventory
                              .slice(offset, offset + pageSize)
                              .map((s) => (
                                <tr key={s.id}>
                                  <td>
                                    <b>{s.date}</b>
                                    <span>{s.market}</span>
                                    <small>{s.session}</small>
                                  </td>
                                  <td data-label={inventoryLabels[1]}>
                                    <b>{s.product}</b>
                                    <span>{s.unit}</span>
                                  </td>
                                  {(
                                    [
                                      "opening",
                                      "received",
                                      "sold",
                                      "donated",
                                      "spoiled",
                                      "transferred",
                                      "closing",
                                    ] as const
                                  ).map((k, i) => (
                                    <td
                                      key={k}
                                      data-label={inventoryLabels[i + 2]}
                                    >
                                      {s[k]}
                                    </td>
                                  ))}
                                  <td>
                                    <div className="row-actions">
                                      <button
                                        aria-label={`Edit ${s.product}`}
                                        onClick={() =>
                                          setEditor({
                                            kind: "inventory",
                                            record: s,
                                          })
                                        }
                                      >
                                        <Pencil size={15} />
                                      </button>
                                      <button
                                        aria-label={`Delete ${s.product}`}
                                        onClick={() =>
                                          setRemove({
                                            kind: "inventory",
                                            record: s,
                                          })
                                        }
                                      >
                                        <Trash2 size={15} />
                                      </button>
                                    </div>
                                  </td>
                                </tr>
                              ))}
                          </tbody>
                        </table>
                      </div>
                    ) : (
                      <Empty
                        title={
                          state.inventory.length
                            ? t(
                                "No matching inventory records.",
                                "没有匹配的库存记录。",
                              )
                            : t("No inventory records yet.", "暂无库存记录。")
                        }
                        detail={t(
                          "Log measured quantities in a consistent unit.",
                          "按一致的实测单位录入商品数量。",
                        )}
                        action={
                          state.inventory.length
                            ? clearRegisterFilters
                            : undefined
                        }
                        label={t("Clear filters", "清除筛选")}
                      />
                    )}
                  </section>
                </>
              ) : page === "exchange" ? (
                <Exchange
                  key={mode}
                  t={t}
                  state={state}
                  mode={mode}
                  busy={busy}
                  connected={connected}
                  exportFile={exportFile}
                  mutate={mutate}
                  setError={setError}
                  onOpenRecords={(kind) =>
                    workspace.navigate(
                      kind === "quotes" ? "procurement" : kind,
                      true,
                    )
                  }
                />
              ) : page === "procurement" ? (
                <Procurement
                  key={mode}
                  state={state}
                  mode={mode}
                  t={t}
                  busy={busy}
                  connected={connected}
                  mutate={mutate}
                />
              ) : (
                <Planning t={t} />
              )}
            </>
          )}
          {!loading &&
            !invalidRange &&
            ["sessions", "inventory"].includes(page) && (
              <div className="pagination">
                <span>
                  {registerCount ? offset + 1 : 0}–
                  {Math.min(offset + pageSize, registerCount)} / {registerCount}
                </span>
                <label>
                  {t("Rows per page", "每页行数")}{" "}
                  <select
                    aria-label="Rows per page"
                    value={pageSize}
                    onChange={(e) =>
                      workspace.setPageSize(Number(e.target.value))
                    }
                  >
                    {[25, 50, 100].map((n) => (
                      <option key={n}>{n}</option>
                    ))}
                  </select>
                </label>
                <button
                  className="btn secondary"
                  disabled={safePage === 1}
                  onClick={() => turnRegisterPage(safePage - 1)}
                >
                  {t("Previous", "上一页")}
                </button>
                <span>
                  {safePage} / {lastPage}
                </span>
                <button
                  className="btn secondary"
                  disabled={safePage === lastPage}
                  onClick={() => turnRegisterPage(safePage + 1)}
                >
                  {t("Next", "下一页")}
                </button>
              </div>
            )}
          <footer className="page-footer">
            <span>
              <Leaf size={13} />{" "}
              {t(
                "Healthy Harvest Market Operations · Built by Lucas Yan for the Rutgers Community Farmers Market",
                "Healthy Harvest 市集运营 · 由 Lucas Yan 为 Rutgers Community Farmers Market 制作",
              )}
            </span>
            <span>
              {mode === "demo"
                ? t(
                    "RUTGERS MBS EXTERNSHIP EXCHANGE · FALL 2026",
                    "RUTGERS MBS EXTERNSHIP EXCHANGE · 2026 秋季",
                  )
                : t("LOCAL RECORDS · AMERICA/NEW_YORK", "本地记录 · 纽约时区")}
            </span>
          </footer>
        </div>
      </main>
      {exportOpen && (
        <Modal
          title={t("Export workbook", "导出工作簿")}
          close={() => setExportOpen(false)}
          t={t}
        >
          <div className="export-choices">
            <p>
              <b>{market || t("All market stops", "所有点位")}</b>
              <br />
              {from || t("Start", "最早")} → {to || t("End", "最新")}
            </p>
            <button
              disabled={!rows.length && !inventory.length}
              onClick={() => {
                setExportOpen(false);
                exportFile(
                  {
                    scope: `Market: ${market || "All stops"} | Dates: ${from || "Start"} to ${to || "End"} | Supplier quotes excluded`,
                  },
                  { sessions: rows, inventory, quotes: [] },
                );
              }}
            >
              <FileSpreadsheet size={20} />
              <span>
                <b>{t("Export selection", "导出当前筛选")}</b>
                <small>
                  {t(
                    `Market sessions: ${rows.length} · Inventory records: ${inventory.length} · No supplier quotes`,
                    `场次 ${rows.length} 条 · 库存 ${inventory.length} 条 · 不含供应商报价`,
                  )}
                </small>
              </span>
              <Download size={16} />
            </button>
            <button
              onClick={() => {
                setExportOpen(false);
                exportFile();
              }}
            >
              <Database size={20} />
              <span>
                <b>{t("Export entire workspace", "导出整个工作区")}</b>
                <small>
                  {t(
                    "All dates and stops, including supplier quotes",
                    "所有日期和点位，含供应商报价",
                  )}
                </small>
              </span>
              <Download size={16} />
            </button>
          </div>
        </Modal>
      )}
      {editor && (
        <Editor
          kind={editor.kind}
          record={editor.record}
          t={t}
          busy={busy}
          conflict={
            mode === "actual"
              ? recordConflict(actual, editor.kind, editor.record)
              : null
          }
          suggestions={state}
          defaults={{ market, date: from && from === to ? from : today() }}
          close={() => setEditor(null)}
          save={async (record) => {
            const result = await mutate({
              type: "save",
              kind: editor.kind,
              record,
              original: editor.record,
            });
            if (result.ok) setEditor(null);
            return result;
          }}
        />
      )}
      {remove && (
        <DeleteRecordDialog
          title={t("Delete this record?", "删除这条记录？")}
          description={t(
            "Export a backup first if you may need this record later.",
            "如果后续还需此记录，请先导出备份。",
          )}
          keepLabel={t("Keep record", "保留")}
          confirmLabel={t("Delete record", "删除记录")}
          close={() => setRemove(null)}
          busy={busy}
          conflict={
            mode === "actual"
              ? recordConflict(actual, remove.kind, remove.record)
              : null
          }
          remove={() =>
            mutate({
              type: "delete",
              kind: remove.kind,
              original: remove.record,
            })
          }
          t={t}
        />
      )}
    </div>
  );
}
function Metric({
  icon: Icon,
  label,
  value,
  detail,
  accent = false,
}: {
  icon: typeof Wallet;
  label: string;
  value: string;
  detail: string;
  accent?: boolean;
}) {
  return (
    <article className={"metric " + (accent ? "metric-accent" : "")}>
      <span>
        <Icon aria-hidden="true" size={17} />
        {label}
      </span>
      <strong>{value}</strong>
      <p>{detail}</p>
    </article>
  );
}
function Empty({
  title,
  detail,
  action,
  label,
}: {
  title: string;
  detail: string;
  action?: () => void;
  label?: string;
}) {
  return (
    <div className="empty-state">
      <Database size={29} />
      <h3>{title}</h3>
      <p>{detail}</p>
      {action && (
        <button className="btn primary" onClick={action}>
          {label}
          <ArrowRight size={15} />
        </button>
      )}
    </div>
  );
}
function Editor({
  kind,
  record,
  t,
  busy,
  conflict,
  close,
  save,
  suggestions,
  defaults,
}: {
  kind: "sessions" | "inventory";
  record?: Session | Inventory;
  t: (a: string, b: string) => string;
  busy: boolean;
  conflict: RecordConflict | null;
  close: () => void;
  save: (r: Session | Inventory) => Promise<WriteResult>;
  suggestions: Dataset;
  defaults: { market: string; date: string };
}) {
  const [error, setError] = useState("");
  const form = useRef<HTMLFormElement>(null);
  const isSession = kind === "sessions";
  const r = record as any;
  const listId = React.useId();
  const [values, setValues] = useState<Record<string, string>>({});
  const readValues = () => {
    if (form.current)
      setValues(
        Object.fromEntries(new FormData(form.current)) as Record<
          string,
          string
        >,
      );
  };
  React.useLayoutEffect(readValues, []);
  const lists: Record<string, string[]> = {
    market: [
      ...new Set(
        [...suggestions.sessions, ...suggestions.inventory].map(
          (row) => row.market,
        ),
      ),
    ],
    session: [
      ...new Set(
        [...suggestions.sessions, ...suggestions.inventory].map(
          (row) => row.session,
        ),
      ),
    ],
    product: [...new Set(suggestions.inventory.map((row) => row.product))],
    unit: [...new Set(suggestions.inventory.map((row) => row.unit))],
  };
  const quantity = (key: string) =>
    values[key]?.trim() &&
    Number.isFinite(Number(values[key])) &&
    Number(values[key]) >= 0
      ? Number(values[key])
      : null;
  const stockKeys = [
    "opening",
    "received",
    "sold",
    "donated",
    "spoiled",
    "transferred",
  ];
  const stockValues = stockKeys.map(quantity);
  const expectedClosing = stockValues.every((value) => value !== null)
    ? Number(
        (
          stockValues[0]! +
          stockValues[1]! -
          stockValues.slice(2).reduce<number>((sum, value) => sum + value!, 0)
        ).toFixed(8),
      )
    : null;
  const closing = quantity("closing");
  const difference =
    expectedClosing !== null && closing !== null
      ? Number((closing - expectedClosing).toFixed(8))
      : null;
  const paymentValues = tenderKeys.map((key) => {
    try {
      return centsFrom(values[key]);
    } catch {
      return null;
    }
  });
  const paymentsEntered = paymentValues.filter(
    (value) => value !== null,
  ).length;
  const paymentTotal = paymentValues.reduce<number>(
    (sum, value) => sum + (value ?? 0),
    0,
  );
  function field(
    name: string,
    label: string,
    opts: {
      type?: string;
      value?: any;
      required?: boolean;
      step?: string;
      placeholder?: string;
    } = {},
  ) {
    return (
      <label className="field" key={name}>
        {label}
        <input
          name={name}
          type={opts.type ?? "text"}
          defaultValue={
            opts.value ??
            r?.[name] ??
            (name === "market" ? defaults.market : "")
          }
          required={opts.required ?? true}
          step={opts.step}
          min={opts.type === "number" ? "0" : undefined}
          placeholder={opts.placeholder}
          inputMode={
            opts.type === "number"
              ? opts.step === "1"
                ? "numeric"
                : "decimal"
              : undefined
          }
          list={lists[name]?.length ? `${listId}-${name}` : undefined}
        />
      </label>
    );
  }
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy || conflict) return;
    setError("");
    const f = new FormData(e.currentTarget);
    const v = (k: string) => String(f.get(k) ?? "").trim();
    try {
      const common = {
        id: r?.id ?? crypto.randomUUID(),
        date: v("date"),
        market: v("market"),
        session: v("session"),
        source_ref: v("source_ref"),
        notes: v("notes"),
      };
      let result: Session | Inventory;
      if (isSession)
        result = sessionSchema.parse({
          ...common,
          format: v("format"),
          status: v("status"),
          transactions:
            v("transactions") === "" ? null : Number(v("transactions")),
          tenders: Object.fromEntries(
            tenderKeys.map((k) => [k, centsFrom(v(k))]),
          ),
          costs: Object.fromEntries(
            costKeys.map((k) => [k, centsFrom(v("cost_" + k), true)]),
          ),
        });
      else
        result = inventorySchema.parse({
          ...common,
          product: v("product"),
          unit: v("unit"),
          ...Object.fromEntries(
            [
              "opening",
              "received",
              "sold",
              "donated",
              "spoiled",
              "transferred",
              "closing",
            ].map((k) => [k, Number(v(k))]),
          ),
        });
      const outcome = await save(result);
      if (!outcome.ok) setError(outcome.message);
    } catch (e: any) {
      setError(
        e.issues
          ?.map((i: any) => `${i.path.join(".")}: ${i.message}`)
          .join("; ") ?? e.message,
      );
    }
  }
  return (
    <Modal
      title={
        isSession
          ? t(
              record ? "Edit market day" : "Log a market day",
              record ? "编辑场次" : "录入一场市集",
            )
          : t(
              record ? "Edit inventory" : "Log inventory",
              record ? "编辑库存" : "录入库存",
            )
      }
      close={close}
      busy={busy}
      t={t}
      protectChanges
    >
      <form onSubmit={submit} ref={form} onInput={readValues}>
        {Object.entries(lists).map(([key, options]) => (
          <datalist id={`${listId}-${key}`} key={key}>
            {options.map((value) => (
              <option key={value} value={value} />
            ))}
          </datalist>
        ))}
        <fieldset disabled={busy}>
          <div className="form-grid">
            {field("date", t("Market date", "开市日期"), {
              type: "date",
              value: r?.date ?? defaults.date,
            })}
            {field("market", t("Market / stop name", "市集 / 点位名称"))}
            {field(
              "session",
              t("Session (e.g. AM or Main)", "场次（如 AM 或 Main）"),
              { value: r?.session ?? "Main" },
            )}
            {isSession ? (
              <label className="field">
                {t("Format", "类型")}
                <select name="format" defaultValue={r?.format ?? "mobile"}>
                  <option value="mobile">{t("Mobile", "流动市集")}</option>
                  <option value="onsite">{t("On-site", "固定市集")}</option>
                </select>
              </label>
            ) : (
              field("product", t("Product name", "商品名称"))
            )}
            {isSession ? (
              <label className="field">
                {t("Status", "状态")}
                <select name="status" defaultValue={r?.status ?? "held"}>
                  <option value="held">{t("Held", "已开市")}</option>
                  <option value="cancelled">{t("Cancelled", "已取消")}</option>
                </select>
              </label>
            ) : (
              field("unit", t("Unit (lb, kg, bag…)", "单位（lb、kg、袋等）"))
            )}
            {isSession &&
              field(
                "transactions",
                t("Transactions · blank if unknown", "交易笔数 · 未知留空"),
                { type: "number", step: "1", required: false },
              )}
          </div>
          {isSession ? (
            <>
              <div className="form-section-head">
                <h3>{t("Actual payments · USD", "实际支付构成 · 美元")}</h3>
                <button
                  type="button"
                  className="text-btn"
                  onClick={() => {
                    for (const k of tenderKeys) {
                      const el = form.current!.elements.namedItem(
                        k,
                      ) as HTMLInputElement;
                      if (!el.value) el.value = "0";
                    }
                    readValues();
                  }}
                >
                  {t(
                    "Confirm empty payment fields as 0",
                    "确认未填支付字段为 0",
                  )}
                </button>
              </div>
              <p className="form-help">
                {t(
                  "Use mutually exclusive net amounts. Include assistance in sales once. Enter 0 for unused tenders.",
                  "各支付金额不重叠，采用退款后净额；援助支付只计入一次。未使用的支付方式填 0。",
                )}
              </p>
              <div className="form-grid three">
                {tenderKeys.map((k, i) =>
                  field(
                    k,
                    [
                      t("Cash", "现金"),
                      t("Credit / debit", "银行卡"),
                      "SNAP / EBT",
                      "Market Bucks",
                      "WIC / FMNP",
                      t("Other", "其他"),
                    ][i],
                    {
                      type: "number",
                      step: "0.01",
                      value:
                        r?.tenders[k] === undefined ? "" : r.tenders[k] / 100,
                    },
                  ),
                )}
              </div>
              <div className="entry-preview" aria-live="polite">
                <span>
                  {t("Payments entered", "已填支付金额")}
                  <strong>{money(paymentTotal)}</strong>
                </span>
                <small>
                  {paymentsEntered} /{" "}
                  {t(
                    "6 payment fields confirmed. Blank fields are still unknown.",
                    "6 项支付字段已填写；空白仍为未知。",
                  )}
                </small>
              </div>
              <h3 className="form-section-title">
                {t("Session costs · USD", "场次成本 · 美元")}
              </h3>
              <p className="form-help">
                {t(
                  "Unknown costs stay blank. Produce cost means goods consumed including losses; do not count purchases and losses twice.",
                  "未知成本留空。农产品成本指已消耗成本（含损耗），勿把采购与损耗重复计入。",
                )}
              </p>
              <div className="form-grid">
                {costKeys.map((k, i) =>
                  field(
                    "cost_" + k,
                    [
                      t("Produce consumed", "农产品消耗成本"),
                      t("Labor / staff time", "人工 / 工作时间成本"),
                      t("Transport", "运输"),
                      t("Other costs", "其他成本"),
                    ][i],
                    {
                      type: "number",
                      step: "0.01",
                      value: r?.costs[k] == null ? "" : r.costs[k] / 100,
                      required: false,
                    },
                  ),
                )}
              </div>
            </>
          ) : (
            <>
              <h3 className="form-section-title">
                {t(
                  "Measured quantities · use the same unit",
                  "实测数量 · 使用同一单位",
                )}
              </h3>
              <p className="form-help">
                {t(
                  "Opening + received must equal sold + donated + spoiled + transferred out + closing. Enter 0 when confirmed.",
                  "期初 + 入库 = 售出 + 捐赠 + 损耗 + 调出 + 期末。确认无数量时填 0。",
                )}
              </p>
              <div className="form-grid three">
                {[
                  "opening",
                  "received",
                  "sold",
                  "donated",
                  "spoiled",
                  "transferred",
                  "closing",
                ].map((k, i) =>
                  field(
                    k,
                    [
                      t("Opening", "期初"),
                      t("Received", "入库"),
                      t("Sold", "售出"),
                      t("Donated", "捐赠"),
                      t("Spoiled", "损耗"),
                      t("Transferred out", "调出"),
                      t("Closing", "期末"),
                    ][i],
                    { type: "number", step: "any" },
                  ),
                )}
              </div>
              <div
                className={`entry-preview ${difference !== null && Math.abs(difference) >= 0.00001 ? "needs-attention" : ""}`}
                aria-live="polite"
              >
                <span>
                  {t("Expected closing stock", "按收发计算的期末库存")}
                  <strong>
                    {expectedClosing ?? "—"} {values.unit}
                  </strong>
                </span>
                <small>
                  {expectedClosing === null
                    ? t(
                        "Fill the other six quantities to calculate closing stock.",
                        "填齐前六项数量，即可计算期末库存。",
                      )
                    : expectedClosing < 0
                      ? t(
                          "Outflows exceed available stock. Check the entered quantities.",
                          "出库合计超过可用库存，请核对数量。",
                        )
                      : difference === null
                        ? t(
                            "Enter the measured closing stock, or use the calculated quantity.",
                            "填写实测期末库存，或使用计算数量。",
                          )
                        : Math.abs(difference) < 0.00001
                          ? t("Stock balances.", "库存已平衡。")
                          : `${t("Difference: ", "差额：")}${difference} ${values.unit ?? ""}`}
                </small>
                <button
                  className="btn secondary"
                  type="button"
                  disabled={expectedClosing === null || expectedClosing < 0}
                  onClick={() => {
                    (
                      form.current!.elements.namedItem(
                        "closing",
                      ) as HTMLInputElement
                    ).value = String(expectedClosing);
                    readValues();
                  }}
                >
                  {t("Use calculated closing", "填入计算期末量")}
                </button>
              </div>
            </>
          )}
          {field(
            "source_ref",
            t(
              "Source reference · sheet, receipt or record ID",
              "来源 · 表格、凭证或记录编号",
            ),
            {
              placeholder: t(
                "e.g. Manager log / 2026-11-10",
                "例如：经理台账 / 2026-11-10",
              ),
            },
          )}
          <label className="field">
            {t("Notes (optional)", "备注（选填）")}
            <textarea name="notes" defaultValue={r?.notes ?? ""} rows={2} />
          </label>
          <RecordFeedback message={error} conflict={conflict} t={t} />
          <div className="modal-actions">
            <button type="button" className="btn secondary" data-dialog-dismiss>
              {t("Cancel", "取消")}
            </button>
            <button
              className="btn primary"
              type="submit"
              disabled={Boolean(conflict)}
            >
              {busy ? t("Saving…", "保存中…") : t("Save record", "保存记录")}
              <Check size={16} />
            </button>
          </div>
        </fieldset>
      </form>
    </Modal>
  );
}
function Planning({ t }: { t: (a: string, b: string) => string }) {
  const defaults = {
    price: 4.5,
    cost: 2,
    volume: 120,
    shrink: 8,
    labor: 110,
    transport: 35,
    other: 15,
    accessGap: 180,
    support: 0,
  };
  const [p, setP] = useState(defaults);
  const result = crossSubsidy(p);
  const sensitivity = Array.from({ length: 11 }, (_, i) => ({
    loss: i * 10,
    ...crossSubsidy({ ...p, shrink: i * 10 }),
  }));
  const fields: [keyof typeof p, string, string, string][] = [
    ["price", "Standard-stop selling price", "常规点位售价", "USD / unit"],
    ["cost", "Purchase cost", "采购价", "USD / unit"],
    ["volume", "Units purchased", "采购数量", "units"],
    ["shrink", "Unsold / lost before revenue", "未售或损耗占比", "%"],
    ["labor", "Labor / staff time", "人工成本", "USD / session"],
    ["transport", "Transport", "运输成本", "USD / session"],
    ["other", "Other session costs", "其他场次成本", "USD / session"],
    [
      "accessGap",
      "Access-stop funding gap",
      "可及性点位资金缺口",
      "USD / period",
    ],
    [
      "support",
      "Eligible committed support",
      "可用于该期间的已承诺支持",
      "USD / period",
    ],
  ];
  return (
    <>
      <div className="scenario-banner">
        <ChartNoAxesCombined size={21} />
        <div>
          <b>{t("Assumptions, not a forecast.", "这是假设测算，不是预测。")}</b>
          <span>
            {t(
              "Illustrative starting values. No real financial inputs have been loaded. Test a price without changing prices for customers.",
              "起始值仅为示例，尚未载入真实财务数据。调整参数不会改变顾客实际价格。",
            )}
          </span>
        </div>
      </div>
      <div className="planning-grid">
        <section className="card scenario-inputs">
          <div className="card-head">
            <div>
              <h2>
                {t("Can one stop support another?", "一个点位能支持另一个吗？")}
              </h2>
              <p>
                {t(
                  "A first-pass contribution model for the cross-subsidy idea raised in the meeting.",
                  "把会议里的跨点位补贴想法，拆成可检查的场次贡献测算。",
                )}
              </p>
            </div>
          </div>
          <div className="form-grid">
            {fields.map(([key, en, cn, unit]) => (
              <label className="field" key={key}>
                {t(en, cn)}
                <div className="input-with-unit">
                  <input
                    type="number"
                    min="0"
                    max={key === "shrink" ? 100 : 1000000}
                    step={key === "volume" ? "1" : "0.01"}
                    value={p[key]}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      if (
                        Number.isFinite(v) &&
                        v <= 1000000 &&
                        v >= 0 &&
                        (key !== "shrink" || v <= 100)
                      )
                        setP({ ...p, [key]: v });
                    }}
                  />
                  <span>{unit}</span>
                </div>
              </label>
            ))}
          </div>
          <button className="text-btn" onClick={() => setP(defaults)}>
            {t("Reset illustrative assumptions", "重置示例假设")}
          </button>
        </section>
        <div className="scenario-results">
          <section className="scenario-result-card">
            <div className="eyebrow">
              {t("STANDARD-STOP CONTRIBUTION", "常规点位场次贡献")}
            </div>
            <strong className={result.contribution < 0 ? "negative" : ""}>
              {amount(result.contribution)}
            </strong>
            <p>
              {t(
                "Per held session, before any transfer to an access stop.",
                "每场扣除所列成本后、向可及性点位补贴之前。",
              )}
            </p>
            <div>
              <span>
                {t("Sales after assumed loss", "按假设损失后的销售额")}
              </span>
              <b>{amount(result.revenue)}</b>
            </div>
            <div>
              <span>
                {t("Purchasing + operating costs", "采购 + 所列运营成本")}
              </span>
              <b>{amount(result.cost)}</b>
            </div>
          </section>
          <section className="card result-details">
            <h3>{t("What would it take?", "需要多少场？")}</h3>
            <p className="visits-number">
              {result.visits ?? "—"}{" "}
              <span>{t("standard-stop sessions", "个常规点位场次")}</span>
            </p>
            <p>
              {result.visits === null
                ? t(
                    "This stop does not generate a positive contribution. More sessions with the same economics will not fund the access stop.",
                    "此点位贡献不为正，相同经营条件下增加场次无法补贴可及性点位。",
                  )
                : t(
                    "Rounded up to cover the access-stop gap after eligible support.",
                    "按扣除合格支持后的资金缺口向上取整。",
                  )}
            </p>
            <div className="gap-row">
              <span>
                {t(
                  "Gap after one standard session + support",
                  "一场常规点位与支持后的剩余缺口",
                )}
              </span>
              <b>{amount(result.gap)}</b>
            </div>
            <p className="form-help">
              {t(
                "Quantity and price are independent assumptions here. This does not estimate demand elasticity. It excludes tax, debt, capital replacement and grant restrictions beyond your entered eligible amount.",
                "数量与价格在此独立假设，未估计需求弹性；未单独计税、债务、设备更新，资助仅计入你确认合格的可用金额。",
              )}
            </p>
          </section>
        </div>
      </div>
      <section className="card subsidy-sensitivity">
        <div className="card-head">
          <div>
            <h2>
              {t(
                "How loss changes the contribution",
                "未售与损耗如何影响场次贡献",
              )}
            </h2>
            <p>
              {t(
                "All other assumptions fixed; quantity purchased is charged in full.",
                "保持其他假设不变，采购数量全额计入成本。",
              )}
            </p>
          </div>
          <button
            className="btn secondary"
            onClick={() =>
              download(
                new Blob(
                  [
                    delimited(
                      ["metric", "value"],
                      [
                        ...Object.entries(p),
                        ...Object.entries(result).map(([k, v]) => [
                          "result_" + k,
                          v,
                        ]),
                      ],
                    ),
                  ],
                  { type: "text/csv;charset=utf-8" },
                ),
                `cross-subsidy-assumptions-${today()}.csv`,
              )
            }
          >
            <Download size={16} />
            {t("Export calculation", "导出测算")}
          </button>
        </div>
        <div
          className="sensitivity-chart"
          role="img"
          aria-label="Loss and contribution sensitivity"
        >
          <ResponsiveContainer width="100%" height={270}>
            <LineChart
              data={sensitivity}
              margin={{ top: 10, right: 30, left: 12, bottom: 20 }}
            >
              <CartesianGrid vertical={false} />
              <XAxis
                dataKey="loss"
                tickFormatter={(v) => v + "%"}
                label={{
                  value: t("Unsold / loss share", "未售 / 损耗占比"),
                  position: "insideBottom",
                  offset: -15,
                }}
              />
              <YAxis tickFormatter={(v) => "$" + v} width={65} />
              <Tooltip
                labelFormatter={(v) => v + "%"}
                formatter={(v: any) => amount(Number(v))}
              />
              <ReferenceLine y={0} stroke="#9f7770" />
              <Line
                dataKey="contribution"
                name={t("Contribution", "场次贡献")}
                stroke="#315c48"
                strokeWidth={2.5}
                isAnimationActive={false}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </section>
      <section className="card next-models">
        <div className="card-head">
          <div>
            <h2>
              {t("Where to take the modeling next", "接下来值得做的建模")}
            </h2>
            <p>
              {t(
                "Extend your existing financial and weather models with operational decisions.",
                "在已有财务与天气模型上，增加能回答运营决策的问题。",
              )}
            </p>
          </div>
        </div>
        <div className="model-options">
          {[
            [
              "01",
              "Demand & order quantities",
              "需求与订货量",
              "Use 4–8 weeks of product-level sales, stockouts, spoilage and comparable quotes to estimate demand ranges. Backtest a simple historical baseline before adding weather or a single-period order model.",
              "先积累 4–8 周逐商品销售、缺货、损耗及可比报价，估计需求区间；先回测历史基线，再加入天气变量或单周期订货模型。",
            ],
            [
              "02",
              "Surplus transfer decisions",
              "余货调拨决策",
              "Record transfer time, remaining shelf life, receiving-stop demand and transport cost. Compare expected sale proceeds against donation, spoilage and transfer cost without counting the same goods as two purchases.",
              "记录调拨时间、剩余保质期、接收点需求及运输成本；比较再售、捐赠与损耗的结果，避免同一批商品被重复算作两次采购。",
            ],
            [
              "03",
              "Access & cross-subsidy",
              "可及性与交叉补贴",
              "Measure each stop’s contribution and service cost before testing a mixed weekly schedule. Use affordability constraints, not neighborhood income as a proxy for willingness to pay.",
              "先测各点位贡献和服务成本，再比较一周组合；设置可负担性约束，不用地区收入替代个人支付意愿。",
            ],
          ].map(([n, en, cn, body, zh]) => (
            <article key={n}>
              <span>{n}</span>
              <h3>{t(en, cn)}</h3>
              <p>{t(body, zh)}</p>
            </article>
          ))}
        </div>
      </section>
    </>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
