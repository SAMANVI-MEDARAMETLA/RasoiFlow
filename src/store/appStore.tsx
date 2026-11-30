import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  AppModule,
  AppNotification,
  AppState,
  BusinessTransaction,
  CustomerFeedback,
  DraftOrderItem,
  KitchenActivity,
  MenuItem,
  Order,
  OrderSource,
  OrderStatus,
  RestaurantProfile,
  SupportedLanguage,
  VoiceInteraction,
} from "../types";
import {
  loadPersistedState,
  resetPersistedState,
  savePersistedState,
} from "../services/storageService";
import {
  calculateEstimatedPrepTime,
  calculateOrderTotals,
  formatINR,
} from "../utils/calculations";
import {
  isValidOrderTransition,
  validateOrderDraftAgainstInventory,
} from "../utils/validation";
import { buildUpiLinkPreview } from "../services/orderService";
import { createNotification } from "../services/notificationService";

export interface CreateOrderInput {
  customerId?: string;
  customerName: string;
  customerPhone: string;
  source: OrderSource;
  language: SupportedLanguage;
  items: DraftOrderItem[];
  specialInstructions?: string;
  wasRecoveredCall?: boolean;
  idempotencyKey?: string;
  voiceInteractionId?: string;
}

export interface SubmitFeedbackInput {
  orderId: string;
  overallRating: number;
  voiceExperienceRating: number;
  tags: string[];
  comment: string;
}

export interface ActionResult<T = unknown> {
  ok: boolean;
  message: string;
  data?: T;
}

interface AppContextValue {
  state: AppState;
  activeModule: AppModule;
  setActiveModule: (module: AppModule) => void;
  resumingVoiceId: string | null;
  setResumingVoiceId: (id: string | null) => void;
  feedbackModalOrder: Order | null;
  openFeedbackModal: (order: Order) => void;
  closeFeedbackModal: () => void;
  geminiConfigured: boolean;
  lastSyncedAt: string;
  createOrder: (input: CreateOrderInput) => ActionResult<Order>;
  updateOrderStatus: (
    orderId: string,
    nextStatus: OrderStatus,
    actor?: KitchenActivity["actor"],
    commandText?: string
  ) => ActionResult<Order>;
  adjustInventoryStock: (
    menuItemId: string,
    delta: number,
    actor?: KitchenActivity["actor"],
    commandText?: string
  ) => ActionResult;
  setMenuAvailability: (
    menuItemId: string,
    isAvailable: boolean,
    actor?: KitchenActivity["actor"],
    commandText?: string
  ) => ActionResult;
  addMenuItem: (
    item: Omit<MenuItem, "id" | "aliases" | "upsellPairIds">,
    initialStock: number
  ) => ActionResult<MenuItem>;
  updateMenuItem: (
    id: string,
    updates: Partial<MenuItem>,
    newStock?: number
  ) => ActionResult;
  deleteMenuItem: (id: string) => ActionResult;
  upsertVoiceInteraction: (interaction: VoiceInteraction) => void;
  logKitchenActivity: (activity: Omit<KitchenActivity, "id" | "timestamp">) => void;
  updateRestaurantProfile: (updates: Partial<RestaurantProfile>) => void;
  submitCustomerFeedback: (
    input: SubmitFeedbackInput
  ) => ActionResult<CustomerFeedback>;
  markNotificationRead: (id: string) => void;
  markAllNotificationsRead: () => void;
  resetDemoData: () => void;
}

const AppContext = createContext<AppContextValue | null>(null);

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const [state, setState] = useState<AppState>(() => loadPersistedState());
  const [activeModule, setActiveModule] = useState<AppModule>("overview");
  const [resumingVoiceId, setResumingVoiceId] = useState<string | null>(null);
  const [feedbackModalOrder, setFeedbackModalOrder] = useState<Order | null>(
    null
  );
  const [geminiConfigured, setGeminiConfigured] = useState<boolean>(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<string>(() =>
    new Date().toISOString()
  );

  // Idempotency registry prevents duplicate order submissions from rapid double clicks
  const processedSubmissionKeys = useRef<Set<string>>(new Set());
  const stateRef = useRef<AppState>(state);
  stateRef.current = state;

  useEffect(() => {
    savePersistedState(state);
    setLastSyncedAt(new Date().toISOString());
  }, [state]);

  useEffect(() => {
    let active = true;
    fetch("/api/health")
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (active && data) {
          setGeminiConfigured(Boolean(data.geminiConfigured));
        }
      })
      .catch(() => {
        if (active) setGeminiConfigured(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const createOrder = useCallback((input: CreateOrderInput): ActionResult<Order> => {
    if (input.idempotencyKey) {
      if (processedSubmissionKeys.current.has(input.idempotencyKey)) {
        return {
          ok: false,
          message: "Duplicate order confirmation blocked automatically.",
        };
      }
      processedSubmissionKeys.current.add(input.idempotencyKey);
    }

    const current = stateRef.current;
    const validation = validateOrderDraftAgainstInventory(
      input.items,
      current.menuItems,
      current.inventory
    );
    if (!validation.valid) {
      if (input.idempotencyKey) {
        processedSubmissionKeys.current.delete(input.idempotencyKey);
      }
      return {
        ok: false,
        message: validation.errors.join(" "),
      };
    }

    const nowIso = new Date().toISOString();
    const orderNumber = current.nextOrderNumber;
    const totals = calculateOrderTotals(
      input.items,
      current.restaurant.gstRatePercent
    );
    const estimatedPrepMinutes = calculateEstimatedPrepTime(current.orders);
    const orderId = `ord-${orderNumber}-${Date.now().toString(36)}`;

    const newOrder: Order = {
      id: orderId,
      orderNumber,
      customerId: input.customerId,
      customerName: input.customerName.trim() || "Walk-in / Guest Caller",
      customerPhone: input.customerPhone.trim() || "Unknown",
      source: input.source,
      language: input.language,
      items: input.items.map((item, idx) => ({
        id: `oi-${orderNumber}-${idx + 1}`,
        menuItemId: item.menuItemId,
        dishName: item.dishName,
        quantity: item.quantity,
        unitPrice: item.unitPrice,
        costPrice: item.costPrice,
        unitType: item.unitType,
        customizations: item.customizations,
        isUpsell: item.isUpsell,
      })),
      subtotal: totals.subtotal,
      taxAmount: totals.taxAmount,
      totalAmount: totals.totalAmount,
      status: "pending",
      createdAt: nowIso,
      updatedAt: nowIso,
      estimatedPrepMinutes,
      specialInstructions: input.specialInstructions?.trim() || undefined,
      stockDeducted: true,
      stockRestored: false,
      wasRecoveredCall: Boolean(input.wasRecoveredCall),
      paymentStatus: input.source === "manual" ? "paid-cash" : "pending-upi",
      upiLinkPreview: buildUpiLinkPreview(
        current.restaurant,
        orderNumber,
        totals.totalAmount
      ),
    };

    // Deduct sellable-unit stock exactly once
    const updatedInventory = { ...current.inventory };
    const newNotifications: AppNotification[] = [];
    const autoDisabledIds = new Set<string>();

    for (const item of newOrder.items) {
      const existingInv = updatedInventory[item.menuItemId];
      const currentQty = existingInv?.availableStock ?? 0;
      const nextQty = Math.max(0, currentQty - item.quantity);
      updatedInventory[item.menuItemId] = {
        menuItemId: item.menuItemId,
        availableStock: nextQty,
        reservedStock: existingInv?.reservedStock ?? 0,
        lastUpdated: nowIso,
      };
      const dish = current.menuItems.find((m) => m.id === item.menuItemId);
      if (dish) {
        if (nextQty === 0) {
          autoDisabledIds.add(dish.id);
          newNotifications.push(
            createNotification({
              title: `Out of Stock: ${dish.name}`,
              message: `${dish.name} reached 0 ${dish.unitType} after Order #${orderNumber} and was marked unavailable.`,
              type: "error",
              module: "rasoi-menu",
            })
          );
        } else if (nextQty <= dish.lowStockThreshold) {
          newNotifications.push(
            createNotification({
              title: `Low Stock Alert: ${dish.name}`,
              message: `${dish.name} is down to ${nextQty} ${dish.unitType}.`,
              type: "warning",
              module: "rasoi-menu",
            })
          );
        }
      }
    }

    const updatedMenuItems = current.menuItems.map((m) =>
      autoDisabledIds.has(m.id) ? { ...m, isAvailable: false } : m
    );

    newNotifications.unshift(
      createNotification({
        title: `New Order #${orderNumber} Confirmed`,
        message: `${newOrder.customerName} · ${formatINR(newOrder.totalAmount)} · Sent to Rasoi Kitchen (${estimatedPrepMinutes}m ETA).`,
        type: "success",
        module: "rasoi-kitchen",
      })
    );

    setState((prev) => ({
      ...prev,
      menuItems: updatedMenuItems,
      inventory: updatedInventory,
      orders: [newOrder, ...prev.orders],
      nextOrderNumber: prev.nextOrderNumber + 1,
      voiceInteractions: input.voiceInteractionId
        ? prev.voiceInteractions.map((vi) =>
            vi.id === input.voiceInteractionId
              ? {
                  ...vi,
                  status: "completed",
                  endedAt: nowIso,
                  convertedOrderId: orderId,
                }
              : vi
          )
        : prev.voiceInteractions,
      notifications: [...newNotifications, ...prev.notifications].slice(0, 30),
    }));

    return {
      ok: true,
      message: `Order #${orderNumber} confirmed and sent to kitchen.`,
      data: newOrder,
    };
  }, []);

  const updateOrderStatus = useCallback(
    (
      orderId: string,
      nextStatus: OrderStatus,
      actor: KitchenActivity["actor"] = "manual-kds",
      commandText?: string
    ): ActionResult<Order> => {
      const current = stateRef.current;
      const targetOrder = current.orders.find((o) => o.id === orderId);
      if (!targetOrder) {
        return { ok: false, message: "Order not found." };
      }
      if (!isValidOrderTransition(targetOrder.status, nextStatus)) {
        return {
          ok: false,
          message: `Cannot change Order #${targetOrder.orderNumber} from ${targetOrder.status} to ${nextStatus}.`,
        };
      }

      const nowIso = new Date().toISOString();
      let updatedInventory = { ...current.inventory };
      let updatedMenuItems = [...current.menuItems];
      let stockRestored = targetOrder.stockRestored;

      // Restore stock once if cancelled before completion
      if (
        nextStatus === "cancelled" &&
        targetOrder.stockDeducted &&
        !targetOrder.stockRestored
      ) {
        for (const item of targetOrder.items) {
          const rec = updatedInventory[item.menuItemId];
          if (rec) {
            const nextQty = rec.availableStock + item.quantity;
            updatedInventory[item.menuItemId] = {
              ...rec,
              availableStock: nextQty,
              lastUpdated: nowIso,
            };
          }
        }
        updatedMenuItems = updatedMenuItems.map((m) => {
          const stock = updatedInventory[m.id]?.availableStock ?? 0;
          if (!m.isAvailable && stock > 0) {
            return { ...m, isAvailable: true };
          }
          return m;
        });
        stockRestored = true;
      }

      const updatedOrder: Order = {
        ...targetOrder,
        status: nextStatus,
        updatedAt: nowIso,
        completedAt: nextStatus === "completed" ? nowIso : targetOrder.completedAt,
        stockRestored,
        paymentStatus:
          nextStatus === "completed" && targetOrder.paymentStatus === "pending-upi"
            ? "paid-upi"
            : targetOrder.paymentStatus,
      };

      // Record deduplicated BusinessTransaction when completed
      let updatedTransactions = current.transactions;
      if (nextStatus === "completed") {
        const alreadyLogged = current.transactions.some(
          (t) => t.orderId === targetOrder.id
        );
        if (!alreadyLogged) {
          const upsellRev = targetOrder.items
            .filter((i) => i.isUpsell)
            .reduce((s, i) => s + i.quantity * i.unitPrice, 0);
          const isAi =
            targetOrder.source === "ai-voice" ||
            targetOrder.source === "recovered-voice";
          const newTx: BusinessTransaction = {
            id: `tx-${targetOrder.orderNumber}-${Date.now().toString(36)}`,
            orderId: targetOrder.id,
            orderNumber: targetOrder.orderNumber,
            amount: targetOrder.totalAmount,
            subtotal: targetOrder.subtotal,
            taxAmount: targetOrder.taxAmount,
            upsellRevenue: upsellRev,
            source: targetOrder.source,
            isAiGenerated: isAi,
            isEligibleForCommission: isAi,
            status: "completed",
            timestamp: nowIso,
          };
          updatedTransactions = [newTx, ...current.transactions];
        }
      }

      const activity: KitchenActivity = {
        id: `ka-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        timestamp: nowIso,
        commandText:
          commandText ||
          `Order #${targetOrder.orderNumber} -> ${nextStatus}`,
        actionType: "order-status",
        actionDescription:
          nextStatus === "cancelled" && stockRestored
            ? `Cancelled Order #${targetOrder.orderNumber} and restored reserved stock.`
            : `Updated Order #${targetOrder.orderNumber} (${targetOrder.customerName}) to ${nextStatus}.`,
        orderId: targetOrder.id,
        status: "success",
        actor,
      };

      const notif =
        nextStatus === "ready" || nextStatus === "completed"
          ? createNotification({
              title: `Order #${targetOrder.orderNumber} ${
                nextStatus === "ready" ? "Ready" : "Completed"
              }`,
              message: `${targetOrder.customerName}'s order is now ${nextStatus}.`,
              type: "success",
              module:
                nextStatus === "completed"
                  ? "rasoi-intelligence"
                  : "rasoi-kitchen",
            })
          : null;

      setState((prev) => ({
        ...prev,
        menuItems: updatedMenuItems,
        inventory: updatedInventory,
        orders: prev.orders.map((o) => (o.id === orderId ? updatedOrder : o)),
        transactions: updatedTransactions,
        kitchenActivities: [activity, ...prev.kitchenActivities].slice(0, 50),
        notifications: notif
          ? [notif, ...prev.notifications].slice(0, 30)
          : prev.notifications,
      }));

      if (targetOrder.status === "ready" && nextStatus === "completed") {
        const alreadyRated = current.feedbacks.some(
          (f) => f.orderId === targetOrder.id
        );
        if (!alreadyRated) {
          setFeedbackModalOrder(updatedOrder);
        }
      }

      return {
        ok: true,
        message: activity.actionDescription,
        data: updatedOrder,
      };
    },
    []
  );

  const adjustInventoryStock = useCallback(
    (
      menuItemId: string,
      delta: number,
      actor: KitchenActivity["actor"] = "manual-kds",
      commandText?: string
    ): ActionResult => {
      const current = stateRef.current;
      const dish = current.menuItems.find((m) => m.id === menuItemId);
      if (!dish) {
        return { ok: false, message: "Menu item not found." };
      }

      const prevStock = current.inventory[menuItemId]?.availableStock ?? 0;
      const nextStock = Math.max(0, prevStock + delta);
      if (prevStock + delta < 0) {
        return {
          ok: false,
          message: `Cannot reduce ${dish.name} below 0 ${dish.unitType} (current stock: ${prevStock}).`,
        };
      }

      const nowIso = new Date().toISOString();
      const nextAvailable =
        nextStock === 0 ? false : delta > 0 ? true : dish.isAvailable;

      const activity: KitchenActivity | null =
        actor === "voice-copilot" || commandText
          ? {
              id: `ka-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              timestamp: nowIso,
              commandText:
                commandText ||
                `${delta >= 0 ? "Added" : "Removed"} ${Math.abs(delta)} ${dish.unitType} of ${dish.name}`,
              actionType: "stock-adjustment",
              actionDescription: `${dish.name} stock updated from ${prevStock} to ${nextStock} ${dish.unitType}.`,
              menuItemId,
              status: "success",
              actor,
            }
          : null;

      const notif =
        nextStock === 0
          ? createNotification({
              title: `Out of Stock: ${dish.name}`,
              message: `${dish.name} stock is 0 ${dish.unitType}. Marked unavailable across Rasoi Voice.`,
              type: "error",
              module: "rasoi-menu",
            })
          : nextStock <= dish.lowStockThreshold && delta < 0
          ? createNotification({
              title: `Low Stock Alert: ${dish.name}`,
              message: `${dish.name} has ${nextStock} ${dish.unitType} remaining.`,
              type: "warning",
              module: "rasoi-menu",
            })
          : null;

      setState((prev) => ({
        ...prev,
        menuItems: prev.menuItems.map((m) =>
          m.id === menuItemId ? { ...m, isAvailable: nextAvailable } : m
        ),
        inventory: {
          ...prev.inventory,
          [menuItemId]: {
            menuItemId,
            availableStock: nextStock,
            reservedStock: prev.inventory[menuItemId]?.reservedStock ?? 0,
            lastUpdated: nowIso,
          },
        },
        kitchenActivities: activity
          ? [activity, ...prev.kitchenActivities].slice(0, 50)
          : prev.kitchenActivities,
        notifications: notif
          ? [notif, ...prev.notifications].slice(0, 30)
          : prev.notifications,
      }));

      return {
        ok: true,
        message: `${dish.name} stock updated to ${nextStock} ${dish.unitType}.`,
      };
    },
    []
  );

  const setMenuAvailability = useCallback(
    (
      menuItemId: string,
      isAvailable: boolean,
      actor: KitchenActivity["actor"] = "manual-kds",
      commandText?: string
    ): ActionResult => {
      const current = stateRef.current;
      const dish = current.menuItems.find((m) => m.id === menuItemId);
      if (!dish) {
        return { ok: false, message: "Menu item not found." };
      }

      const currentStock = current.inventory[menuItemId]?.availableStock ?? 0;
      if (isAvailable && currentStock <= 0) {
        return {
          ok: false,
          message: `Cannot mark ${dish.name} available while sellable stock is 0 ${dish.unitType}. Add stock first.`,
        };
      }

      const nowIso = new Date().toISOString();
      const activity: KitchenActivity | null =
        actor === "voice-copilot" || commandText
          ? {
              id: `ka-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              timestamp: nowIso,
              commandText:
                commandText ||
                `${dish.name} ${isAvailable ? "available again" : "out of stock"}`,
              actionType: "availability-toggle",
              actionDescription: `${dish.name} marked ${
                isAvailable ? "available" : "out of stock (unavailable)"
              } across Rasoi Menu and Rasoi Voice.`,
              menuItemId,
              status: "success",
              actor,
            }
          : null;

      const notif = createNotification({
        title: `${dish.name} ${isAvailable ? "Available Again" : "Marked Out of Stock"}`,
        message: isAvailable
          ? `${dish.name} (${currentStock} ${dish.unitType}) is now accepting orders in Rasoi Voice.`
          : `${dish.name} has been paused from accepting new orders.`,
        type: isAvailable ? "success" : "warning",
        module: "rasoi-menu",
      });

      setState((prev) => ({
        ...prev,
        menuItems: prev.menuItems.map((m) =>
          m.id === menuItemId ? { ...m, isAvailable } : m
        ),
        kitchenActivities: activity
          ? [activity, ...prev.kitchenActivities].slice(0, 50)
          : prev.kitchenActivities,
        notifications: [notif, ...prev.notifications].slice(0, 30),
      }));

      return {
        ok: true,
        message: `${dish.name} is now ${isAvailable ? "available" : "unavailable"}.`,
      };
    },
    []
  );

  const addMenuItem = useCallback(
    (
      itemInput: Omit<MenuItem, "id" | "aliases" | "upsellPairIds">,
      initialStock: number
    ): ActionResult<MenuItem> => {
      if (!itemInput.name.trim()) {
        return { ok: false, message: "Dish name is required." };
      }
      if (initialStock < 0) {
        return { ok: false, message: "Stock cannot be negative." };
      }
      const id = `menu-${itemInput.name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")}-${Date.now().toString(36)}`;
      const nowIso = new Date().toISOString();
      const newItem: MenuItem = {
        ...itemInput,
        id,
        isAvailable: initialStock > 0 ? itemInput.isAvailable : false,
        aliases: [itemInput.name.toLowerCase()],
        upsellPairIds: ["menu-coke", "menu-raita"],
      };

      setState((prev) => ({
        ...prev,
        menuItems: [...prev.menuItems, newItem],
        inventory: {
          ...prev.inventory,
          [id]: {
            menuItemId: id,
            availableStock: initialStock,
            reservedStock: 0,
            lastUpdated: nowIso,
          },
        },
      }));

      return {
        ok: true,
        message: `${newItem.name} added to menu with ${initialStock} ${newItem.unitType}.`,
        data: newItem,
      };
    },
    []
  );

  const updateMenuItem = useCallback(
    (id: string, updates: Partial<MenuItem>, newStock?: number): ActionResult => {
      const current = stateRef.current;
      const existing = current.menuItems.find((m) => m.id === id);
      if (!existing) return { ok: false, message: "Dish not found." };
      if (newStock !== undefined && newStock < 0) {
        return { ok: false, message: "Stock cannot be negative." };
      }

      const nowIso = new Date().toISOString();
      setState((prev) => ({
        ...prev,
        menuItems: prev.menuItems.map((m) =>
          m.id === id
            ? {
                ...m,
                ...updates,
                isAvailable:
                  newStock === 0
                    ? false
                    : updates.isAvailable !== undefined
                    ? updates.isAvailable
                    : m.isAvailable,
              }
            : m
        ),
        inventory:
          newStock !== undefined
            ? {
                ...prev.inventory,
                [id]: {
                  menuItemId: id,
                  availableStock: newStock,
                  reservedStock: prev.inventory[id]?.reservedStock ?? 0,
                  lastUpdated: nowIso,
                },
              }
            : prev.inventory,
      }));
      return { ok: true, message: `${existing.name} updated.` };
    },
    []
  );

  const deleteMenuItem = useCallback((id: string): ActionResult => {
    const existing = stateRef.current.menuItems.find((m) => m.id === id);
    if (!existing) return { ok: false, message: "Dish not found." };

    setState((prev) => {
      const nextInv = { ...prev.inventory };
      delete nextInv[id];
      return {
        ...prev,
        menuItems: prev.menuItems.filter((m) => m.id !== id),
        inventory: nextInv,
      };
    });
    return { ok: true, message: `${existing.name} removed from menu.` };
  }, []);

  const upsertVoiceInteraction = useCallback((interaction: VoiceInteraction) => {
    setState((prev) => {
      const exists = prev.voiceInteractions.some((v) => v.id === interaction.id);
      const nextList = exists
        ? prev.voiceInteractions.map((v) =>
            v.id === interaction.id ? interaction : v
          )
        : [interaction, ...prev.voiceInteractions];

      const shouldNotifyInterrupted =
        interaction.status === "interrupted" &&
        (!exists ||
          prev.voiceInteractions.find((v) => v.id === interaction.id)?.status !==
            "interrupted");

      const notif = shouldNotifyInterrupted
        ? createNotification({
            title: `Interrupted Call Saved`,
            message: `${interaction.customerName}'s call ended before confirmation with ${interaction.draftItems.length} draft item(s) saved for recovery.`,
            type: "info",
            module: "rasoi-voice",
          })
        : null;

      return {
        ...prev,
        voiceInteractions: nextList.slice(0, 30),
        notifications: notif
          ? [notif, ...prev.notifications].slice(0, 30)
          : prev.notifications,
      };
    });
  }, []);

  const logKitchenActivity = useCallback(
    (activity: Omit<KitchenActivity, "id" | "timestamp">) => {
      const entry: KitchenActivity = {
        ...activity,
        id: `ka-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        timestamp: new Date().toISOString(),
      };
      setState((prev) => ({
        ...prev,
        kitchenActivities: [entry, ...prev.kitchenActivities].slice(0, 50),
      }));
    },
    []
  );

  const updateRestaurantProfile = useCallback(
    (updates: Partial<RestaurantProfile>) => {
      setState((prev) => ({
        ...prev,
        restaurant: { ...prev.restaurant, ...updates },
      }));
    },
    []
  );

  const submitCustomerFeedback = useCallback(
    (input: SubmitFeedbackInput): ActionResult<CustomerFeedback> => {
      const current = stateRef.current;
      const targetOrder = current.orders.find((o) => o.id === input.orderId);
      if (!targetOrder) {
        return { ok: false, message: "Order not found for feedback." };
      }
      if (targetOrder.status !== "completed") {
        return {
          ok: false,
          message: `Feedback can only be submitted after Order #${targetOrder.orderNumber} is delivered/completed.`,
        };
      }
      if (
        input.overallRating < 1 ||
        input.overallRating > 5 ||
        input.voiceExperienceRating < 1 ||
        input.voiceExperienceRating > 5
      ) {
        return {
          ok: false,
          message: "Please select both an overall rating and a voice ordering rating (1 to 5 stars).",
        };
      }

      const nowIso = new Date().toISOString();
      const existing = current.feedbacks.find((f) => f.orderId === targetOrder.id);
      const entry: CustomerFeedback = {
        id: existing?.id ?? `fb-${targetOrder.orderNumber}-${Date.now().toString(36)}`,
        orderId: targetOrder.id,
        orderNumber: targetOrder.orderNumber,
        customerName: targetOrder.customerName,
        orderSource: targetOrder.source,
        language: targetOrder.language,
        overallRating: Math.round(input.overallRating),
        voiceExperienceRating: Math.round(input.voiceExperienceRating),
        tags: input.tags,
        comment: input.comment.trim(),
        submittedAt: nowIso,
      };

      const notif = createNotification({
        title: `Customer Feedback for #${targetOrder.orderNumber}`,
        message: `${targetOrder.customerName} rated ${entry.overallRating}/5 overall & ${entry.voiceExperienceRating}/5 for voice ordering.`,
        type: entry.overallRating >= 4 && entry.voiceExperienceRating >= 4 ? "success" : "info",
        module: "rasoi-intelligence",
      });

      setState((prev) => ({
        ...prev,
        feedbacks: existing
          ? prev.feedbacks.map((f) => (f.orderId === targetOrder.id ? entry : f))
          : [entry, ...prev.feedbacks],
        notifications: [notif, ...prev.notifications].slice(0, 30),
      }));

      return {
        ok: true,
        message: `Thank you! Feedback saved for Order #${targetOrder.orderNumber}.`,
        data: entry,
      };
    },
    []
  );

  const markNotificationRead = useCallback((id: string) => {
    setState((prev) => ({
      ...prev,
      notifications: prev.notifications.map((n) =>
        n.id === id ? { ...n, read: true } : n
      ),
    }));
  }, []);

  const markAllNotificationsRead = useCallback(() => {
    setState((prev) => ({
      ...prev,
      notifications: prev.notifications.map((n) => ({ ...n, read: true })),
    }));
  }, []);

  const openFeedbackModal = useCallback((order: Order) => {
    setFeedbackModalOrder(order);
  }, []);

  const closeFeedbackModal = useCallback(() => {
    setFeedbackModalOrder(null);
  }, []);

  const resetDemoData = useCallback(() => {
    processedSubmissionKeys.current.clear();
    const fresh = resetPersistedState();
    setState(fresh);
    setResumingVoiceId(null);
    setFeedbackModalOrder(null);
  }, []);

  return (
    <AppContext.Provider
      value={{
        state,
        activeModule,
        setActiveModule,
        resumingVoiceId,
        setResumingVoiceId,
        feedbackModalOrder,
        openFeedbackModal,
        closeFeedbackModal,
        geminiConfigured,
        lastSyncedAt,
        createOrder,
        updateOrderStatus,
        adjustInventoryStock,
        setMenuAvailability,
        addMenuItem,
        updateMenuItem,
        deleteMenuItem,
        upsertVoiceInteraction,
        logKitchenActivity,
        updateRestaurantProfile,
        submitCustomerFeedback,
        markNotificationRead,
        markAllNotificationsRead,
        resetDemoData,
      }}
    >
      {children}
    </AppContext.Provider>
  );
};

export function useAppStore(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) {
    throw new Error("useAppStore must be used inside AppProvider");
  }
  return ctx;
}
