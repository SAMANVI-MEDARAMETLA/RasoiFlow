import { DraftOrderItem, MenuItem, Order } from "../types";

export function formatINR(amount: number): string {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(Math.round(amount));
}

export function calculateEstimatedPrepTime(orders: Order[]): number {
  const activePendingOrders = orders.filter((o) => o.status === "pending").length;
  return 12 + 3 * activePendingOrders;
}

export function calculateOrderTotals(
  items: Pick<DraftOrderItem, "quantity" | "unitPrice">[],
  gstRatePercent: number
): { subtotal: number; taxAmount: number; totalAmount: number } {
  const subtotal = items.reduce(
    (sum, item) => sum + item.quantity * item.unitPrice,
    0
  );
  const taxAmount = Math.round((subtotal * gstRatePercent) / 100);
  const totalAmount = subtotal + taxAmount;
  return { subtotal, taxAmount, totalAmount };
}

export function calculateProfitMargin(item: Pick<MenuItem, "sellingPrice" | "costPrice">): {
  profitAmount: number;
  marginPercent: number;
} {
  const profitAmount = item.sellingPrice - item.costPrice;
  const marginPercent =
    item.sellingPrice > 0
      ? Math.round((profitAmount / item.sellingPrice) * 100)
      : 0;
  return { profitAmount, marginPercent };
}

export function getElapsedMinutes(createdAtIso: string, nowMs = Date.now()): number {
  const createdMs = new Date(createdAtIso).getTime();
  if (Number.isNaN(createdMs)) return 0;
  return Math.max(0, Math.floor((nowMs - createdMs) / 60_000));
}

export function formatTimeAgo(isoDate: string): string {
  const diffMs = Date.now() - new Date(isoDate).getTime();
  const mins = Math.floor(diffMs / 60_000);
  if (mins < 1) return "Just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  return `${days}d ago`;
}

export function formatDuration(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export function isToday(isoDate: string): boolean {
  const d = new Date(isoDate);
  const today = new Date();
  return (
    d.getFullYear() === today.getFullYear() &&
    d.getMonth() === today.getMonth() &&
    d.getDate() === today.getDate()
  );
}
