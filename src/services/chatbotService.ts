import { AppModule, AppState } from "../types";
import { computeAnalyticsSummary } from "./analyticsService";
import { getInventoryAlerts } from "./inventoryService";
import {
  calculateEstimatedPrepTime,
  formatINR,
  isToday,
} from "../utils/calculations";

export interface ChatbotMessage {
  id: string;
  role: "user" | "model";
  text: string;
  timestamp: string;
  provider?: "gemini-4-hydrogen" | "local-grounded-fallback";
}

function buildStateSnapshot(state: AppState) {
  const analytics = computeAnalyticsSummary(state, "30d");
  const todayCompleted = state.orders.filter(
    (o) => o.status === "completed" && isToday(o.createdAt)
  );
  const todayRevenue = todayCompleted.reduce((s, o) => s + o.totalAmount, 0);

  return {
    restaurant: {
      name: state.restaurant.name,
      outletLocation: state.restaurant.outletLocation,
      gstRatePercent: state.restaurant.gstRatePercent,
      commissionRatePercent: state.restaurant.commissionRatePercent,
    },
    currentEstimatedPrepMinutes: calculateEstimatedPrepTime(state.orders),
    todayMetrics: {
      todayCompletedOrdersCount: todayCompleted.length,
      todayCompletedOrderNumbers: todayCompleted.map((o) => o.orderNumber),
      todayRevenueINR: todayRevenue,
    },
    menuAndInventory: state.menuItems.map((m) => ({
      id: m.id,
      name: m.name,
      category: m.category,
      sellingPriceINR: m.sellingPrice,
      costPriceINR: m.costPrice,
      unitType: m.unitType,
      isAvailable: m.isAvailable,
      availableStock: state.inventory[m.id]?.availableStock ?? 0,
      lowStockThreshold: m.lowStockThreshold,
    })),
    lowAndOutOfStockAlerts: getInventoryAlerts(state.menuItems, state.inventory).map(
      (a) => ({
        name: a.menuItem.name,
        availableStock: a.availableStock,
        unitType: a.menuItem.unitType,
        threshold: a.menuItem.lowStockThreshold,
        health: a.health,
      })
    ),
    orders: state.orders.slice(0, 25).map((o) => ({
      orderNumber: o.orderNumber,
      customerName: o.customerName,
      status: o.status,
      source: o.source,
      totalAmountINR: o.totalAmount,
      estimatedPrepMinutes: o.estimatedPrepMinutes,
      createdAt: o.createdAt,
      items: o.items.map((i) => `${i.quantity}x ${i.dishName}`),
    })),
    analytics30d: {
      totalCompletedRevenueINR: analytics.totalRevenue,
      completedOrdersCount: analytics.completedOrdersCount,
      averageOrderValueINR: analytics.averageOrderValue,
      aiGeneratedOrdersCount: analytics.aiGeneratedOrdersCount,
      aiCompletedRevenueINR: analytics.commissionSummary.eligibleRevenue,
      upsellingRevenueINR: analytics.upsellingRevenue,
      recoveredOrdersCount: analytics.recoveredOrdersCount,
      topSellingDishes: analytics.topDishesSeries,
      profitableCombinations: analytics.profitableCombos,
      proposedCommissionINR: analytics.commissionSummary.totalCommission,
    },
    interruptedCallsCount: state.voiceInteractions.filter(
      (v) => v.status === "interrupted"
    ).length,
    recentKitchenAndStockChanges: state.kitchenActivities.slice(0, 8).map((k) => ({
      timestamp: k.timestamp,
      commandText: k.commandText,
      actionDescription: k.actionDescription,
      status: k.status,
    })),
    customerFeedbackSummary: {
      totalResponses: state.feedbacks.length,
      avgOverallRating:
        state.feedbacks.length > 0
          ? Number(
              (
                state.feedbacks.reduce((s, f) => s + f.overallRating, 0) /
                state.feedbacks.length
              ).toFixed(1)
            )
          : null,
      avgVoiceExperienceRating:
        state.feedbacks.length > 0
          ? Number(
              (
                state.feedbacks.reduce((s, f) => s + f.voiceExperienceRating, 0) /
                state.feedbacks.length
              ).toFixed(1)
            )
          : null,
      recentFeedbacks: state.feedbacks.slice(0, 5).map((f) => ({
        orderNumber: f.orderNumber,
        customerName: f.customerName,
        language: f.language,
        overallRating: f.overallRating,
        voiceExperienceRating: f.voiceExperienceRating,
        comment: f.comment,
      })),
    },
  };
}

function answerLocallyFromState(
  question: string,
  state: AppState
): string {
  const q = question.toLowerCase();
  const analytics = computeAnalyticsSummary(state, "30d");
  const alerts = getInventoryAlerts(state.menuItems, state.inventory);

  // 1. Specific dish stock / price check
  const matchedDish = state.menuItems.find(
    (m) =>
      q.includes(m.name.toLowerCase()) ||
      m.aliases.some((a) => q.includes(a.toLowerCase()))
  );
  if (matchedDish) {
    const stock = state.inventory[matchedDish.id]?.availableStock ?? 0;
    const status = !matchedDish.isAvailable
      ? "currently paused / unavailable"
      : stock <= matchedDish.lowStockThreshold
      ? "low in stock"
      : "in healthy stock";
    return `${matchedDish.name} (${matchedDish.category}) is priced at ${formatINR(
      matchedDish.sellingPrice
    )} per ${matchedDish.unitType.slice(0, -1).toLowerCase() || "unit"} and has ${stock} ${
      matchedDish.unitType
    } available (${status}).`;
  }

  // 2. Best-selling dish
  if (
    /\b(most|best[- ]?sell|top|popular|highest selling)\b/.test(q)
  ) {
    if (analytics.topDishesSeries.length === 0) {
      return "There are no completed orders yet to determine top-selling dishes.";
    }
    const top = analytics.topDishesSeries[0];
    const runnerUp = analytics.topDishesSeries[1];
    return `${top.name} is selling the most with ${top.quantity} units sold (${formatINR(
      top.revenue
    )} in completed revenue)${
      runnerUp
        ? `, followed by ${runnerUp.name} (${runnerUp.quantity} units).`
        : "."
    }`;
  }

  // 3. Stock changes / low stock / unavailable / inventory replenishment
  if (/\b(change|recent|history|activity|adjust)\b/.test(q) && /\b(stock|inventory|menu|kitchen)\b/.test(q)) {
    const stockActs = state.kitchenActivities.filter(
      (a) => a.actionType === "stock-adjustment" || a.actionType === "availability-toggle"
    );
    if (stockActs.length === 0) {
      return "No stock adjustments or availability toggles have been recorded yet.";
    }
    return `Recent stock changes: ${stockActs
      .slice(0, 3)
      .map((a) => `${a.actionDescription} ("${a.commandText}")`)
      .join(" | ")}`;
  }

  if (/\b(low stock|out of stock|unavailable|replenish|restock|inventory|stock)\b/.test(q)) {
    if (alerts.length === 0) {
      return "All menu items are currently above their low-stock thresholds with healthy sellable inventory.";
    }
    const list = alerts
      .map((a) => {
        const suggestedAdd = Math.max(10, a.menuItem.lowStockThreshold * 2 - a.availableStock);
        return `${a.menuItem.name}: ${a.availableStock} ${a.menuItem.unitType} (${a.health}, suggest +${suggestedAdd})`;
      })
      .join("; ");
    return `Inventory alerts (${alerts.length}): ${list}.`;
  }

  // 4. AI-generated revenue or upselling or total revenue
  if (/\b(ai|voice|revenue|sales|upsell|commission)\b/.test(q)) {
    const aiCompletedRev = analytics.commissionSummary.eligibleRevenue;
    const aiCount = analytics.commissionSummary.eligibleOrderCount;
    return `Total completed revenue is ${formatINR(
      analytics.totalRevenue
    )} across ${analytics.completedOrdersCount} completed orders. AI-generated completed orders (${aiCount}) contributed ${formatINR(
      aiCompletedRev
    )}, and add-on upselling contributed ${formatINR(
      analytics.upsellingRevenue
    )}.`;
  }

  // 5. Today's completed orders or kitchen workload / pending orders / prep time
  if (/\b(today|completed|pending|preparing|ready|kitchen|prep|eta|order)\b/.test(q)) {
    const todayCompleted = state.orders.filter(
      (o) => o.status === "completed" && isToday(o.createdAt)
    );
    const pending = state.orders.filter((o) => o.status === "pending");
    const preparing = state.orders.filter((o) => o.status === "preparing");
    const ready = state.orders.filter((o) => o.status === "ready");
    const eta = calculateEstimatedPrepTime(state.orders);

    if (/\b(completed|today)\b/.test(q)) {
      if (todayCompleted.length === 0) {
        return "No orders have been completed today yet.";
      }
      const list = todayCompleted
        .map((o) => `#${o.orderNumber} (${o.customerName}, ${formatINR(o.totalAmount)})`)
        .join(", ");
      return `Today's completed orders (${todayCompleted.length}): ${list}.`;
    }

    return `Kitchen workload: ${pending.length} pending, ${preparing.length} preparing, and ${ready.length} ready for pickup. Current dynamic prep time estimate is ${eta} minutes.`;
  }

  // 6. Profitable combinations
  if (/\b(combo|combination|pair|together)\b/.test(q)) {
    if (analytics.profitableCombos.length === 0) {
      return "Not enough multi-item completed orders yet to identify repeat dish combinations.";
    }
    const best = analytics.profitableCombos[0];
    return `Top co-ordered pairing is ${best.combo} (${best.occurrences} completed orders, ${formatINR(
      best.combinedRevenue
    )} combined revenue, est. ${formatINR(best.estimatedProfit)} profit).`;
  }

  // 7. Customer feedback & voice ordering ratings
  if (/\b(feedback|rating|review|experience|satisfaction)\b/.test(q)) {
    if (state.feedbacks.length === 0) {
      return "No customer delivery feedback has been submitted yet. Complete an order in Rasoi Kitchen to collect a customer rating.";
    }
    const avgOverall = (
      state.feedbacks.reduce((s, f) => s + f.overallRating, 0) /
      state.feedbacks.length
    ).toFixed(1);
    const avgVoice = (
      state.feedbacks.reduce((s, f) => s + f.voiceExperienceRating, 0) /
      state.feedbacks.length
    ).toFixed(1);
    const latest = state.feedbacks[0];
    return `Customer feedback (${state.feedbacks.length} response${
      state.feedbacks.length === 1 ? "" : "s"
    }): Overall ${avgOverall}/5, Voice Ordering ${avgVoice}/5. Latest from ${
      latest.customerName
    } (#${latest.orderNumber}): "${latest.comment || "Rated without comment"}"`;
  }

  return `${state.restaurant.name} summary: ${analytics.completedOrdersCount} completed orders (${formatINR(
    analytics.totalRevenue
  )} revenue), ${
    state.orders.filter((o) => o.status === "pending" || o.status === "preparing").length
  } active kitchen tickets, and ${alerts.length} low-stock alert(s). Ask me about dish stock, top sellers, AI revenue, or kitchen orders.`;
}

export async function askRasoiChatbot(params: {
  message: string;
  activeModule: AppModule;
  history: ChatbotMessage[];
  state: AppState;
}): Promise<{
  reply: string;
  provider: "gemini-4-hydrogen" | "local-grounded-fallback";
}> {
  const snapshot = buildStateSnapshot(params.state);

  try {
    const resp = await fetch("/api/ai/chatbot", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        message: params.message,
        activeModule: params.activeModule,
        history: params.history.map((h) => ({ role: h.role, text: h.text })),
        stateSnapshot: snapshot,
      }),
    });

    if (resp.ok) {
      const json = await resp.json();
      if (json?.reply) {
        return {
          reply: json.reply,
          provider: "gemini-4-hydrogen",
        };
      }
    }
  } catch {
    // Fall through to grounded local assistant
  }

  return {
    reply: answerLocallyFromState(params.message, params.state),
    provider: "local-grounded-fallback",
  };
}
