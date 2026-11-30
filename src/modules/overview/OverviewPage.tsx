import React, { useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  CheckCircle2,
  ChefHat,
  Mic,
  PhoneCall,
  Plus,
  RefreshCw,
  ShoppingBag,
  Star,
  UtensilsCrossed,
} from "lucide-react";
import { useAppStore } from "../../store/appStore";
import { getInventoryAlerts } from "../../services/inventoryService";
import {
  calculateEstimatedPrepTime,
  formatINR,
  formatTimeAgo,
  isToday,
} from "../../utils/calculations";
import { ManualOrderModal } from "../../components/ManualOrderModal";

export const OverviewPage: React.FC = () => {
  const {
    state,
    setActiveModule,
    setResumingVoiceId,
    adjustInventoryStock,
    openFeedbackModal,
    lastSyncedAt,
  } = useAppStore();

  const [manualModalOpen, setManualModalOpen] = useState(false);
  const [bannerMessage, setBannerMessage] = useState<string | null>(null);

  const metrics = useMemo(() => {
    const todayOrders = state.orders.filter((o) => isToday(o.createdAt));
    const completedToday = todayOrders.filter((o) => o.status === "completed");
    const todayRevenue = completedToday.reduce((s, o) => s + o.totalAmount, 0);
    const allCompleted = state.orders.filter((o) => o.status === "completed");

    const activeKitchenOrders = state.orders.filter(
      (o) =>
        o.status === "pending" ||
        o.status === "preparing" ||
        o.status === "ready"
    );

    const aiGeneratedOrders = state.orders.filter(
      (o) =>
        o.status !== "cancelled" &&
        (o.source === "ai-voice" || o.source === "recovered-voice")
    );

    const upsellingRevenue = allCompleted.reduce(
      (sum, o) =>
        sum +
        o.items
          .filter((i) => i.isUpsell)
          .reduce((s, i) => s + i.quantity * i.unitPrice, 0),
      0
    );

    const recoveredCompleted = allCompleted.filter((o) => o.wasRecoveredCall);
    const interruptedWaiting = state.voiceInteractions.filter(
      (v) => v.status === "interrupted"
    );

    const alerts = getInventoryAlerts(state.menuItems, state.inventory);

    return {
      todayRevenue,
      totalOrders: state.orders.length,
      todayOrdersCount: todayOrders.length,
      completedOrdersCount: allCompleted.length,
      activeKitchenCount: activeKitchenOrders.length,
      aiGeneratedCount: aiGeneratedOrders.length,
      upsellingRevenue,
      recoveredCompletedCount: recoveredCompleted.length,
      interruptedWaitingCount: interruptedWaiting.length,
      lowStockCount: alerts.length,
      alerts,
      estimatedPrep: calculateEstimatedPrepTime(state.orders),
    };
  }, [state]);

  const statusDistribution = useMemo(() => {
    const total = Math.max(1, state.orders.length);
    const statuses = [
      { key: "pending", label: "Pending", color: "bg-amber-500" },
      { key: "preparing", label: "Preparing", color: "bg-[#F97316]" },
      { key: "ready", label: "Ready", color: "bg-sky-400" },
      { key: "completed", label: "Completed", color: "bg-[#10B981]" },
      { key: "cancelled", label: "Cancelled", color: "bg-red-500" },
    ] as const;
    return statuses.map((s) => {
      const count = state.orders.filter((o) => o.status === s.key).length;
      return {
        ...s,
        count,
        pct: Math.round((count / total) * 100),
      };
    });
  }, [state.orders]);

  const kpiCards = [
    {
      label: "Today's Revenue",
      value: formatINR(metrics.todayRevenue),
      sub: `${metrics.todayOrdersCount} orders placed today`,
    },
    {
      label: "Total Orders",
      value: String(metrics.totalOrders),
      sub: `${metrics.completedOrdersCount} completed overall`,
    },
    {
      label: "Completed Orders",
      value: String(metrics.completedOrdersCount),
      sub: "Verified in owner analytics",
    },
    {
      label: "Active Kitchen Orders",
      value: String(metrics.activeKitchenCount),
      sub: `Current ETA: ${metrics.estimatedPrep} mins`,
    },
    {
      label: "AI-Generated Orders",
      value: String(metrics.aiGeneratedCount),
      sub: "Via Rasoi Voice & recovery",
    },
    {
      label: "Upselling Revenue",
      value: formatINR(metrics.upsellingRevenue),
      sub: "From completed add-on items",
    },
    {
      label: "Recovered Calls",
      value: String(metrics.recoveredCompletedCount),
      sub: `${metrics.interruptedWaitingCount} awaiting operator follow-up`,
    },
    {
      label: "Low-Stock Items",
      value: String(metrics.lowStockCount),
      sub:
        metrics.lowStockCount === 0
          ? "All dishes healthy"
          : "Requires kitchen restock",
    },
  ];

  const handleQuickRestock = (menuItemId: string, name: string) => {
    const res = adjustInventoryStock(
      menuItemId,
      10,
      "manual-kds",
      `Quick restock +10 ${name} from Overview`
    );
    if (res.ok) {
      setBannerMessage(res.message);
      setTimeout(() => setBannerMessage(null), 3500);
    }
  };

  return (
    <div className="mx-auto max-w-[1360px] space-y-6">
      {/* Header & Quick Actions */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-[#F8FAFC]">
            Operations Overview
          </h1>
          <p className="mt-1 text-sm text-[#94A3B8]">
            Live closed-loop command center for {state.restaurant.name} ·{" "}
            {state.restaurant.outletLocation}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => setActiveModule("rasoi-voice")}
            className="inline-flex items-center gap-2 rounded-lg bg-[#F97316] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-orange-600 whitespace-nowrap"
          >
            <PhoneCall className="h-3.5 w-3.5" />
            Simulate Incoming Call
          </button>
          <button
            type="button"
            onClick={() => setManualModalOpen(true)}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-[#1E293B] px-3.5 py-2 text-xs font-medium text-[#F8FAFC] transition-colors hover:bg-slate-800 whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5 text-[#F97316]" />
            Create Manual Order
          </button>
          <button
            type="button"
            onClick={() => setActiveModule("rasoi-kitchen")}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-[#1E293B] px-3.5 py-2 text-xs font-medium text-slate-200 transition-colors hover:bg-slate-800 whitespace-nowrap"
          >
            <ChefHat className="h-3.5 w-3.5" />
            Open Kitchen Display
          </button>
          <button
            type="button"
            onClick={() => setActiveModule("rasoi-menu")}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-[#1E293B] px-3.5 py-2 text-xs font-medium text-slate-200 transition-colors hover:bg-slate-800 whitespace-nowrap"
          >
            <UtensilsCrossed className="h-3.5 w-3.5" />
            Manage Menu
          </button>
          <button
            type="button"
            onClick={() => setActiveModule("rasoi-intelligence")}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-[#1E293B] px-3.5 py-2 text-xs font-medium text-slate-200 transition-colors hover:bg-slate-800 whitespace-nowrap"
          >
            <BarChart3 className="h-3.5 w-3.5" />
            View Analytics
          </button>
        </div>
      </div>

      {bannerMessage && (
        <div className="flex items-center justify-between rounded-lg border border-[#10B981]/40 bg-[#10B981]/10 px-4 py-2.5 text-xs font-medium text-emerald-300">
          <span>{bannerMessage}</span>
          <button
            type="button"
            onClick={() => setBannerMessage(null)}
            className="text-emerald-200 hover:underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* 8 Derived KPIs */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {kpiCards.map((kpi) => (
          <div
            key={kpi.label}
            className="rounded-xl border border-slate-800 bg-[#1E293B] p-4"
          >
            <div className="text-xs font-medium text-[#94A3B8]">{kpi.label}</div>
            <div className="mt-2 font-mono text-2xl font-semibold tracking-tight tabular-nums text-[#F8FAFC]">
              {kpi.value}
            </div>
            <div className="mt-1 text-xs text-slate-400">{kpi.sub}</div>
          </div>
        ))}
      </div>

      {/* Live System Synchronization Status */}
      <div className="rounded-xl border border-slate-800 bg-[#111827] p-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-200">
            <RefreshCw className="h-3.5 w-3.5 text-[#10B981]" />
            <span>Live Module Synchronization</span>
            <span className="font-mono font-normal text-[#94A3B8] tabular-nums">
              · Synced {formatTimeAgo(lastSyncedAt)}
            </span>
          </div>
          <div className="grid grid-cols-2 gap-3 text-xs sm:flex sm:items-center sm:gap-6">
            {[
              { name: "Rasoi Voice", target: "rasoi-voice" as const, status: "Synced" },
              { name: "Rasoi Kitchen", target: "rasoi-kitchen" as const, status: "Synced" },
              { name: "Rasoi Menu", target: "rasoi-menu" as const, status: "Synced" },
              {
                name: "Rasoi Intelligence",
                target: "rasoi-intelligence" as const,
                status: "Synced",
              },
            ].map((mod) => (
              <button
                key={mod.name}
                type="button"
                onClick={() => setActiveModule(mod.target)}
                className="flex items-center gap-1.5 text-left text-slate-300 hover:text-[#F97316]"
              >
                <CheckCircle2 className="h-3.5 w-3.5 text-[#10B981]" />
                <span>{mod.name}</span>
                <span className="text-[#94A3B8]">· {mod.status}</span>
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Main Operations Grid */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Recent Orders + Kitchen Distribution */}
        <div className="space-y-6 lg:col-span-7">
          {/* Kitchen Order Status Distribution */}
          <div className="rounded-xl border border-slate-800 bg-[#1E293B] p-5">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-[#F8FAFC]">
                Kitchen Order Status Distribution
              </h2>
              <button
                type="button"
                onClick={() => setActiveModule("rasoi-kitchen")}
                className="inline-flex items-center gap-1 text-xs font-medium text-[#F97316] hover:underline"
              >
                Open Kitchen Board
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="mt-4 space-y-3">
              {statusDistribution.map((s) => (
                <div key={s.key} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-slate-200">{s.label}</span>
                    <span className="font-mono tabular-nums text-[#94A3B8]">
                      {s.count} order{s.count === 1 ? "" : "s"} ({s.pct}%)
                    </span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-[#0F172A]">
                    <div
                      className={`h-full rounded-full ${s.color}`}
                      style={{ width: `${s.pct}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Recent Orders */}
          <div className="rounded-xl border border-slate-800 bg-[#1E293B] p-5">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-[#F8FAFC]">
                Recent Orders
              </h2>
              <button
                type="button"
                onClick={() => setActiveModule("rasoi-kitchen")}
                className="text-xs font-medium text-[#F97316] hover:underline"
              >
                Manage in Kitchen
              </button>
            </div>
            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-800 text-[#94A3B8]">
                    <th className="pb-2.5 font-medium">Order</th>
                    <th className="pb-2.5 font-medium">Customer</th>
                    <th className="pb-2.5 font-medium">Source</th>
                    <th className="pb-2.5 font-medium">Status</th>
                    <th className="pb-2.5 text-right font-medium">Total</th>
                    <th className="pb-2.5 text-right font-medium">Feedback</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {state.orders.slice(0, 6).map((ord) => {
                    const fb = state.feedbacks.find((f) => f.orderId === ord.id);
                    return (
                      <tr key={ord.id} className="hover:bg-slate-800/30">
                        <td className="py-2.5 font-mono font-semibold text-[#F8FAFC] tabular-nums">
                          #{ord.orderNumber}
                        </td>
                        <td className="py-2.5">
                          <div className="font-medium text-slate-200">
                            {ord.customerName}
                          </div>
                          <div className="text-[11px] text-[#94A3B8]">
                            {ord.items.map((i) => `${i.quantity}x ${i.dishName}`).join(", ")}
                          </div>
                        </td>
                        <td className="py-2.5 text-[#94A3B8]">
                          {ord.source === "ai-voice"
                            ? "AI Voice"
                            : ord.source === "recovered-voice"
                            ? "Recovered Call"
                            : "Manual POS"}
                        </td>
                        <td className="py-2.5">
                          <span
                            className={`font-medium capitalize ${
                              ord.status === "completed"
                                ? "text-[#10B981]"
                                : ord.status === "ready"
                                ? "text-sky-400"
                                : ord.status === "preparing"
                                ? "text-[#F97316]"
                                : ord.status === "cancelled"
                                ? "text-red-400"
                                : "text-amber-400"
                            }`}
                          >
                            {ord.status}
                          </span>
                        </td>
                        <td className="py-2.5 text-right font-mono font-medium tabular-nums text-[#F8FAFC]">
                          {formatINR(ord.totalAmount)}
                        </td>
                        <td className="py-2.5 text-right">
                          {ord.status === "completed" ? (
                            <button
                              type="button"
                              onClick={() => openFeedbackModal(ord)}
                              className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-[#0F172A] px-2 py-1 text-[11px] font-medium text-slate-200 transition-colors hover:border-[#F97316] hover:text-[#F97316] whitespace-nowrap"
                            >
                              <Star
                                className={`h-3 w-3 ${
                                  fb
                                    ? "fill-[#F97316] text-[#F97316]"
                                    : "text-slate-400"
                                }`}
                              />
                              {fb ? `${fb.overallRating}/5` : "Rate"}
                            </button>
                          ) : (
                            <span className="text-[#94A3B8]">—</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* Right Column: Inventory Alerts, Customer Interactions, Voice Command Log */}
        <div className="space-y-6 lg:col-span-5">
          {/* Inventory Alerts */}
          <div className="rounded-xl border border-slate-800 bg-[#1E293B] p-5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 text-amber-400" />
                <h2 className="text-base font-semibold text-[#F8FAFC]">
                  Inventory Alerts
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setActiveModule("rasoi-menu")}
                className="text-xs font-medium text-[#F97316] hover:underline"
              >
                Open Menu
              </button>
            </div>

            {metrics.alerts.length === 0 ? (
              <p className="mt-4 text-xs text-[#94A3B8]">
                All sellable dishes are above their low-stock thresholds.
              </p>
            ) : (
              <div className="mt-4 divide-y divide-slate-800">
                {metrics.alerts.map((alert) => (
                  <div
                    key={alert.menuItem.id}
                    className="flex items-center justify-between gap-3 py-2.5"
                  >
                    <div>
                      <div className="text-sm font-medium text-[#F8FAFC]">
                        {alert.menuItem.name}
                      </div>
                      <div
                        className={`text-xs tabular-nums ${
                          alert.health === "out"
                            ? "text-red-400"
                            : "text-amber-400"
                        }`}
                      >
                        {alert.health === "out" ? "Out of stock" : "Low stock"} ·{" "}
                        {alert.availableStock} {alert.menuItem.unitType} remaining
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        handleQuickRestock(alert.menuItem.id, alert.menuItem.name)
                      }
                      className="rounded-lg border border-slate-700 bg-[#0F172A] px-2.5 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:border-[#F97316] hover:text-[#F97316] whitespace-nowrap"
                    >
                      +10 {alert.menuItem.unitType}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Recent Customer Voice Interactions */}
          <div className="rounded-xl border border-slate-800 bg-[#1E293B] p-5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ShoppingBag className="h-4 w-4 text-[#F97316]" />
                <h2 className="text-base font-semibold text-[#F8FAFC]">
                  Recent Voice Interactions
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setActiveModule("rasoi-voice")}
                className="text-xs font-medium text-[#F97316] hover:underline"
              >
                Open Voice Agent
              </button>
            </div>
            <div className="mt-4 divide-y divide-slate-800">
              {state.voiceInteractions.slice(0, 4).map((vi) => (
                <div
                  key={vi.id}
                  className="flex items-center justify-between gap-3 py-2.5"
                >
                  <div className="min-w-0">
                    <div className="truncate text-sm font-medium text-[#F8FAFC]">
                      {vi.customerName}
                    </div>
                    <div className="text-xs text-[#94A3B8]">
                      {vi.language} ·{" "}
                      <span
                        className={
                          vi.status === "interrupted"
                            ? "font-medium text-amber-400"
                            : "text-[#10B981]"
                        }
                      >
                        {vi.status === "interrupted"
                          ? "Interrupted (Draft Saved)"
                          : vi.status}
                      </span>{" "}
                      · {formatTimeAgo(vi.startedAt)}
                    </div>
                  </div>
                  {vi.status === "interrupted" && (
                    <button
                      type="button"
                      onClick={() => {
                        setResumingVoiceId(vi.id);
                        setActiveModule("rasoi-voice");
                      }}
                      className="rounded-lg bg-[#F97316]/15 px-3 py-1.5 text-xs font-semibold text-[#F97316] hover:bg-[#F97316] hover:text-white whitespace-nowrap"
                    >
                      Resume Call
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* Recent Kitchen Voice Commands */}
          <div className="rounded-xl border border-slate-800 bg-[#1E293B] p-5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Mic className="h-4 w-4 text-[#10B981]" />
                <h2 className="text-base font-semibold text-[#F8FAFC]">
                  Recent Voice-Command Activity
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setActiveModule("rasoi-kitchen")}
                className="text-xs font-medium text-[#F97316] hover:underline"
              >
                View Log
              </button>
            </div>
            <div className="mt-4 space-y-3">
              {state.kitchenActivities.slice(0, 4).map((act) => (
                <div
                  key={act.id}
                  className="flex items-start justify-between gap-3 text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-medium text-slate-200">
                      “{act.commandText}”
                    </div>
                    <div className="mt-0.5 text-[#94A3B8]">
                      {act.actionDescription}
                    </div>
                  </div>
                  <span className="shrink-0 font-mono text-[11px] text-slate-400 tabular-nums">
                    {formatTimeAgo(act.timestamp)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      <ManualOrderModal
        open={manualModalOpen}
        onClose={() => setManualModalOpen(false)}
        onOrderCreated={(orderNum) => {
          setBannerMessage(
            `Manual Order #${orderNum} created, stock deducted, and ticket sent to Rasoi Kitchen.`
          );
          setTimeout(() => setBannerMessage(null), 4000);
        }}
      />
    </div>
  );
};
