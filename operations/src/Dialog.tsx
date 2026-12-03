import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { X } from "lucide-react";

export function Dialog({
  title,
  children,
  close,
  busy = false,
  protectChanges = false,
  t = (en) => en,
}: {
  title: string;
  children: ReactNode;
  close: () => void;
  busy?: boolean;
  protectChanges?: boolean;
  t?: (en: string, zh: string) => string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const keep = useRef<HTMLButtonElement>(null);
  const lastField = useRef<HTMLElement | null>(null);
  const initial = useRef("");
  const press = useRef<{ id: number; x: number; y: number } | null>(null);
  const [confirm, setConfirm] = useState(false);
  const snapshot = () => {
    const form = ref.current?.querySelector("form");
    return form ? JSON.stringify([...new FormData(form)]) : "";
  };
  const dismiss = () => {
    if (busy) return;
    if (protectChanges && initial.current !== snapshot()) setConfirm(true);
    else close();
  };
  const latest = useRef({ dismiss, busy, confirm });
  latest.current = { dismiss, busy, confirm };
  useLayoutEffect(() => {
    initial.current = snapshot();
  }, []);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const controls = () =>
      [
        ...(ref.current?.querySelectorAll<HTMLElement>(
          'button,input,select,textarea,summary,a[href],[tabindex="0"]',
        ) ?? []),
      ].filter(
        (el) =>
          !el.matches(":disabled") &&
          el.tabIndex >= 0 &&
          el.getClientRects().length > 0,
      );
    (
      ref.current?.querySelector<HTMLElement>("input:not(:disabled)") ??
      controls()[0] ??
      ref.current
    )?.focus();
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        if (latest.current.busy) return;
        if (latest.current.confirm) setConfirm(false);
        else latest.current.dismiss();
      }
      if (event.key !== "Tab") return;
      const list = controls(),
        first = list[0],
        last = list.at(-1);
      if (!first) {
        event.preventDefault();
        ref.current?.focus();
      } else if (
        event.shiftKey &&
        (document.activeElement === first ||
          !ref.current?.contains(document.activeElement))
      ) {
        event.preventDefault();
        last?.focus();
      } else if (
        !event.shiftKey &&
        (document.activeElement === last ||
          !ref.current?.contains(document.activeElement))
      ) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", key, true);
    return () => {
      document.body.style.overflow = overflow;
      document.removeEventListener("keydown", key, true);
      if (previous?.isConnected) previous.focus({ preventScroll: true });
    };
  }, []);
  useEffect(() => {
    if (confirm) keep.current?.focus();
    else if (lastField.current?.isConnected) lastField.current.focus();
  }, [confirm]);
  return (
    <div
      className="modal-backdrop"
      onPointerDown={(event) => {
        press.current =
          event.target === event.currentTarget &&
          event.button === 0 &&
          event.isPrimary
            ? { id: event.pointerId, x: event.clientX, y: event.clientY }
            : null;
      }}
      onPointerUp={(event) => {
        const start = press.current;
        press.current = null;
        if (
          start?.id === event.pointerId &&
          event.target === event.currentTarget &&
          event.button === 0 &&
          Math.hypot(event.clientX - start.x, event.clientY - start.y) <= 6
        )
          dismiss();
      }}
      onPointerMove={(event) => {
        if (
          press.current?.id === event.pointerId &&
          Math.hypot(
            event.clientX - press.current.x,
            event.clientY - press.current.y,
          ) > 6
        )
          press.current = null;
      }}
      onPointerCancel={() => {
        press.current = null;
      }}
    >
      <div
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        aria-busy={busy}
        tabIndex={-1}
        ref={ref}
        onFocusCapture={(event) => {
          if (event.target.closest("form"))
            lastField.current = event.target as HTMLElement;
        }}
        onClickCapture={(event) => {
          if ((event.target as Element).closest("[data-dialog-dismiss]")) {
            event.preventDefault();
            event.stopPropagation();
            dismiss();
          }
        }}
      >
        <div className="modal-head">
          <h2>{title}</h2>
          <button
            className="icon-btn"
            aria-label="Close dialog"
            disabled={busy}
            onClick={() => (confirm ? setConfirm(false) : dismiss())}
          >
            <X size={21} />
          </button>
        </div>
        {confirm && (
          <section
            className="discard-confirm"
            aria-label={t("Unsaved changes", "未保存的修改")}
          >
            <h3>{t("Discard unsaved changes?", "放弃未保存的修改？")}</h3>
            <p>
              {t(
                "Your entries have not been saved. Keep editing to retain them.",
                "刚才填写的内容尚未保存，继续编辑可保留输入。",
              )}
            </p>
            <div className="modal-actions">
              <button
                ref={keep}
                className="btn primary"
                onClick={() => setConfirm(false)}
              >
                {t("Keep editing", "继续编辑")}
              </button>
              <button className="btn danger" onClick={close}>
                {t("Discard changes", "放弃修改")}
              </button>
            </div>
          </section>
        )}
        <div className="dialog-content" hidden={confirm}>
          {children}
        </div>
      </div>
    </div>
  );
}
