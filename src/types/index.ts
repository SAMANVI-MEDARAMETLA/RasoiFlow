export type AppModule =
  | "overview"
  | "rasoi-voice"
  | "rasoi-kitchen"
  | "rasoi-menu"
  | "rasoi-intelligence";

export type SupportedLanguage =
  | "English"
  | "Hindi"
  | "Hinglish"
  | "Tamil"
  | "Tanglish";

export type MenuCategory =
  | "Biryani"
  | "Starters"
  | "Breads"
  | "Desserts"
  | "Beverages"
  | "Sides";

export type SellableUnitType = "Portions" | "Pieces" | "Glasses" | "Bottles";

export type OrderStatus =
  | "pending"
  | "preparing"
  | "ready"
  | "completed"
  | "cancelled";

export type OrderSource = "ai-voice" | "manual" | "recovered-voice";

export type StockHealth = "healthy" | "low" | "out";

export interface MenuItem {
  id: string;
  name: string;
  category: MenuCategory;
  sellingPrice: number;
  costPrice: number;
  unitType: SellableUnitType;
  isAvailable: boolean;
  lowStockThreshold: number;
  aliases: string[];
  upsellPairIds: string[];
  description?: string;
}

export interface InventoryRecord {
  menuItemId: string;
  availableStock: number;
  reservedStock: number;
  lastUpdated: string;
}

export interface Customer {
  id: string;
  name: string;
  phone: string;
  preferredLanguage: SupportedLanguage;
  previousOrdersCount: number;
  frequentDishIds: string[];
  preferences: string;
  lastOrderDate: string;
}

export interface OrderItem {
  id: string;
  menuItemId: string;
  dishName: string;
  quantity: number;
  unitPrice: number;
  costPrice: number;
  unitType: SellableUnitType;
  customizations?: string;
  isUpsell?: boolean;
}

export interface Order {
  id: string;
  orderNumber: number;
  customerId?: string;
  customerName: string;
  customerPhone: string;
  source: OrderSource;
  language: SupportedLanguage;
  items: OrderItem[];
  subtotal: number;
  taxAmount: number;
  totalAmount: number;
  status: OrderStatus;
  createdAt: string;
  updatedAt: string;
  completedAt?: string;
  estimatedPrepMinutes: number;
  specialInstructions?: string;
  stockDeducted: boolean;
  stockRestored: boolean;
  wasRecoveredCall: boolean;
  paymentStatus: "pending-upi" | "paid-upi" | "paid-cash";
  upiLinkPreview: string;
}

export interface KitchenActivity {
  id: string;
  timestamp: string;
  commandText: string;
  actionType:
    | "order-status"
    | "stock-adjustment"
    | "availability-toggle"
    | "clarification"
    | "error";
  actionDescription: string;
  orderId?: string;
  menuItemId?: string;
  status: "success" | "failed" | "clarification";
  actor: "voice-copilot" | "manual-kds";
}

export interface TranscriptEntry {
  id: string;
  speaker: "customer" | "agent" | "system";
  text: string;
  timestamp: string;
  language: SupportedLanguage;
  provider?: "gemini" | "local-fallback";
}

export interface DraftOrderItem {
  menuItemId: string;
  dishName: string;
  quantity: number;
  unitPrice: number;
  costPrice: number;
  unitType: SellableUnitType;
  customizations?: string;
  isUpsell?: boolean;
}

export interface VoiceInteraction {
  id: string;
  customerId?: string;
  customerName: string;
  customerPhone: string;
  language: SupportedLanguage;
  startedAt: string;
  endedAt?: string;
  durationSeconds: number;
  status: "active" | "completed" | "interrupted" | "resumed";
  transcript: TranscriptEntry[];
  draftItems: DraftOrderItem[];
  specialInstructions?: string;
  convertedOrderId?: string;
  followUpWhatsAppPreview?: string;
}

export interface BusinessTransaction {
  id: string;
  orderId: string;
  orderNumber: number;
  amount: number;
  subtotal: number;
  taxAmount: number;
  upsellRevenue: number;
  source: OrderSource;
  isAiGenerated: boolean;
  isEligibleForCommission: boolean;
  status: "completed" | "cancelled";
  timestamp: string;
}

export interface AppNotification {
  id: string;
  title: string;
  message: string;
  type: "info" | "success" | "warning" | "error";
  module: AppModule;
  timestamp: string;
  read: boolean;
}

export interface CustomerFeedback {
  id: string;
  orderId: string;
  orderNumber: number;
  customerName: string;
  orderSource: OrderSource;
  language: SupportedLanguage;
  overallRating: number;
  voiceExperienceRating: number;
  tags: string[];
  comment: string;
  submittedAt: string;
}

export interface RestaurantProfile {
  name: string;
  outletLocation: string;
  cuisineType: string;
  phone: string;
  ownerName: string;
  ownerRole: string;
  gstRatePercent: number;
  commissionRatePercent: number;
  upiId: string;
  autoSpeakResponses: boolean;
}

export interface AppState {
  version: number;
  restaurant: RestaurantProfile;
  menuItems: MenuItem[];
  inventory: Record<string, InventoryRecord>;
  customers: Customer[];
  orders: Order[];
  nextOrderNumber: number;
  kitchenActivities: KitchenActivity[];
  voiceInteractions: VoiceInteraction[];
  transactions: BusinessTransaction[];
  notifications: AppNotification[];
  feedbacks: CustomerFeedback[];
}
