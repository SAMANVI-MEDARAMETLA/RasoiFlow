import { AppState, Order, OrderSource, OrderStatus } from "../types";
import { getInventoryAlerts, getStockHealth } from "./inventoryService";
import { calculateProfitMargin, isToday } from "../utils/calculations";

export type DateFilterRange = "today" | "7d" | "30d";

export interface AnalyticsSummary {
  totalRevenue: number;
  completedOrdersCount: number;
  totalOrdersCount: number;
  activeKitchenOrdersCount: number;
  averageOrderValue: number;
  aiGeneratedOrdersCount: number;
  upsellingRevenue: number;
  recoveredOrdersCount: number;
  averagePrepTimeMinutes: number;
  inventoryAlertsCount: number;
  revenueTrendSeries: { label: string; revenue: number; orders: number }[];
  ordersByStatusSeries: { status: string; count: number; fill: string }[];
  topDishesSeries: { name: string; quantity: number; revenue: number }[];
  categoryRevenueSeries: { category: string; revenue: number; fill: string }[];
  upsellPerformanceSeries: {
    label: string;
    baseRevenue: number;
    upsellRevenue: number;
  }[];
  inventoryDistributionSeries: { status: string; count: number; fill: string }[];
  orderSourceSeries: { source: string; orders: number; revenue: number }[];
  profitableCombos: {
    combo: string;
    occurrences: number;
    combinedRevenue: number;
    estimatedProfit: number;
  }[];
  commissionSummary: {
    eligibleOrderCount: number;
    eligibleRevenue: number;
    excludedOrderCount: number;
    commissionRatePercent: number;
    totalCommission: number;
    netRestaurantRevenue: number;
  };
  insights: string[];
}

function isOrderInRange(order: Order, range: DateFilterRange): boolean {
  if (range === "today") return isToday(order.createdAt);
  const days = range === "7d" ? 7 : 30;
  const cutoff = Date.now() - days * 86_400_000;
  return new Date(order.createdAt).getTime() >= cutoff;
}

const CATEGORY_COLORS: Record<string, string> = {
  Biryani: "#F97316",
  Starters: "#10B981",
  Breads: "#38BDF8",
  Desserts: "#F59E0B",
  Beverages: "#A78BFA",
  Sides: "#64748B",
};

const STATUS_META: Record<OrderStatus, { label: string; fill: string }> = {
  pending: { label: "Pending", fill: "#F59E0B" },
  preparing: { label: "Preparing", fill: "#F97316" },
  ready: { label: "Ready", fill: "#38BDF8" },
  completed: { label: "Completed", fill: "#10B981" },
  cancelled: { label: "Cancelled", fill: "#EF4444" },
};

const SOURCE_LABELS: Record<OrderSource, string> = {
  "ai-voice": "AI Voice",
  manual: "Manual POS",
  "recovered-voice": "Recovered Call",
};

export function computeAnalyticsSummary(
  state: AppState,
  range: DateFilterRange = "30d",
  overrideCommissionRate?: number
): AnalyticsSummary {
  const filteredOrders = state.orders.filter((o) => isOrderInRange(o, range));
  const completedOrders = filteredOrders.filter((o) => o.status === "completed");

  const totalRevenue = completedOrders.reduce((s, o) => s + o.totalAmount, 0);
  const completedOrdersCount = completedOrders.length;
  const totalOrdersCount = filteredOrders.length;
  const activeKitchenOrdersCount = state.orders.filter(
    (o) => o.status === "pending" || o.status === "preparing" || o.status === "ready"
  ).length;

  const averageOrderValue =
    completedOrdersCount > 0 ? Math.round(totalRevenue / completedOrdersCount) : 0;

  const aiGeneratedOrdersCount = filteredOrders.filter(
    (o) =>
      o.status !== "cancelled" &&
      (o.source === "ai-voice" || o.source === "recovered-voice")
  ).length;

  const upsellingRevenue = completedOrders.reduce(
    (sum, o) =>
      sum +
      o.items
        .filter((i) => i.isUpsell)
        .reduce((s, i) => s + i.quantity * i.unitPrice, 0),
    0
  );

  // Recovered orders counted in analytics only after completion
  const recoveredOrdersCount = completedOrders.filter(
    (o) => o.wasRecoveredCall
  ).length;

  const averagePrepTimeMinutes =
    filteredOrders.length > 0
      ? Math.round(
          filteredOrders.reduce((s, o) => s + o.estimatedPrepMinutes, 0) /
            filteredOrders.length
        )
      : 12;

  const alerts = getInventoryAlerts(state.menuItems, state.inventory);

  // 1. Revenue trends over time
  const trendMap = new Map<string, { revenue: number; orders: number; sortKey: number }>();
  for (const order of completedOrders) {
    const dt = new Date(order.completedAt || order.createdAt);
    const label =
      range === "today"
        ? dt.toLocaleTimeString("en-IN", { hour: "2-digit", hour12: true })
        : dt.toLocaleDateString("en-IN", { day: "2-digit", month: "short" });
    const sortKey =
      range === "today"
        ? dt.getHours()
        : new Date(dt.getFullYear(), dt.getMonth(), dt.getDate()).getTime();
    const prev = trendMap.get(label) || { revenue: 0, orders: 0, sortKey };
    trendMap.set(label, {
      revenue: prev.revenue + order.totalAmount,
      orders: prev.orders + 1,
      sortKey,
    });
  }
  const revenueTrendSeries = Array.from(trendMap.entries())
    .sort((a, b) => a[1].sortKey - b[1].sortKey)
    .map(([label, val]) => ({
      label,
      revenue: val.revenue,
      orders: val.orders,
    }));

  // 2. Orders by status
  const ordersByStatusSeries = (Object.keys(STATUS_META) as OrderStatus[]).map(
    (status) => ({
      status: STATUS_META[status].label,
      count: filteredOrders.filter((o) => o.status === status).length,
      fill: STATUS_META[status].fill,
    })
  );

  // 3. Top-selling dishes (from non-cancelled completed orders, or completed + active? Let's use completed orders so revenue matches!)
  const dishStats = new Map<string, { quantity: number; revenue: number }>();
  for (const o of completedOrders) {
    for (const item of o.items) {
      const prev = dishStats.get(item.dishName) || { quantity: 0, revenue: 0 };
      dishStats.set(item.dishName, {
        quantity: prev.quantity + item.quantity,
        revenue: prev.revenue + item.quantity * item.unitPrice,
      });
    }
  }
  const topDishesSeries = Array.from(dishStats.entries())
    .map(([name, val]) => ({ name, ...val }))
    .sort((a, b) => b.quantity - a.quantity || b.revenue - a.revenue)
    .slice(0, 6);

  // 4. Revenue by category
  const catStats = new Map<string, number>();
  for (const o of completedOrders) {
    for (const item of o.items) {
      const menu = state.menuItems.find((m) => m.id === item.menuItemId);
      const cat = menu?.category || "Sides";
      catStats.set(cat, (catStats.get(cat) ?? 0) + item.quantity * item.unitPrice);
    }
  }
  const categoryRevenueSeries = Array.from(catStats.entries()).map(
    ([category, revenue]) => ({
      category,
      revenue,
      fill: CATEGORY_COLORS[category] || "#94A3B8",
    })
  );

  // 5. Upselling performance per completed order
  const upsellPerformanceSeries = completedOrders.map((o) => {
    const upsell = o.items
      .filter((i) => i.isUpsell)
      .reduce((s, i) => s + i.quantity * i.unitPrice, 0);
    return {
      label: `#${o.orderNumber}`,
      baseRevenue: Math.max(0, o.subtotal - upsell),
      upsellRevenue: upsell,
    };
  });

  // 6. Inventory availability distribution
  let healthyCount = 0;
  let lowCount = 0;
  let outCount = 0;
  for (const item of state.menuItems) {
    const h = getStockHealth(item, state.inventory[item.id]);
    if (h === "healthy") healthyCount++;
    else if (h === "low") lowCount++;
    else outCount++;
  }
  const inventoryDistributionSeries = [
    { status: "Healthy Stock", count: healthyCount, fill: "#10B981" },
    { status: "Low Stock", count: lowCount, fill: "#F59E0B" },
    { status: "Out of Stock", count: outCount, fill: "#EF4444" },
  ];

  // 7. Order source comparison
  const orderSourceSeries = (
    ["ai-voice", "manual", "recovered-voice"] as OrderSource[]
  ).map((source) => {
    const matching = completedOrders.filter((o) => o.source === source);
    return {
      source: SOURCE_LABELS[source],
      orders: matching.length,
      revenue: matching.reduce((s, o) => s + o.totalAmount, 0),
    };
  });

  // 8. Profitable combinations
  const comboMap = new Map<
    string,
    { occurrences: number; combinedRevenue: number; estimatedProfit: number }
  >();
  for (const order of completedOrders) {
    if (order.items.length < 2) continue;
    const sorted = [...order.items].sort((a, b) =>
      a.dishName.localeCompare(b.dishName)
    );
    for (let i = 0; i < sorted.length; i++) {
      for (let j = i + 1; j < sorted.length; j++) {
        const a = sorted[i];
        const b = sorted[j];
        if (a.menuItemId === b.menuItemId) continue;
        const key = `${a.dishName} + ${b.dishName}`;
        const rev =
          a.quantity * a.unitPrice + b.quantity * b.unitPrice;
        const profit =
          a.quantity * (a.unitPrice - a.costPrice) +
          b.quantity * (b.unitPrice - b.costPrice);
        const prev = comboMap.get(key) || {
          occurrences: 0,
          combinedRevenue: 0,
          estimatedProfit: 0,
        };
        comboMap.set(key, {
          occurrences: prev.occurrences + 1,
          combinedRevenue: prev.combinedRevenue + rev,
          estimatedProfit: prev.estimatedProfit + profit,
        });
      }
    }
  }
  const profitableCombos = Array.from(comboMap.entries())
    .map(([combo, val]) => ({ combo, ...val }))
    .sort((a, b) => b.occurrences - a.occurrences || b.combinedRevenue - a.combinedRevenue)
    .slice(0, 6);

  // 9. Commission calculator (ONLY eligible completed AI-generated orders, deduplicated by orderId)
  const seenOrderIds = new Set<string>();
  const eligibleAiOrders = completedOrders.filter((o) => {
    if (seenOrderIds.has(o.id)) return false;
    seenOrderIds.add(o.id);
    return o.source === "ai-voice" || o.source === "recovered-voice";
  });
  const eligibleRevenue = eligibleAiOrders.reduce((s, o) => s + o.totalAmount, 0);
  const rate =
    overrideCommissionRate !== undefined
      ? overrideCommissionRate
      : state.restaurant.commissionRatePercent;
  const totalCommission = Math.round((eligibleRevenue * rate) / 100);
  const netRestaurantRevenue = Math.max(0, totalRevenue - totalCommission);

  // 10. Grounded Contextual Insights (never contradicting live data)
  const insights: string[] = [];
  if (completedOrders.length > 0 && topDishesSeries.length > 0) {
    const top = topDishesSeries[0];
    insights.push(
      `${top.name} is currently the highest-selling dish with ${top.quantity} units sold across completed orders.`
    );
  }
  const highestMarginDish = [...state.menuItems]
    .map((m) => ({ item: m, ...calculateProfitMargin(m) }))
    .sort((a, b) => b.marginPercent - a.marginPercent)[0];
  if (highestMarginDish) {
    insights.push(
      `${highestMarginDish.item.name} delivers the strongest gross margin at ${highestMarginDish.marginPercent}% per ${highestMarginDish.item.unitType.slice(0, -1).toLowerCase() || "unit"}.`
    );
  }
  if (profitableCombos.length > 0) {
    const bestCombo = profitableCombos[0];
    insights.push(
      `${bestCombo.combo} is a repeat pairing (${bestCombo.occurrences} completed order${bestCombo.occurrences > 1 ? "s" : ""}), making it ideal for voice upsell prompts.`
    );
  }
  if (upsellingRevenue > 0) {
    insights.push(
      `AI add-on recommendations contributed ₹${upsellingRevenue.toLocaleString("en-IN")} in incremental revenue during the selected period.`
    );
  }
  if (alerts.length > 0) {
    const alertNames = alerts.slice(0, 2).map((a) => a.menuItem.name).join(" and ");
    insights.push(
      `${alerts.length} menu item${alerts.length > 1 ? "s" : ""} (${alertNames}) need stock replenishment to prevent lost voice orders.`
    );
  }

  return {
    totalRevenue,
    completedOrdersCount,
    totalOrdersCount,
    activeKitchenOrdersCount,
    averageOrderValue,
    aiGeneratedOrdersCount,
    upsellingRevenue,
    recoveredOrdersCount,
    averagePrepTimeMinutes,
    inventoryAlertsCount: alerts.length,
    revenueTrendSeries,
    ordersByStatusSeries,
    topDishesSeries,
    categoryRevenueSeries,
    upsellPerformanceSeries,
    inventoryDistributionSeries,
    orderSourceSeries,
    profitableCombos,
    commissionSummary: {
      eligibleOrderCount: eligibleAiOrders.length,
      eligibleRevenue,
      excludedOrderCount: Math.max(0, filteredOrders.length - eligibleAiOrders.length),
      commissionRatePercent: rate,
      totalCommission,
      netRestaurantRevenue,
    },
    insights,
  };
}
