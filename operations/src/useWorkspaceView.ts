import { useLayoutEffect, useRef, useState } from "react";
import {
  defaultRegisterFilters,
  emptyScope,
  pages,
  type Page,
  type Period,
  type RecordFocus,
  type Register,
  type RegisterFilters,
  type Scope,
} from "./workflow";

type ChartTable = "sales" | "monthly" | "inventory";
type View = {
  page: Page;
  scope: Scope;
  filters: RegisterFilters;
  registerPage: number;
  pageSize: number;
  period: Period;
  inventoryChartId: string;
  chartTables: Partial<Record<ChartTable, boolean>>;
  drill: { label: RecordFocus["label"]; fromPage: Page } | null;
};
type HistoryView = { view: View; scroll: number };
const initialView = {
  scope: emptyScope,
  filters: defaultRegisterFilters,
  registerPage: 1,
  pageSize: 25,
  period: "day",
  inventoryChartId: "",
  chartTables: {},
  drill: null,
} satisfies Omit<View, "page">;

function currentPage(): Page {
  const value = new URLSearchParams(window.location.search).get("view");
  return pages.find((page) => page === value) ?? "overview";
}

export function pageHref(page: Page) {
  const url = new URL(window.location.href);
  url.hash = "";
  if (page === "overview") url.searchParams.delete("view");
  else url.searchParams.set("view", page);
  return url.pathname + url.search;
}

function tagHistoryEntry() {
  const id = crypto.randomUUID();
  history.replaceState({ ...history.state, qingheView: id }, "");
  return id;
}

export function useWorkspaceView() {
  const [view, setView] = useState<View>(() => ({
    ...initialView,
    page: currentPage(),
  }));
  const [navigation, setNavigation] = useState<{ scroll: number } | null>(null);
  const pageTitle = useRef<HTMLHeadingElement>(null);
  const renderedView = useRef(view);
  const entry = useRef("");
  // History keeps only an identifier. Record filters and drilldowns live in memory.
  const snapshots = useRef(new Map<string, HistoryView>());

  useLayoutEffect(() => {
    renderedView.current = view;
  }, [view]);
  useLayoutEffect(() => {
    const previous = history.scrollRestoration;
    history.scrollRestoration = "manual";
    entry.current = tagHistoryEntry();
    const restore = (event: PopStateEvent) => {
      const incoming = event.state?.qingheView as string | undefined;
      if (incoming === entry.current) return;
      const current = renderedView.current;
      snapshots.current.set(entry.current, {
        view: current,
        scroll: window.scrollY,
      });
      entry.current = incoming ?? tagHistoryEntry();
      const page = currentPage();
      const saved = snapshots.current.get(entry.current);
      if (!incoming && page === current.page) return; // Native links to sections within a page.
      setView(
        saved?.view ?? { ...initialView, page, pageSize: current.pageSize },
      );
      if (saved?.view !== current || !window.location.hash) {
        setNavigation({ scroll: saved?.scroll ?? 0 });
      }
    };
    window.addEventListener("popstate", restore);
    return () => {
      history.scrollRestoration = previous;
      window.removeEventListener("popstate", restore);
    };
  }, []);
  useLayoutEffect(() => {
    if (!navigation) return;
    pageTitle.current?.focus({ preventScroll: true });
    window.scrollTo(0, navigation.scroll);
  }, [navigation]);

  function goTo(next: View) {
    snapshots.current.set(entry.current, { view, scroll: window.scrollY });
    const id = crypto.randomUUID();
    history.pushState({ qingheView: id }, "", pageHref(next.page));
    entry.current = id;
    setView(next);
    setNavigation({ scroll: 0 });
  }

  return {
    view,
    pageTitle,
    navigate(page: Page, clearScope = false) {
      if (page === view.page && !view.drill && !clearScope) {
        setNavigation({ scroll: 0 });
        return;
      }
      goTo({
        ...view,
        page,
        scope: clearScope ? emptyScope : view.scope,
        filters: defaultRegisterFilters,
        registerPage: 1,
        drill: null,
      });
    },
    reviewRecords(page: Register, focus: RecordFocus) {
      const { label, market, from, to, ...filters } = focus;
      goTo({
        ...view,
        page,
        scope: {
          market: market ?? view.scope.market,
          from: from ?? view.scope.from,
          to: to ?? view.scope.to,
        },
        filters: { ...defaultRegisterFilters, ...filters },
        registerPage: 1,
        drill: { label, fromPage: view.page },
      });
    },
    backToChart() {
      history.back();
    },
    resetWorkspace() {
      snapshots.current.clear();
      setView({
        ...initialView,
        page: view.page,
        pageSize: view.pageSize,
        period: view.period,
      });
    },
    updateScope(scope: Partial<Scope>) {
      setView((current) => ({
        ...current,
        scope: { ...current.scope, ...scope },
        registerPage: 1,
      }));
    },
    updateFilters(filters: Partial<RegisterFilters>) {
      setView((current) => ({
        ...current,
        filters: { ...current.filters, ...filters },
        registerPage: 1,
      }));
    },
    clearFilters() {
      setView((current) => ({
        ...current,
        scope: emptyScope,
        filters: defaultRegisterFilters,
        registerPage: 1,
      }));
    },
    setPageSize(pageSize: number) {
      setView((current) => ({ ...current, pageSize, registerPage: 1 }));
    },
    setRegisterPage(registerPage: number) {
      setView((current) => ({ ...current, registerPage }));
    },
    setPeriod(period: Period) {
      setView((current) => ({ ...current, period }));
    },
    setInventoryChartId(inventoryChartId: string) {
      setView((current) => ({ ...current, inventoryChartId }));
    },
    setChartTable(table: ChartTable, open: boolean) {
      setView((current) =>
        Boolean(current.chartTables[table]) === open
          ? current
          : {
              ...current,
              chartTables: { ...current.chartTables, [table]: open },
            },
      );
    },
  };
}
