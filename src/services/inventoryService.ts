import { InventoryRecord, MenuItem, StockHealth } from "../types";

export function getStockHealth(
  item: MenuItem,
  inventoryRecord?: InventoryRecord
): StockHealth {
  const qty = inventoryRecord?.availableStock ?? 0;
  if (!item.isAvailable || qty <= 0) {
    return "out";
  }
  if (qty <= item.lowStockThreshold) {
    return "low";
  }
  return "healthy";
}

export interface LowStockAlertItem {
  menuItem: MenuItem;
  availableStock: number;
  health: StockHealth;
}

export function getInventoryAlerts(
  menuItems: MenuItem[],
  inventory: Record<string, InventoryRecord>
): LowStockAlertItem[] {
  return menuItems
    .map((menuItem) => {
      const availableStock = inventory[menuItem.id]?.availableStock ?? 0;
      const health = getStockHealth(menuItem, inventory[menuItem.id]);
      return { menuItem, availableStock, health };
    })
    .filter((entry) => entry.health === "low" || entry.health === "out")
    .sort((a, b) => a.availableStock - b.availableStock);
}
