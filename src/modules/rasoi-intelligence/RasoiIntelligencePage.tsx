import React, { useMemo, useState } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  Calculator,
  Lightbulb,
  MessageSquare,
  Sparkles,
  Star,
  TrendingUp,
} from "lucide-react";
import { useAppStore } from "../../store/appStore";
import {
  computeAnalyticsSummary,
  DateFilterRange,
} from "../../services/analyticsService";
import { formatINR, formatTimeAgo } from "../../utils/calculations";

const DATE_RANGES: { id: DateFilterRange; label: string }[] = [
  { id: "today", label: "Today" },
  { id: "7d", label: "Last 7 Days" },
  { id: "30d", label: "Last 30 Days" },
];

const TOOLTIP_STYLE = {
  backgroundColor: "#0F172A",
  border: "1px solid #334155",
  borderRadius: "8px",
  color: "#F8FAFC",
  fontSize: "12px",
};

export const RasoiIntelligencePage: React.FC = () => {
  const { state, updateRestaurantProfile, openFeedbackModal } = useAppStore();
  const [dateRange, setDateRange] = useState<DateFilterRange>("30d");
  const [commissionRateInput, setCommissionRateInput] = useState<string>(
    String(state.restaurant.commissionRatePercent)
  );

  const numericCommissionRate = useMemo(() => {
    const parsed = Number(commissionRateInput);
    if (Number.isNaN(parsed)) return state.restaurant.commissionRatePercent;
    return Math.max(0, Math.min(30, parsed));
  }, [commissionRateInput, state.restaurant.commissionRatePercent]);

  const analytics = useMemo(
    () => computeAnalyticsSummary(state, dateRange, numericCommissionRate),
    [state, dateRange, numericCommissionRate]
  );

  const feedbackSummary = useMemo(() => {
    const list = state.feedbacks;
    const avgOverall =
      list.length > 0
        ? (list.reduce((s, f) => s + f.overallRating, 0) / list.length).toFixed(1)
        : "—";
    const avgVoice =
      list.length > 0
        ? (
            list.reduce((s, f) => s + f.voiceExperienceRating, 0) / list.length
          ).toFixed(1)
        : "—";
    const ratedOrderIds = new Set(list.map((f) => f.orderId));
    const awaitingFeedbackOrders = state.orders.filter(
      (o) => o.status === "completed" && !ratedOrderIds.has(o.id)
    );
    return {
      list,
      avgOverall,
      avgVoice,
      awaitingFeedbackOrders,
    };
  }, [state.feedbacks, state.orders]);

  const kpis = [
    {
      label: "Total Revenue",
      value: formatINR(analytics.totalRevenue),
      sub: "Completed orders only",
    },
    {
      label: "Completed Orders",
      value: String(analytics.completedOrdersCount),
      sub: `${analytics.totalOrdersCount} total in range`,
    },
    {
      label: "Average Order Value",
      value: formatINR(analytics.averageOrderValue),
      sub: "Per completed order",
    },
    {
      label: "AI-Generated Orders",
      value: String(analytics.aiGeneratedOrdersCount),
      sub: "Rasoi Voice + Recovered",
    },
    {
      label: "Upselling Revenue",
      value: formatINR(analytics.upsellingRevenue),
      sub: "From completed add-ons",
    },
    {
      label: "Recovered Orders",
      value: String(analytics.recoveredOrdersCount),
      sub: "Completed after recovery",
    },
    {
      label: "Avg Preparation Time",
      value: `${analytics.averagePrepTimeMinutes}m`,
      sub: "Dynamic kitchen estimate",
    },
    {
      label: "Inventory Alerts",
      value: String(analytics.inventoryAlertsCount),
      sub: "Low or out-of-stock dishes",
    },
  ];

  const renderEmptyChart = (label: string) => (
    <div className="flex h-56 items-center justify-center rounded-lg border border-dashed border-slate-800 text-xs text-[#94A3B8]">
      {label}
    </div>
  );

  return (
    <div className="mx-auto max-w-[1360px] space-y-6">
      {/* Header & Date Filter */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-[#F8FAFC]">
            Rasoi Intelligence — Owner Analytics
          </h1>
          <p className="mt-1 text-sm text-[#94A3B8]">
            Prototype / Demo Financial Estimates · Computed live from completed & active prototype orders
          </p>
        </div>

        <div className="flex items-center gap-1 rounded-lg border border-slate-800 bg-[#111827] p-1 self-start">
          {DATE_RANGES.map((r) => (
            <button
              key={r.id}
              type="button"
              onClick={() => setDateRange(r.id)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                dateRange === r.id
                  ? "bg-[#F97316] text-white"
                  : "text-[#94A3B8] hover:text-white"
              }`}
            >
              {r.label}
            </button>
          ))}
        </div>
      </div>

      {/* 8 KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {kpis.map((kpi) => (
          <div
            key={kpi.label}
            className="rounded-xl border border-slate-800 bg-[#1E293B] p-4"
          >
            <div className="text-xs font-medium text-[#94A3B8]">{kpi.label}</div>
            <div className="mt-2 font-mono text-2xl font-semibold tabular-nums text-[#F8FAFC]">
              {kpi.value}
            </div>
            <div className="mt-1 text-xs text-slate-400">{kpi.sub}</div>
          </div>
        ))}
      </div>

      {/* Insights + Transparent Commission Calculator */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Contextual Insights */}
        <div className="rounded-xl border border-slate-800 bg-[#1E293B] p-5 lg:col-span-6">
          <div className="flex items-center gap-2">
            <Lightbulb className="h-4 w-4 text-[#F97316]" />
            <h2 className="text-base font-semibold text-[#F8FAFC]">
              Contextual Business Insights
            </h2>
          </div>
          <p className="mt-1 text-xs text-[#94A3B8]">
            Derived strictly from live prototype transactions, menu margins, and stock levels.
          </p>

          {analytics.insights.length === 0 ? (
            <div className="mt-4 rounded-lg border border-dashed border-slate-800 p-6 text-center text-xs text-[#94A3B8]">
              Complete at least one order in Rasoi Kitchen to generate sales insights.
            </div>
          ) : (
            <ul className="mt-4 space-y-2.5">
              {analytics.insights.map((insight, idx) => (
                <li
                  key={idx}
                  className="flex items-start gap-2.5 rounded-lg border border-slate-800 bg-[#0F172A]/70 px-3.5 py-2.5 text-xs leading-relaxed text-slate-200"
                >
                  <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#F97316]" />
                  <span>{insight}</span>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Transparent Proposed 6% Commission Calculator */}
        <div className="rounded-xl border border-slate-800 bg-[#1E293B] p-5 lg:col-span-6">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-2">
              <Calculator className="h-4 w-4 text-[#10B981]" />
              <h2 className="text-base font-semibold text-[#F8FAFC]">
                Proposed Commission Calculator
              </h2>
            </div>
            <span className="text-xs text-amber-400">
              Prototype / Demo Estimate
            </span>
          </div>
          <p className="mt-1 text-xs text-[#94A3B8]">
            Formula: Eligible Completed AI-Generated Revenue × Commission %. Excludes cancelled, incomplete, manual, and duplicate orders.
          </p>

          <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
            <div className="rounded-lg border border-slate-800 bg-[#0F172A] p-3">
              <div className="text-[11px] text-[#94A3B8]">
                Eligible AI Orders
              </div>
              <div className="mt-1 font-mono text-lg font-bold tabular-nums text-[#F8FAFC]">
                {analytics.commissionSummary.eligibleOrderCount}
              </div>
              <div className="text-[11px] text-slate-400">
                {analytics.commissionSummary.excludedOrderCount} excluded
              </div>
            </div>

            <div className="rounded-lg border border-slate-800 bg-[#0F172A] p-3">
              <div className="text-[11px] text-[#94A3B8]">
                Eligible AI Revenue
              </div>
              <div className="mt-1 font-mono text-lg font-bold tabular-nums text-[#F8FAFC]">
                {formatINR(analytics.commissionSummary.eligibleRevenue)}
              </div>
              <div className="text-[11px] text-slate-400">Completed AI only</div>
            </div>

            <div className="col-span-2 rounded-lg border border-slate-800 bg-[#0F172A] p-3 sm:col-span-1">
              <label className="block text-[11px] text-[#94A3B8]">
                Commission Rate (%)
              </label>
              <input
                type="number"
                min={0}
                max={30}
                step={0.5}
                value={commissionRateInput}
                onChange={(e) => {
                  setCommissionRateInput(e.target.value);
                  const num = Number(e.target.value);
                  if (!Number.isNaN(num) && num >= 0 && num <= 30) {
                    updateRestaurantProfile({ commissionRatePercent: num });
                  }
                }}
                className="mt-1 w-full rounded border border-slate-700 bg-[#111827] px-2.5 py-1 font-mono text-sm font-semibold tabular-nums text-[#F97316] focus:border-[#F97316] focus:outline-none"
              />
            </div>
          </div>

          <div className="mt-4 space-y-2 border-t border-slate-800 pt-3 text-xs tabular-nums">
            <div className="flex items-center justify-between text-[#94A3B8]">
              <span>
                Total Proposed Commission (
                {analytics.commissionSummary.commissionRatePercent}%)
              </span>
              <span className="font-mono text-sm font-semibold text-amber-400">
                {formatINR(analytics.commissionSummary.totalCommission)}
              </span>
            </div>
            <div className="flex items-center justify-between text-slate-200">
              <span className="font-semibold">
                Restaurant Net Revenue After Commission
              </span>
              <span className="font-mono text-base font-bold text-[#10B981]">
                {formatINR(analytics.commissionSummary.netRestaurantRevenue)}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Charts Grid Row 1: Revenue Trends + Orders by Status */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-800 bg-[#1E293B] p-5">
          <h3 className="text-sm font-semibold text-[#F8FAFC]">
            1. Revenue Trends Over Time
          </h3>
          <div className="mt-4 h-60 w-full">
            {analytics.revenueTrendSeries.length === 0 ? (
              renderEmptyChart("No completed revenue recorded in this period.")
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={analytics.revenueTrendSeries}>
                  <defs>
                    <linearGradient id="revGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#F97316" stopOpacity={0.35} />
                      <stop offset="95%" stopColor="#F97316" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid stroke="#334155" strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="label" stroke="#94A3B8" fontSize={11} />
                  <YAxis stroke="#94A3B8" fontSize={11} />
                  <Tooltip
                    contentStyle={TOOLTIP_STYLE}
                    formatter={(val: unknown) => [formatINR(Number(val)), "Revenue"]}
                  />
                  <Area
                    type="monotone"
                    dataKey="revenue"
                    stroke="#F97316"
                    strokeWidth={2}
                    fill="url(#revGrad)"
                  />
                </AreaChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        <div className="rounded-xl border border-slate-800 bg-[#1E293B] p-5">
          <h3 className="text-sm font-semibold text-[#F8FAFC]">
            2. Orders by Status
          </h3>
          <div className="mt-4 h-60 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={analytics.ordersByStatusSeries}>
                <CartesianGrid stroke="#334155" strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="status" stroke="#94A3B8" fontSize={11} />
                <YAxis stroke="#94A3B8" fontSize={11} allowDecimals={false} />
                <Tooltip contentStyle={TOOLTIP_STYLE} />
                <Bar dataKey="count" name="Orders" radius={[6, 6, 0, 0]}>
                  {analytics.ordersByStatusSeries.map((entry, idx) => (
                    <Cell key={idx} fill={entry.fill} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Charts Grid Row 2: Top-Selling Dishes + Revenue by Menu Category */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-800 bg-[#1E293B] p-5">
          <h3 className="text-sm font-semibold text-[#F8FAFC]">
            3. Top-Selling Dishes (Completed Units)
          </h3>
          <div className="mt-4 h-64 w-full">
            {analytics.topDishesSeries.length === 0 ? (
              renderEmptyChart("Complete orders to populate top-selling dishes.")
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={analytics.topDishesSeries}
                  layout="vertical"
                  margin={{ left: 20 }}
                >
                  <CartesianGrid stroke="#334155" strokeDasharray="3 3" horizontal={false} />
                  <XAxis type="number" stroke="#94A3B8" fontSize={11} allowDecimals={false} />
                  <YAxis
                    type="category"
                    dataKey="name"
                    stroke="#94A3B8"
                    fontSize={11}
                    width={110}
                  />
                  <Tooltip contentStyle={TOOLTIP_STYLE} />
                  <Bar
                    dataKey="quantity"
                    name="Units Sold"
                    fill="#F97316"
                    radius={[0, 6, 6, 0]}
                  />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        <div className="rounded-xl border border-slate-800 bg-[#1E293B] p-5">
          <h3 className="text-sm font-semibold text-[#F8FAFC]">
            4. Revenue by Menu Category
          </h3>
          <div className="mt-4 h-64 w-full">
            {analytics.categoryRevenueSeries.length === 0 ? (
              renderEmptyChart("No category revenue in this range.")
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={analytics.categoryRevenueSeries}
                    dataKey="revenue"
                    nameKey="category"
                    cx="50%"
                    cy="50%"
                    innerRadius={52}
                    outerRadius={88}
                    paddingAngle={3}
                  >
                    {analytics.categoryRevenueSeries.map((entry, idx) => (
                      <Cell key={idx} fill={entry.fill} />
                    ))}
                  </Pie>
                  <Tooltip
                    contentStyle={TOOLTIP_STYLE}
                    formatter={(val: unknown) => formatINR(Number(val))}
                  />
                  <Legend wrapperStyle={{ fontSize: "12px", color: "#94A3B8" }} />
                </PieChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>
      </div>

      {/* Charts Grid Row 3: Upselling Performance + Inventory Availability + Order Source */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="rounded-xl border border-slate-800 bg-[#1E293B] p-5">
          <h3 className="text-sm font-semibold text-[#F8FAFC]">
            5. Upselling Performance
          </h3>
          <div className="mt-4 h-56 w-full">
            {analytics.upsellPerformanceSeries.length === 0 ? (
              renderEmptyChart("No completed orders for upsell comparison.")
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={analytics.upsellPerformanceSeries}>
                  <CartesianGrid stroke="#334155" strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="label" stroke="#94A3B8" fontSize={11} />
                  <YAxis stroke="#94A3B8" fontSize={11} />
                  <Tooltip
                    contentStyle={TOOLTIP_STYLE}
                    formatter={(val: unknown) => formatINR(Number(val))}
                  />
                  <Legend wrapperStyle={{ fontSize: "11px" }} />
                  <Bar
                    dataKey="baseRevenue"
                    stackId="a"
                    name="Base Order"
                    fill="#334155"
                  />
                  <Bar
                    dataKey="upsellRevenue"
                    stackId="a"
                    name="Add-on Upsell"
                    fill="#10B981"
                    radius={[4, 4, 0, 0]}
                  />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        <div className="rounded-xl border border-slate-800 bg-[#1E293B] p-5">
          <h3 className="text-sm font-semibold text-[#F8FAFC]">
            6. Inventory Availability Distribution
          </h3>
          <div className="mt-4 h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={analytics.inventoryDistributionSeries}
                  dataKey="count"
                  nameKey="status"
                  cx="50%"
                  cy="50%"
                  innerRadius={45}
                  outerRadius={75}
                  paddingAngle={3}
                >
                  {analytics.inventoryDistributionSeries.map((entry, idx) => (
                    <Cell key={idx} fill={entry.fill} />
                  ))}
                </Pie>
                <Tooltip contentStyle={TOOLTIP_STYLE} />
                <Legend wrapperStyle={{ fontSize: "11px" }} />
              </PieChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-xl border border-slate-800 bg-[#1E293B] p-5">
          <h3 className="text-sm font-semibold text-[#F8FAFC]">
            7. Order Source Comparison
          </h3>
          <div className="mt-4 h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={analytics.orderSourceSeries}>
                <CartesianGrid stroke="#334155" strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="source" stroke="#94A3B8" fontSize={11} />
                <YAxis stroke="#94A3B8" fontSize={11} />
                <Tooltip
                  contentStyle={TOOLTIP_STYLE}
                  formatter={(val: unknown, name: unknown) =>
                    name === "Revenue" ? formatINR(Number(val)) : String(val)
                  }
                />
                <Bar
                  dataKey="revenue"
                  name="Revenue"
                  fill="#F97316"
                  radius={[6, 6, 0, 0]}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Profitable Combinations Table */}
      <div className="rounded-xl border border-slate-800 bg-[#1E293B] p-5">
        <div className="flex items-center gap-2">
          <TrendingUp className="h-4 w-4 text-[#10B981]" />
          <h2 className="text-base font-semibold text-[#F8FAFC]">
            Profitable Dish Combinations
          </h2>
        </div>
        <p className="mt-1 text-xs text-[#94A3B8]">
          Frequently co-ordered dish pairs across completed orders with estimated gross profit.
        </p>

        {analytics.profitableCombos.length === 0 ? (
          <div className="mt-4 rounded-lg border border-dashed border-slate-800 p-6 text-center text-xs text-[#94A3B8]">
            Not enough multi-item completed orders in this period yet.
          </div>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-800 text-[#94A3B8]">
                  <th className="pb-2.5 font-medium">Dish Combination</th>
                  <th className="pb-2.5 text-right font-medium">Occurrences</th>
                  <th className="pb-2.5 text-right font-medium">
                    Combined Revenue
                  </th>
                  <th className="pb-2.5 text-right font-medium">
                    Est. Gross Profit
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {analytics.profitableCombos.map((combo) => (
                  <tr key={combo.combo} className="hover:bg-slate-800/30">
                    <td className="py-2.5 font-medium text-[#F8FAFC]">
                      {combo.combo}
                    </td>
                    <td className="py-2.5 text-right font-mono tabular-nums text-slate-200">
                      {combo.occurrences}
                    </td>
                    <td className="py-2.5 text-right font-mono tabular-nums text-[#F8FAFC]">
                      {formatINR(combo.combinedRevenue)}
                    </td>
                    <td className="py-2.5 text-right font-mono font-semibold tabular-nums text-[#10B981]">
                      {formatINR(combo.estimatedProfit)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Customer Delivery & Voice Ordering Feedback */}
      <div className="rounded-xl border border-slate-800 bg-[#1E293B] p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex items-center gap-2">
              <MessageSquare className="h-4 w-4 text-[#F97316]" />
              <h2 className="text-base font-semibold text-[#F8FAFC]">
                Customer Delivery & Voice Ordering Feedback
              </h2>
            </div>
            <p className="mt-1 text-xs text-[#94A3B8]">
              Post-delivery ratings and customer comments on the multilingual voice ordering experience.
            </p>
          </div>

          {feedbackSummary.awaitingFeedbackOrders.length > 0 && (
            <button
              type="button"
              onClick={() =>
                openFeedbackModal(feedbackSummary.awaitingFeedbackOrders[0])
              }
              className="inline-flex items-center gap-1.5 self-start rounded-lg bg-[#F97316] px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-orange-600 whitespace-nowrap"
            >
              <Star className="h-3.5 w-3.5" />
              Collect Feedback for #{feedbackSummary.awaitingFeedbackOrders[0].orderNumber}
            </button>
          )}
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="rounded-lg border border-slate-800 bg-[#0F172A] p-3.5">
            <div className="text-xs text-[#94A3B8]">Avg Overall Delivery</div>
            <div className="mt-1 font-mono text-xl font-semibold tabular-nums text-[#F8FAFC]">
              {feedbackSummary.avgOverall}
              {feedbackSummary.list.length > 0 ? " / 5" : ""}
            </div>
          </div>
          <div className="rounded-lg border border-slate-800 bg-[#0F172A] p-3.5">
            <div className="text-xs text-[#94A3B8]">Avg Voice Ordering Rating</div>
            <div className="mt-1 font-mono text-xl font-semibold tabular-nums text-[#F97316]">
              {feedbackSummary.avgVoice}
              {feedbackSummary.list.length > 0 ? " / 5" : ""}
            </div>
          </div>
          <div className="rounded-lg border border-slate-800 bg-[#0F172A] p-3.5">
            <div className="text-xs text-[#94A3B8]">Customer Responses</div>
            <div className="mt-1 font-mono text-xl font-semibold tabular-nums text-[#10B981]">
              {feedbackSummary.list.length}
              <span className="ml-2 text-xs font-normal text-[#94A3B8]">
                ({feedbackSummary.awaitingFeedbackOrders.length} delivered awaiting)
              </span>
            </div>
          </div>
        </div>

        {feedbackSummary.list.length === 0 ? (
          <div className="mt-4 rounded-lg border border-dashed border-slate-800 p-6 text-center text-xs text-[#94A3B8]">
            No customer feedback collected yet. Complete an order in Rasoi Kitchen to prompt the delivery feedback modal.
          </div>
        ) : (
          <div className="mt-4 divide-y divide-slate-800">
            {feedbackSummary.list.map((fb) => (
              <div key={fb.id} className="py-3.5 first:pt-1 last:pb-1">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-mono font-semibold tabular-nums text-[#F8FAFC]">
                      #{fb.orderNumber}
                    </span>
                    <span className="font-medium text-slate-200">
                      {fb.customerName}
                    </span>
                    <span className="text-[#94A3B8]">
                      ·{" "}
                      {fb.orderSource === "ai-voice"
                        ? "AI Voice"
                        : fb.orderSource === "recovered-voice"
                        ? "Recovered Call"
                        : "Manual POS"}{" "}
                      · {fb.language} · {formatTimeAgo(fb.submittedAt)}
                    </span>
                  </div>

                  <div className="flex items-center gap-4 font-mono text-xs tabular-nums">
                    <span className="text-slate-200">
                      Delivery:{" "}
                      <strong className="text-[#10B981]">
                        {fb.overallRating}/5
                      </strong>
                    </span>
                    <span className="text-slate-200">
                      Voice AI:{" "}
                      <strong className="text-[#F97316]">
                        {fb.voiceExperienceRating}/5
                      </strong>
                    </span>
                  </div>
                </div>

                {fb.comment && (
                  <p className="mt-2 text-xs leading-relaxed text-slate-300">
                    “{fb.comment}”
                  </p>
                )}

                {fb.tags.length > 0 && (
                  <div className="mt-1.5 text-[11px] text-[#94A3B8]">
                    Highlights: {fb.tags.join(" · ")}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
