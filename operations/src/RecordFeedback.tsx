import { useState } from "react";
import { Dialog } from "./Dialog";
import type { RecordConflict, WriteResult } from "./recordWrites";

type Translate = (en: string, zh: string) => string;
const labels: Record<string, [string, string]> = {
  date: ["Date", "日期"],
  market: ["Market", "点位"],
  session: ["Session", "场次"],
  format: ["Format", "市集形式"],
  status: ["Status", "状态"],
  transactions: ["Transactions", "交易笔数"],
  source_ref: ["Source", "来源"],
  notes: ["Notes", "备注"],
  "tenders.cash": ["Cash", "现金"],
  "tenders.credit": ["Credit / debit", "银行卡"],
  "tenders.snap": ["SNAP / EBT", "SNAP / EBT"],
  "tenders.market_bucks": ["Market Bucks", "Market Bucks"],
  "tenders.wic": ["WIC / FMNP", "WIC / FMNP"],
  "tenders.other": ["Other payments", "其他支付"],
  "costs.produce": ["Produce cost", "商品成本"],
  "costs.labor": ["Labor", "人工"],
  "costs.transport": ["Transport", "运输"],
  "costs.other": ["Other costs", "其他成本"],
  product: ["Product", "商品"],
  unit: ["Unit", "单位"],
  opening: ["Opening", "期初库存"],
  received: ["Received", "入库"],
  sold: ["Sold", "售出"],
  donated: ["Donated", "捐赠"],
  spoiled: ["Spoiled", "损耗"],
  transferred: ["Transferred out", "调出"],
  closing: ["Closing", "期末库存"],
  supplier: ["Supplier", "供应商"],
  spec: ["Specification", "规格"],
  pack_size: ["Units per pack", "每包数量"],
  pack_price: ["Pack price", "每包价格"],
  minimum_order: ["Minimum order", "最低货值"],
  delivery: ["Delivery", "配送费"],
  handling: ["Handling", "处理费"],
  yield_pct: ["Usable yield", "可用率"],
  lead_days: ["Lead days", "提前天数"],
};
const quoteAmounts = new Set([
  "pack_price",
  "minimum_order",
  "delivery",
  "handling",
]);
const usd = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
});

function display(field: string, value: string | number | null, t: Translate) {
  if (value === null) return t("Unknown", "未知");
  if (value === "") return t("Empty", "空白");
  if (typeof value === "number") {
    if (field.includes(".") || quoteAmounts.has(field))
      return usd.format(value / 100);
    if (field === "yield_pct") return value + "%";
  }
  if (field === "status")
    return value === "held" ? t("Held", "已开市") : t("Cancelled", "已取消");
  if (field === "format")
    return value === "mobile"
      ? t("Mobile", "流动市集")
      : t("On-site", "固定点位");
  return String(value);
}

export function RecordFeedback({
  message,
  conflict,
  deleting = false,
  t,
}: {
  message: string;
  conflict?: RecordConflict | null;
  deleting?: boolean;
  t: Translate;
}) {
  if (!message && !conflict) return null;
  return (
    <div className="alert error record-feedback">
      <p role="alert">
        {conflict
          ? conflict.type === "deleted"
            ? t(
                "This record was deleted in another tab.",
                "这条记录已在另一个标签页被删除。",
              )
            : t(
                "Records changed in another tab. This record has a newer version.",
                "另一个标签页已保存这条记录的新版本。",
              )
          : message}
      </p>
      {conflict?.type === "changed" && (
        <details>
          <summary>{t("See what changed", "查看改动")}</summary>
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th scope="col">{t("Field", "字段")}</th>
                  <th scope="col">{t("When opened", "打开时")}</th>
                  <th scope="col">{t("Latest saved", "最新保存值")}</th>
                </tr>
              </thead>
              <tbody>
                {conflict.fields.map(({ field, previous, latest }) => (
                  <tr key={field}>
                    <th scope="row">
                      {labels[field] ? t(...labels[field]) : field}
                    </th>
                    <td>{display(field, previous, t)}</td>
                    <td>{display(field, latest, t)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
      {conflict && (
        <p>
          {deleting
            ? t(
                "Close this confirmation to review the current register.",
                "关闭此确认框即可查看最新台账。",
              )
            : conflict.type === "deleted"
              ? t(
                  "Your draft is still here. Copy any values you need before closing.",
                  "草稿仍在表单中。关闭前可复制需要的值。",
                )
              : t(
                  "Your draft is still here. Copy any values you need, then close and reopen the record to edit the latest version.",
                  "草稿仍在表单中。可复制需要的值，再关闭并重新打开记录以编辑最新版本。",
                )}
        </p>
      )}
    </div>
  );
}

export function DeleteRecordDialog({
  title,
  description,
  confirmLabel,
  keepLabel,
  busy,
  conflict,
  close,
  remove,
  t,
}: {
  title: string;
  description: string;
  confirmLabel: string;
  keepLabel: string;
  busy: boolean;
  conflict: RecordConflict | null;
  close: () => void;
  remove: () => Promise<WriteResult>;
  t: Translate;
}) {
  const [message, setMessage] = useState("");
  return (
    <Dialog title={title} close={close} busy={busy} t={t}>
      <p>{description}</p>
      <RecordFeedback message={message} conflict={conflict} deleting t={t} />
      <div className="modal-actions">
        <button className="btn secondary" disabled={busy} onClick={close}>
          {keepLabel}
        </button>
        <button
          className="btn danger"
          disabled={busy || Boolean(conflict)}
          onClick={async () => {
            setMessage("");
            const result = await remove();
            if (result.ok) close();
            else setMessage(result.message);
          }}
        >
          {confirmLabel}
        </button>
      </div>
    </Dialog>
  );
}
