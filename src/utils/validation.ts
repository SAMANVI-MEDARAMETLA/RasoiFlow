import { DraftOrderItem, InventoryRecord, MenuItem, OrderStatus } from "../types";

export interface StockValidationResult {
  valid: boolean;
  errors: string[];
}

export function validateOrderDraftAgainstInventory(
  items: DraftOrderItem[],
  menuItems: MenuItem[],
  inventory: Record<string, InventoryRecord>
): StockValidationResult {
  const errors: string[] = [];

  if (items.length === 0) {
    return { valid: false, errors: ["Order must contain at least one item."] };
  }

  const aggregated = new Map<string, number>();
  for (const item of items) {
    if (item.quantity <= 0 || !Number.isInteger(item.quantity)) {
      errors.push(`Invalid quantity for ${item.dishName}.`);
      continue;
    }
    aggregated.set(
      item.menuItemId,
      (aggregated.get(item.menuItemId) ?? 0) + item.quantity
    );
  }

  for (const [menuItemId, totalQty] of aggregated.entries()) {
    const dish = menuItems.find((m) => m.id === menuItemId);
    if (!dish) {
      errors.push(`Menu item (${menuItemId}) no longer exists.`);
      continue;
    }
    if (!dish.isAvailable) {
      errors.push(`${dish.name} is currently marked out of stock / unavailable.`);
      continue;
    }
    const stock = inventory[menuItemId]?.availableStock ?? 0;
    if (totalQty > stock) {
      errors.push(
        `Insufficient stock for ${dish.name}: requested ${totalQty} ${dish.unitType}, only ${stock} ${dish.unitType} available.`
      );
    }
  }

  return {
    valid: errors.length === 0,
    errors,
  };
}

export function isValidOrderTransition(
  current: OrderStatus,
  next: OrderStatus
): boolean {
  if (current === next) return false;
  if (current === "completed" || current === "cancelled") return false;
  const allowed: Record<OrderStatus, OrderStatus[]> = {
    pending: ["preparing", "ready", "completed", "cancelled"],
    preparing: ["ready", "completed", "cancelled"],
    ready: ["completed", "cancelled"],
    completed: [],
    cancelled: [],
  };
  return allowed[current].includes(next);
}
