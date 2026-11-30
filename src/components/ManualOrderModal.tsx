import React, { useMemo, useRef, useState } from "react";
import { Minus, Plus, ShoppingBag, Trash2, X } from "lucide-react";
import { useAppStore } from "../store/appStore";
import { DraftOrderItem, SupportedLanguage } from "../types";
import {
  calculateEstimatedPrepTime,
  calculateOrderTotals,
  formatINR,
} from "../utils/calculations";

interface ManualOrderModalProps {
  open: boolean;
  onClose: () => void;
  onOrderCreated?: (orderNumber: number) => void;
}

export const ManualOrderModal: React.FC<ManualOrderModalProps> = ({
  open,
  onClose,
  onOrderCreated,
}) => {
  const { state, createOrder } = useAppStore();
  const [selectedCustomerId, setSelectedCustomerId] = useState<string>("");
  const [customerName, setCustomerName] = useState<string>("Walk-in Guest");
  const [customerPhone, setCustomerPhone] = useState<string>("+91 90000 00000");
  const [language, setLanguage] = useState<SupportedLanguage>("English");
  const [specialInstructions, setSpecialInstructions] = useState<string>("");
  const [draftItems, setDraftItems] = useState<DraftOrderItem[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const submissionKeyRef = useRef<string>(`manual-${Date.now()}`);

  const estimatedPrep = useMemo(
    () => calculateEstimatedPrepTime(state.orders),
    [state.orders]
  );

  const totals = useMemo(
    () => calculateOrderTotals(draftItems, state.restaurant.gstRatePercent),
    [draftItems, state.restaurant.gstRatePercent]
  );

  if (!open) return null;

  const handleSelectCustomer = (custId: string) => {
    setSelectedCustomerId(custId);
    if (!custId) {
      setCustomerName("Walk-in Guest");
      setCustomerPhone("+91 90000 00000");
      setLanguage("English");
      return;
    }
    const found = state.customers.find((c) => c.id === custId);
    if (found) {
      setCustomerName(found.name);
      setCustomerPhone(found.phone);
      setLanguage(found.preferredLanguage);
    }
  };

  const handleAddDish = (menuItemId: string) => {
    setErrorMsg(null);
    const dish = state.menuItems.find((m) => m.id === menuItemId);
    if (!dish) return;
    const stock = state.inventory[menuItemId]?.availableStock ?? 0;
    if (!dish.isAvailable || stock <= 0) {
      setErrorMsg(`${dish.name} is currently out of stock.`);
      return;
    }

    setDraftItems((prev) => {
      const existing = prev.find((i) => i.menuItemId === menuItemId);
      if (existing) {
        if (existing.quantity + 1 > stock) {
          setErrorMsg(
            `Only ${stock} ${dish.unitType} of ${dish.name} available.`
          );
          return prev;
        }
        return prev.map((i) =>
          i.menuItemId === menuItemId ? { ...i, quantity: i.quantity + 1 } : i
        );
      }
      return [
        ...prev,
        {
          menuItemId: dish.id,
          dishName: dish.name,
          quantity: 1,
          unitPrice: dish.sellingPrice,
          costPrice: dish.costPrice,
          unitType: dish.unitType,
        },
      ];
    });
  };

  const handleQtyChange = (menuItemId: string, delta: number) => {
    setErrorMsg(null);
    const dish = state.menuItems.find((m) => m.id === menuItemId);
    const stock = state.inventory[menuItemId]?.availableStock ?? 0;

    setDraftItems((prev) =>
      prev
        .map((item) => {
          if (item.menuItemId !== menuItemId) return item;
          const nextQty = item.quantity + delta;
          if (nextQty <= 0) return null;
          if (nextQty > stock) {
            setErrorMsg(
              `Cannot exceed ${stock} ${dish?.unitType || "units"} for ${item.dishName}.`
            );
            return item;
          }
          return { ...item, quantity: nextQty };
        })
        .filter((x): x is DraftOrderItem => x !== null)
    );
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setErrorMsg(null);

    if (draftItems.length === 0) {
      setErrorMsg("Add at least one dish to create an order.");
      return;
    }

    setSubmitting(true);
    const res = createOrder({
      customerId: selectedCustomerId || undefined,
      customerName,
      customerPhone,
      source: "manual",
      language,
      items: draftItems,
      specialInstructions,
      idempotencyKey: submissionKeyRef.current,
    });
    setSubmitting(false);

    if (!res.ok) {
      setErrorMsg(res.message);
      submissionKeyRef.current = `manual-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      return;
    }

    const orderNum = res.data?.orderNumber;
    setDraftItems([]);
    setSpecialInstructions("");
    submissionKeyRef.current = `manual-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    if (orderNum && onOrderCreated) {
      onOrderCreated(orderNum);
    }
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="manual-order-title"
    >
      <div className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-slate-700/80 bg-[#1E293B] shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-700/70 px-6 py-4">
          <div className="flex items-center gap-2.5">
            <ShoppingBag className="h-5 w-5 text-[#F97316]" />
            <div>
              <h2
                id="manual-order-title"
                className="text-lg font-semibold text-[#F8FAFC]"
              >
                Create Manual POS Order
              </h2>
              <p className="text-xs text-[#94A3B8]">
                Direct counter/walk-in ticket · Live sellable-unit stock validation
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
            aria-label="Close manual order modal"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form
          onSubmit={handleSubmit}
          className="grid flex-1 grid-cols-1 gap-6 overflow-y-auto p-6 md:grid-cols-2"
        >
          {/* Left: Dish Picker */}
          <div className="space-y-4">
            <div className="text-xs font-semibold tracking-wide text-slate-300">
              Select Menu Items
            </div>
            <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
              {state.menuItems.map((dish) => {
                const stock = state.inventory[dish.id]?.availableStock ?? 0;
                const unavailable = !dish.isAvailable || stock <= 0;
                return (
                  <div
                    key={dish.id}
                    className={`flex items-center justify-between rounded-lg border px-3 py-2.5 ${
                      unavailable
                        ? "border-slate-800 bg-[#0F172A]/40 opacity-60"
                        : "border-slate-700/70 bg-[#0F172A]/80"
                    }`}
                  >
                    <div className="min-w-0 pr-2">
                      <div className="truncate text-sm font-medium text-[#F8FAFC]">
                        {dish.name}
                      </div>
                      <div className="text-xs text-[#94A3B8] tabular-nums">
                        {formatINR(dish.sellingPrice)} ·{" "}
                        {unavailable
                          ? "Out of stock"
                          : `${stock} ${dish.unitType} left`}
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={unavailable}
                      onClick={() => handleAddDish(dish.id)}
                      className="rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-100 transition-colors hover:bg-[#F97316] disabled:cursor-not-allowed disabled:opacity-40 whitespace-nowrap"
                    >
                      + Add
                    </button>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Right: Customer & Summary */}
          <div className="flex flex-col justify-between space-y-4">
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-300">
                  Demo Customer (Optional)
                </label>
                <select
                  value={selectedCustomerId}
                  onChange={(e) => handleSelectCustomer(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-[#0F172A] px-3 py-2 text-sm text-[#F8FAFC] focus:border-[#F97316] focus:outline-none"
                >
                  <option value="">Walk-in / New Customer</option>
                  {state.customers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.phone})
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-300">
                    Customer Name
                  </label>
                  <input
                    type="text"
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-700 bg-[#0F172A] px-3 py-2 text-sm text-[#F8FAFC] focus:border-[#F97316] focus:outline-none"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300">
                    Phone
                  </label>
                  <input
                    type="text"
                    value={customerPhone}
                    onChange={(e) => setCustomerPhone(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-700 bg-[#0F172A] px-3 py-2 font-mono text-xs text-[#F8FAFC] focus:border-[#F97316] focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300">
                  Special Kitchen Instructions
                </label>
                <input
                  type="text"
                  value={specialInstructions}
                  onChange={(e) => setSpecialInstructions(e.target.value)}
                  placeholder="e.g., Medium spice, pack raita separately"
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-[#0F172A] px-3 py-2 text-sm text-[#F8FAFC] placeholder:text-slate-500 focus:border-[#F97316] focus:outline-none"
                />
              </div>

              <div className="rounded-lg border border-slate-700/70 bg-[#0F172A]/80 p-3">
                <div className="mb-2 flex items-center justify-between text-xs font-semibold text-slate-300">
                  <span>Order Cart ({draftItems.length})</span>
                  <span className="font-mono text-[#94A3B8]">
                    Est. Prep: {estimatedPrep} mins
                  </span>
                </div>

                {draftItems.length === 0 ? (
                  <p className="py-4 text-center text-xs text-slate-500">
                    No dishes selected yet.
                  </p>
                ) : (
                  <div className="max-h-36 space-y-2 overflow-y-auto">
                    {draftItems.map((item) => (
                      <div
                        key={item.menuItemId}
                        className="flex items-center justify-between gap-2 text-xs"
                      >
                        <div className="min-w-0 flex-1 truncate text-slate-200">
                          {item.dishName}
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleQtyChange(item.menuItemId, -1)}
                            className="rounded border border-slate-700 p-1 text-slate-300 hover:bg-slate-800"
                            aria-label={`Decrease ${item.dishName}`}
                          >
                            <Minus className="h-3 w-3" />
                          </button>
                          <span className="w-6 text-center font-mono tabular-nums text-white">
                            {item.quantity}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleQtyChange(item.menuItemId, 1)}
                            className="rounded border border-slate-700 p-1 text-slate-300 hover:bg-slate-800"
                            aria-label={`Increase ${item.dishName}`}
                          >
                            <Plus className="h-3 w-3" />
                          </button>
                        </div>
                        <div className="w-16 text-right font-mono tabular-nums text-slate-200">
                          {formatINR(item.quantity * item.unitPrice)}
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            handleQtyChange(item.menuItemId, -item.quantity)
                          }
                          className="p-1 text-slate-500 hover:text-red-400"
                          aria-label={`Remove ${item.dishName}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                <div className="mt-3 space-y-1 border-t border-slate-800 pt-2.5 text-xs tabular-nums">
                  <div className="flex justify-between text-[#94A3B8]">
                    <span>Subtotal</span>
                    <span>{formatINR(totals.subtotal)}</span>
                  </div>
                  <div className="flex justify-between text-[#94A3B8]">
                    <span>GST ({state.restaurant.gstRatePercent}%)</span>
                    <span>{formatINR(totals.taxAmount)}</span>
                  </div>
                  <div className="flex justify-between text-sm font-semibold text-[#F8FAFC]">
                    <span>Total Payable</span>
                    <span>{formatINR(totals.totalAmount)}</span>
                  </div>
                </div>
              </div>
            </div>

            {errorMsg && (
              <div className="rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-300">
                {errorMsg}
              </div>
            )}

            <div className="flex items-center justify-end gap-3 pt-1">
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-slate-700 px-4 py-2 text-sm font-medium text-slate-300 hover:bg-slate-800 whitespace-nowrap"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting || draftItems.length === 0}
                className="rounded-lg bg-[#F97316] px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-orange-600 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap"
              >
                Confirm & Send to Kitchen
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
