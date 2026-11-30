import React, { useMemo, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Edit3,
  LayoutGrid,
  List,
  Minus,
  Plus,
  Search,
  Trash2,
  X,
  XCircle,
} from "lucide-react";
import { useAppStore } from "../../store/appStore";
import {
  MenuCategory,
  MenuItem,
  SellableUnitType,
  StockHealth,
} from "../../types";
import { getInventoryAlerts, getStockHealth } from "../../services/inventoryService";
import { calculateProfitMargin, formatINR } from "../../utils/calculations";
import { ConfirmDialog } from "../../components/ConfirmDialog";

const CATEGORIES: ("All" | MenuCategory)[] = [
  "All",
  "Biryani",
  "Starters",
  "Breads",
  "Desserts",
  "Beverages",
  "Sides",
];

const UNIT_TYPES: SellableUnitType[] = [
  "Portions",
  "Pieces",
  "Glasses",
  "Bottles",
];

interface MenuFormState {
  id?: string;
  name: string;
  category: MenuCategory;
  sellingPrice: string;
  costPrice: string;
  availableStock: string;
  unitType: SellableUnitType;
  lowStockThreshold: string;
  isAvailable: boolean;
}

const EMPTY_FORM: MenuFormState = {
  name: "",
  category: "Biryani",
  sellingPrice: "200",
  costPrice: "90",
  availableStock: "20",
  unitType: "Portions",
  lowStockThreshold: "8",
  isAvailable: true,
};

export const RasoiMenuPage: React.FC = () => {
  const {
    state,
    adjustInventoryStock,
    setMenuAvailability,
    addMenuItem,
    updateMenuItem,
    deleteMenuItem,
  } = useAppStore();

  const [searchQuery, setSearchQuery] = useState("");
  const [selectedCategory, setSelectedCategory] = useState<"All" | MenuCategory>(
    "All"
  );
  const [stockFilter, setStockFilter] = useState<"all" | StockHealth>("all");
  const [viewMode, setViewMode] = useState<"table" | "cards">("table");

  const [formOpen, setFormOpen] = useState(false);
  const [formState, setFormState] = useState<MenuFormState>(EMPTY_FORM);
  const [deleteTarget, setDeleteTarget] = useState<MenuItem | null>(null);
  const [feedback, setFeedback] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);

  const alerts = useMemo(
    () => getInventoryAlerts(state.menuItems, state.inventory),
    [state.menuItems, state.inventory]
  );

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return state.menuItems.filter((item) => {
      if (selectedCategory !== "All" && item.category !== selectedCategory) {
        return false;
      }
      const health = getStockHealth(item, state.inventory[item.id]);
      if (stockFilter !== "all" && health !== stockFilter) {
        return false;
      }
      if (q && !item.name.toLowerCase().includes(q) && !item.category.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [state.menuItems, state.inventory, searchQuery, selectedCategory, stockFilter]);

  const showToast = (ok: boolean, message: string) => {
    setFeedback({ ok, message });
    setTimeout(() => setFeedback(null), 3500);
  };

  const openAddModal = () => {
    setFormState(EMPTY_FORM);
    setFormOpen(true);
  };

  const openEditModal = (item: MenuItem) => {
    const stock = state.inventory[item.id]?.availableStock ?? 0;
    setFormState({
      id: item.id,
      name: item.name,
      category: item.category,
      sellingPrice: String(item.sellingPrice),
      costPrice: String(item.costPrice),
      availableStock: String(stock),
      unitType: item.unitType,
      lowStockThreshold: String(item.lowStockThreshold),
      isAvailable: item.isAvailable,
    });
    setFormOpen(true);
  };

  const handleSaveForm = (e: React.FormEvent) => {
    e.preventDefault();
    const sellingPrice = Math.max(1, Number(formState.sellingPrice) || 0);
    const costPrice = Math.max(0, Number(formState.costPrice) || 0);
    const stock = Math.max(0, Math.floor(Number(formState.availableStock) || 0));
    const threshold = Math.max(
      1,
      Math.floor(Number(formState.lowStockThreshold) || 5)
    );

    if (formState.id) {
      const res = updateMenuItem(
        formState.id,
        {
          name: formState.name.trim(),
          category: formState.category,
          sellingPrice,
          costPrice,
          unitType: formState.unitType,
          lowStockThreshold: threshold,
          isAvailable: stock > 0 ? formState.isAvailable : false,
        },
        stock
      );
      showToast(res.ok, res.message);
    } else {
      const res = addMenuItem(
        {
          name: formState.name.trim(),
          category: formState.category,
          sellingPrice,
          costPrice,
          unitType: formState.unitType,
          lowStockThreshold: threshold,
          isAvailable: formState.isAvailable,
        },
        stock
      );
      showToast(res.ok, res.message);
    }
    setFormOpen(false);
  };

  const renderStockStatus = (health: StockHealth) => {
    if (health === "healthy") {
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#10B981]">
          <CheckCircle2 className="h-3.5 w-3.5" />
          Healthy Stock
        </span>
      );
    }
    if (health === "low") {
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-400">
          <AlertTriangle className="h-3.5 w-3.5" />
          Low Stock
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-red-400">
        <XCircle className="h-3.5 w-3.5" />
        Out of Stock
      </span>
    );
  };

  return (
    <div className="mx-auto max-w-[1360px] space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-[#F8FAFC]">
            Rasoi Menu — Sellable-Unit Inventory
          </h1>
          <p className="mt-1 text-sm text-[#94A3B8]">
            Finished-dish stock only (Portions, Pieces, Glasses, Bottles) · Synced live with Rasoi Voice & Kitchen
          </p>
        </div>

        <button
          type="button"
          onClick={openAddModal}
          className="inline-flex items-center gap-2 rounded-lg bg-[#F97316] px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-orange-600 whitespace-nowrap"
        >
          <Plus className="h-4 w-4" />
          Add Menu Item
        </button>
      </div>

      {/* Automatic Low-Stock Alert Strip */}
      {alerts.length > 0 && (
        <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-2.5 text-sm font-medium text-amber-300">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>
                {alerts.length} dish{alerts.length > 1 ? "es" : ""} below threshold or out of stock:{" "}
                <span className="text-amber-100">
                  {alerts
                    .map(
                      (a) =>
                        `${a.menuItem.name} (${a.availableStock} ${a.menuItem.unitType})`
                    )
                    .join(", ")}
                </span>
              </span>
            </div>
            <button
              type="button"
              onClick={() => setStockFilter(stockFilter === "all" ? "low" : "all")}
              className="text-xs font-semibold text-amber-200 underline whitespace-nowrap"
            >
              {stockFilter === "low" ? "Show All Items" : "Filter Low Stock"}
            </button>
          </div>
        </div>
      )}

      {feedback && (
        <div
          className={`rounded-lg border px-4 py-2.5 text-xs font-medium ${
            feedback.ok
              ? "border-[#10B981]/40 bg-[#10B981]/10 text-emerald-300"
              : "border-red-500/40 bg-red-500/10 text-red-300"
          }`}
        >
          {feedback.message}
        </div>
      )}

      {/* Search & Filters Toolbar */}
      <div className="flex flex-col gap-3 rounded-xl border border-slate-800 bg-[#1E293B] p-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-1 flex-wrap items-center gap-2">
          <div className="relative min-w-[220px] flex-1 max-w-xs">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search dishes..."
              className="w-full rounded-lg border border-slate-700 bg-[#0F172A] py-2 pl-9 pr-3 text-sm text-[#F8FAFC] placeholder:text-slate-500 focus:border-[#F97316] focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-1 rounded-lg bg-[#0F172A] p-1">
            {CATEGORIES.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setSelectedCategory(cat)}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                  selectedCategory === cat
                    ? "bg-[#F97316] text-white"
                    : "text-[#94A3B8] hover:text-white"
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          <select
            value={stockFilter}
            onChange={(e) => setStockFilter(e.target.value as "all" | StockHealth)}
            className="rounded-lg border border-slate-700 bg-[#0F172A] px-3 py-1.5 text-xs text-[#F8FAFC] focus:border-[#F97316] focus:outline-none"
          >
            <option value="all">All Stock Levels</option>
            <option value="healthy">Healthy Stock</option>
            <option value="low">Low Stock</option>
            <option value="out">Out of Stock</option>
          </select>

          <div className="flex items-center rounded-lg border border-slate-700 bg-[#0F172A] p-0.5">
            <button
              type="button"
              onClick={() => setViewMode("table")}
              className={`rounded p-1.5 ${
                viewMode === "table"
                  ? "bg-slate-800 text-[#F97316]"
                  : "text-slate-400 hover:text-white"
              }`}
              aria-label="Table view"
            >
              <List className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setViewMode("cards")}
              className={`rounded p-1.5 ${
                viewMode === "cards"
                  ? "bg-slate-800 text-[#F97316]"
                  : "text-slate-400 hover:text-white"
              }`}
              aria-label="Card view"
            >
              <LayoutGrid className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Menu Table or Cards */}
      {filteredItems.length === 0 ? (
        <div className="rounded-xl border border-slate-800 bg-[#1E293B] p-12 text-center">
          <p className="text-sm font-medium text-slate-300">
            No menu items match your current filter.
          </p>
          <button
            type="button"
            onClick={() => {
              setSearchQuery("");
              setSelectedCategory("All");
              setStockFilter("all");
            }}
            className="mt-3 text-xs font-semibold text-[#F97316] hover:underline"
          >
            Clear Filters
          </button>
        </div>
      ) : viewMode === "table" ? (
        <div className="overflow-hidden rounded-xl border border-slate-800 bg-[#1E293B]">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-800 bg-[#111827]/70 text-[#94A3B8]">
                  <th className="px-4 py-3 font-medium">Dish Name</th>
                  <th className="px-4 py-3 font-medium">Category</th>
                  <th className="px-4 py-3 text-right font-medium">Price</th>
                  <th className="px-4 py-3 text-right font-medium">Cost</th>
                  <th className="px-4 py-3 text-right font-medium">Margin</th>
                  <th className="px-4 py-3 font-medium">Sellable Stock</th>
                  <th className="px-4 py-3 font-medium">Stock Status</th>
                  <th className="px-4 py-3 font-medium">Voice Availability</th>
                  <th className="px-4 py-3 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800">
                {filteredItems.map((item) => {
                  const stock = state.inventory[item.id]?.availableStock ?? 0;
                  const health = getStockHealth(item, state.inventory[item.id]);
                  const margin = calculateProfitMargin(item);

                  return (
                    <tr key={item.id} className="hover:bg-slate-800/30">
                      <td className="px-4 py-3">
                        <div className="text-sm font-semibold text-[#F8FAFC]">
                          {item.name}
                        </div>
                        <div className="text-[11px] text-[#94A3B8] tabular-nums">
                          Threshold: {item.lowStockThreshold} {item.unitType}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-slate-300">{item.category}</td>
                      <td className="px-4 py-3 text-right font-mono font-medium tabular-nums text-[#F8FAFC]">
                        {formatINR(item.sellingPrice)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-[#94A3B8]">
                        {formatINR(item.costPrice)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-[#10B981]">
                        {formatINR(margin.profitAmount)} ({margin.marginPercent}%)
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              const res = adjustInventoryStock(
                                item.id,
                                -1,
                                "manual-kds"
                              );
                              if (!res.ok) showToast(false, res.message);
                            }}
                            className="rounded border border-slate-700 p-1 text-slate-300 hover:bg-slate-800"
                            aria-label={`Decrease ${item.name} stock`}
                          >
                            <Minus className="h-3 w-3" />
                          </button>
                          <span className="min-w-[74px] text-center font-mono text-xs font-semibold tabular-nums text-[#F8FAFC]">
                            {stock} {item.unitType}
                          </span>
                          <button
                            type="button"
                            onClick={() => adjustInventoryStock(item.id, 1, "manual-kds")}
                            className="rounded border border-slate-700 p-1 text-slate-300 hover:bg-slate-800"
                            aria-label={`Increase ${item.name} stock`}
                          >
                            <Plus className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => adjustInventoryStock(item.id, 10, "manual-kds")}
                            className="rounded border border-slate-700 bg-[#0F172A] px-2 py-1 font-mono text-[11px] text-slate-300 hover:border-[#F97316] hover:text-[#F97316]"
                          >
                            +10
                          </button>
                        </div>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        {renderStockStatus(health)}
                      </td>
                      <td className="px-4 py-3">
                        <button
                          type="button"
                          onClick={() => {
                            const res = setMenuAvailability(
                              item.id,
                              !item.isAvailable,
                              "manual-kds"
                            );
                            showToast(res.ok, res.message);
                          }}
                          className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-colors whitespace-nowrap ${
                            item.isAvailable
                              ? "bg-[#10B981]/15 text-[#10B981] hover:bg-[#10B981]/25"
                              : "bg-red-500/15 text-red-400 hover:bg-red-500/25"
                          }`}
                        >
                          {item.isAvailable ? "Available" : "Paused"}
                        </button>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openEditModal(item)}
                            className="rounded p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
                            aria-label={`Edit ${item.name}`}
                          >
                            <Edit3 className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(item)}
                            className="rounded p-1.5 text-slate-400 hover:bg-red-500/15 hover:text-red-400"
                            aria-label={`Delete ${item.name}`}
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {filteredItems.map((item) => {
            const stock = state.inventory[item.id]?.availableStock ?? 0;
            const health = getStockHealth(item, state.inventory[item.id]);
            const margin = calculateProfitMargin(item);
            return (
              <div
                key={item.id}
                className="flex flex-col justify-between rounded-xl border border-slate-800 bg-[#1E293B] p-5"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-xs text-[#94A3B8]">{item.category}</div>
                      <h3 className="mt-0.5 text-base font-semibold text-[#F8FAFC]">
                        {item.name}
                      </h3>
                    </div>
                    <span className="font-mono text-base font-bold tabular-nums text-[#F8FAFC]">
                      {formatINR(item.sellingPrice)}
                    </span>
                  </div>

                  <div className="mt-3 flex items-center justify-between text-xs">
                    {renderStockStatus(health)}
                    <span className="font-mono tabular-nums text-[#10B981]">
                      Margin {margin.marginPercent}%
                    </span>
                  </div>

                  <div className="mt-4 flex items-center justify-between rounded-lg border border-slate-800 bg-[#0F172A] px-3 py-2">
                    <span className="font-mono text-xs tabular-nums text-slate-200">
                      {stock} {item.unitType}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => adjustInventoryStock(item.id, -1, "manual-kds")}
                        className="rounded border border-slate-700 p-1 text-slate-300 hover:bg-slate-800"
                      >
                        <Minus className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => adjustInventoryStock(item.id, 1, "manual-kds")}
                        className="rounded border border-slate-700 p-1 text-slate-300 hover:bg-slate-800"
                      >
                        <Plus className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => adjustInventoryStock(item.id, 10, "manual-kds")}
                        className="rounded border border-slate-700 px-2 py-0.5 font-mono text-[11px] text-slate-300 hover:border-[#F97316]"
                      >
                        +10
                      </button>
                    </div>
                  </div>
                </div>

                <div className="mt-4 flex items-center justify-between border-t border-slate-800 pt-3">
                  <button
                    type="button"
                    onClick={() => {
                      const res = setMenuAvailability(
                        item.id,
                        !item.isAvailable,
                        "manual-kds"
                      );
                      showToast(res.ok, res.message);
                    }}
                    className={`rounded-md px-2.5 py-1 text-xs font-semibold ${
                      item.isAvailable
                        ? "bg-[#10B981]/15 text-[#10B981]"
                        : "bg-red-500/15 text-red-400"
                    }`}
                  >
                    {item.isAvailable ? "Available" : "Paused"}
                  </button>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => openEditModal(item)}
                      className="rounded p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
                    >
                      <Edit3 className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(item)}
                      className="rounded p-1.5 text-slate-400 hover:bg-red-500/15 hover:text-red-400"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Add / Edit Menu Item Modal */}
      {formOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-lg rounded-xl border border-slate-700 bg-[#1E293B] p-6 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-700/70 pb-3">
              <h2 className="text-lg font-semibold text-[#F8FAFC]">
                {formState.id ? "Edit Menu Item" : "Add Menu Item"}
              </h2>
              <button
                type="button"
                onClick={() => setFormOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSaveForm} className="mt-4 space-y-4">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-slate-300">
                    Dish Name
                  </label>
                  <input
                    type="text"
                    required
                    value={formState.name}
                    onChange={(e) =>
                      setFormState((p) => ({ ...p, name: e.target.value }))
                    }
                    className="mt-1 w-full rounded-lg border border-slate-700 bg-[#0F172A] px-3 py-2 text-sm text-[#F8FAFC] focus:border-[#F97316] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300">
                    Category
                  </label>
                  <select
                    value={formState.category}
                    onChange={(e) =>
                      setFormState((p) => ({
                        ...p,
                        category: e.target.value as MenuCategory,
                      }))
                    }
                    className="mt-1 w-full rounded-lg border border-slate-700 bg-[#0F172A] px-3 py-2 text-sm text-[#F8FAFC] focus:border-[#F97316] focus:outline-none"
                  >
                    {CATEGORIES.filter((c) => c !== "All").map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-300">
                    Selling Price (₹)
                  </label>
                  <input
                    type="number"
                    min={1}
                    required
                    value={formState.sellingPrice}
                    onChange={(e) =>
                      setFormState((p) => ({ ...p, sellingPrice: e.target.value }))
                    }
                    className="mt-1 w-full rounded-lg border border-slate-700 bg-[#0F172A] px-3 py-2 font-mono text-sm tabular-nums text-[#F8FAFC] focus:border-[#F97316] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300">
                    Cost Price (₹)
                  </label>
                  <input
                    type="number"
                    min={0}
                    required
                    value={formState.costPrice}
                    onChange={(e) =>
                      setFormState((p) => ({ ...p, costPrice: e.target.value }))
                    }
                    className="mt-1 w-full rounded-lg border border-slate-700 bg-[#0F172A] px-3 py-2 font-mono text-sm tabular-nums text-[#F8FAFC] focus:border-[#F97316] focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-300">
                    Sellable Stock
                  </label>
                  <input
                    type="number"
                    min={0}
                    required
                    value={formState.availableStock}
                    onChange={(e) =>
                      setFormState((p) => ({
                        ...p,
                        availableStock: e.target.value,
                      }))
                    }
                    className="mt-1 w-full rounded-lg border border-slate-700 bg-[#0F172A] px-3 py-2 font-mono text-sm tabular-nums text-[#F8FAFC] focus:border-[#F97316] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300">
                    Unit Type
                  </label>
                  <select
                    value={formState.unitType}
                    onChange={(e) =>
                      setFormState((p) => ({
                        ...p,
                        unitType: e.target.value as SellableUnitType,
                      }))
                    }
                    className="mt-1 w-full rounded-lg border border-slate-700 bg-[#0F172A] px-3 py-2 text-sm text-[#F8FAFC] focus:border-[#F97316] focus:outline-none"
                  >
                    {UNIT_TYPES.map((u) => (
                      <option key={u} value={u}>
                        {u}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300">
                    Low Threshold
                  </label>
                  <input
                    type="number"
                    min={1}
                    required
                    value={formState.lowStockThreshold}
                    onChange={(e) =>
                      setFormState((p) => ({
                        ...p,
                        lowStockThreshold: e.target.value,
                      }))
                    }
                    className="mt-1 w-full rounded-lg border border-slate-700 bg-[#0F172A] px-3 py-2 font-mono text-sm tabular-nums text-[#F8FAFC] focus:border-[#F97316] focus:outline-none"
                  />
                </div>
              </div>

              <label className="flex items-center gap-2 text-xs text-slate-300">
                <input
                  type="checkbox"
                  checked={formState.isAvailable}
                  onChange={(e) =>
                    setFormState((p) => ({ ...p, isAvailable: e.target.checked }))
                  }
                  className="h-4 w-4 accent-[#F97316]"
                />
                Available for customer orders in Rasoi Voice
              </label>

              <div className="flex justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setFormOpen(false)}
                  className="rounded-lg border border-slate-700 px-4 py-2 text-sm font-medium text-slate-300 hover:bg-slate-800"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-[#F97316] px-4 py-2 text-sm font-semibold text-white hover:bg-orange-600"
                >
                  {formState.id ? "Save Changes" : "Add Dish"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Menu Item?"
        description={`Are you sure you want to remove "${deleteTarget?.name}" from Rasoi Menu? Existing historical orders will still retain their line items.`}
        confirmLabel="Delete Dish"
        confirmTone="danger"
        onConfirm={() => {
          if (deleteTarget) {
            const res = deleteMenuItem(deleteTarget.id);
            showToast(res.ok, res.message);
            setDeleteTarget(null);
          }
        }}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
};
