import {
  DraftOrderItem,
  InventoryRecord,
  MenuItem,
  Order,
  OrderStatus,
  SupportedLanguage,
  TranscriptEntry,
} from "../types";
import { calculateOrderTotals, formatINR } from "../utils/calculations";

export interface VoiceOrderAction {
  type:
    | "add_item"
    | "remove_item"
    | "set_quantity"
    | "confirm_order"
    | "cancel_order"
    | "none";
  menuItemId?: string;
  quantity?: number;
  customizations?: string;
  isUpsell?: boolean;
}

export interface VoiceOrderAiResult {
  reply: string;
  detectedLanguage: SupportedLanguage;
  intent: string;
  actions: VoiceOrderAction[];
  upsellMenuItemId?: string;
  provider: "gemini" | "local-fallback";
}

export interface KitchenCommandAiResult {
  actionType:
    | "update_order_status"
    | "set_stock_out"
    | "set_stock_available"
    | "adjust_stock"
    | "ambiguous";
  orderNumber?: number;
  targetStatus?: OrderStatus;
  menuItemId?: string;
  stockDelta?: number;
  clarificationPrompt?: string;
  summary: string;
  provider: "gemini" | "local-fallback";
}

const NUMBER_WORDS: Record<string, number> = {
  a: 1,
  an: 1,
  one: 1,
  ek: 1,
  oru: 1,
  onnu: 1,
  ondru: 1,
  two: 2,
  do: 2,
  rendu: 2,
  irandu: 2,
  three: 3,
  teen: 3,
  moonu: 3,
  moondru: 3,
  four: 4,
  char: 4,
  chaar: 4,
  naalu: 4,
  nangu: 4,
  five: 5,
  paanch: 5,
  panch: 5,
  anju: 5,
  aindhu: 5,
  six: 6,
  cheh: 6,
  aaru: 6,
  seven: 7,
  saat: 7,
  ezhu: 7,
  eight: 8,
  aath: 8,
  ettu: 8,
  nine: 9,
  nau: 9,
  ombadhu: 9,
  ten: 10,
  das: 10,
  paththu: 10,
};

function findMatchingDishesInText(
  text: string,
  menuItems: MenuItem[]
): { item: MenuItem; index: number; matchedTerm: string }[] {
  const lower = text.toLowerCase();
  const found: { item: MenuItem; index: number; matchedTerm: string }[] = [];

  for (const item of menuItems) {
    const terms = [item.name.toLowerCase(), ...item.aliases.map((a) => a.toLowerCase())];
    let bestIdx = -1;
    let bestTerm = "";
    for (const term of terms) {
      const idx = lower.indexOf(term);
      if (idx !== -1 && (bestIdx === -1 || term.length > bestTerm.length)) {
        bestIdx = idx;
        bestTerm = term;
      }
    }
    if (bestIdx !== -1) {
      found.push({ item, index: bestIdx, matchedTerm: bestTerm });
    }
  }

  return found.sort((a, b) => a.index - b.index);
}

function extractQuantityBeforeIndex(text: string, matchIndex: number): number {
  const prefix = text.slice(Math.max(0, matchIndex - 22), matchIndex).toLowerCase().trim();
  const tokens = prefix.split(/\s+/);
  const last = tokens[tokens.length - 1] ?? "";
  const secondLast = tokens[tokens.length - 2] ?? "";

  if (/^\d+$/.test(last)) {
    return Math.max(1, Math.min(50, parseInt(last, 10)));
  }
  if (NUMBER_WORDS[last] !== undefined) {
    return NUMBER_WORDS[last];
  }
  if (/^\d+$/.test(secondLast)) {
    return Math.max(1, Math.min(50, parseInt(secondLast, 10)));
  }
  if (NUMBER_WORDS[secondLast] !== undefined) {
    return NUMBER_WORDS[secondLast];
  }
  return 1;
}

function findAvailableAlternative(
  unavailableItem: MenuItem,
  menuItems: MenuItem[],
  inventory: Record<string, InventoryRecord>
): MenuItem | undefined {
  const sameCategory = menuItems.find(
    (m) =>
      m.id !== unavailableItem.id &&
      m.category === unavailableItem.category &&
      m.isAvailable &&
      (inventory[m.id]?.availableStock ?? 0) > 0
  );
  if (sameCategory) return sameCategory;
  return menuItems.find(
    (m) =>
      m.id !== unavailableItem.id &&
      m.isAvailable &&
      (inventory[m.id]?.availableStock ?? 0) > 0
  );
}

function findUpsellCandidate(
  draftMenuIds: Set<string>,
  menuItems: MenuItem[],
  inventory: Record<string, InventoryRecord>
): MenuItem | undefined {
  for (const id of draftMenuIds) {
    const dish = menuItems.find((m) => m.id === id);
    if (!dish) continue;
    for (const pairId of dish.upsellPairIds) {
      if (draftMenuIds.has(pairId)) continue;
      const pair = menuItems.find((m) => m.id === pairId);
      if (pair && pair.isAvailable && (inventory[pair.id]?.availableStock ?? 0) > 0) {
        return pair;
      }
    }
  }
  return menuItems.find(
    (m) =>
      !draftMenuIds.has(m.id) &&
      (m.category === "Beverages" || m.category === "Sides") &&
      m.isAvailable &&
      (inventory[m.id]?.availableStock ?? 0) > 0
  );
}

function formatLocalizedReply(
  language: SupportedLanguage,
  english: string,
  hindi: string,
  hinglish: string,
  tamil: string,
  tanglish: string
): string {
  switch (language) {
    case "Hindi":
      return hindi;
    case "Hinglish":
      return hinglish;
    case "Tamil":
      return tamil;
    case "Tanglish":
      return tanglish;
    default:
      return english;
  }
}

export function runLocalVoiceOrderFallback(params: {
  utterance: string;
  language: SupportedLanguage;
  menuItems: MenuItem[];
  inventory: Record<string, InventoryRecord>;
  currentDraftItems: DraftOrderItem[];
  lastUpsellMenuItemId?: string;
  estimatedPrepMinutes: number;
  gstRatePercent: number;
}): VoiceOrderAiResult {
  const {
    utterance,
    language,
    menuItems,
    inventory,
    currentDraftItems,
    lastUpsellMenuItemId,
    estimatedPrepMinutes,
    gstRatePercent,
  } = params;

  const lower = utterance.toLowerCase().trim();
  const actions: VoiceOrderAction[] = [];

  const isCancel =
    /\b(cancel|drop|never mind|chhod do|venaam|vendam)\b/.test(lower) &&
    !/\b(remove)\b/.test(lower);
  if (isCancel) {
    return {
      reply: formatLocalizedReply(
        language,
        "No problem, I have cancelled this draft order. Call us anytime!",
        "कोई बात नहीं, मैंने यह ऑर्डर रद्द कर दिया है।",
        "Koi baat nahi, maine yeh draft order cancel kar diya hai.",
        "பரவாயில்லை, இந்த ஆர்டரை ரத்து செய்துவிட்டேன்.",
        "Paravala, indha draft order cancel pannitten."
      ),
      detectedLanguage: language,
      intent: "cancel_order",
      actions: [{ type: "cancel_order" }],
      provider: "local-fallback",
    };
  }

  const isRemove = /\b(remove|delete|hatao|hatado|eduthudunga|venam)\b/.test(lower);
  const matches = findMatchingDishesInText(utterance, menuItems);

  if (isRemove && matches.length > 0) {
    const target = matches[0].item;
    actions.push({ type: "remove_item", menuItemId: target.id });
    return {
      reply: formatLocalizedReply(
        language,
        `Sure, I've removed ${target.name} from your order. Anything else you'd like?`,
        `जी, मैंने ${target.name} आपके ऑर्डर से हटा दिया है। और कुछ चाहिए?`,
        `Sure, maine ${target.name} aapke order se hata diya hai. Aur kuch add karna hai?`,
        `சரி, ${target.name} உங்கள் ஆர்டரிலிருந்து நீக்கப்பட்டது. வேறு ஏதாவது வேண்டுமா?`,
        `Seri, ${target.name} order-la irundhu remove pannitten. Vera edhavadhu venuma?`
      ),
      detectedLanguage: language,
      intent: "modify_order",
      actions,
      provider: "local-fallback",
    };
  }

  const isConfirmPhrase =
    /\b(confirm|place order|go ahead|book it|finalize|proceed|done|kar do|kardo|pannunga|pannungo|sari|ok confirm)\b/.test(
      lower
    ) && matches.length === 0;

  // Check if user is accepting a previously suggested upsell without naming a dish
  const isAffirmative =
    /^(yes|yeah|yep|sure|ok|okay|haan|ha|ji|aama|aamam|seri|please|add it|yes please)\b/.test(
      lower
    );

  if (isAffirmative && lastUpsellMenuItemId && matches.length === 0) {
    const upsellItem = menuItems.find((m) => m.id === lastUpsellMenuItemId);
    const qty = extractQuantityBeforeIndex(utterance, utterance.length) || 1;
    if (
      upsellItem &&
      upsellItem.isAvailable &&
      (inventory[upsellItem.id]?.availableStock ?? 0) >= qty
    ) {
      const updatedDraft = [...currentDraftItems];
      const existing = updatedDraft.find((d) => d.menuItemId === upsellItem.id);
      if (existing) {
        existing.quantity += qty;
      } else {
        updatedDraft.push({
          menuItemId: upsellItem.id,
          dishName: upsellItem.name,
          quantity: qty,
          unitPrice: upsellItem.sellingPrice,
          costPrice: upsellItem.costPrice,
          unitType: upsellItem.unitType,
          isUpsell: true,
        });
      }
      const totals = calculateOrderTotals(updatedDraft, gstRatePercent);
      return {
        reply: formatLocalizedReply(
          language,
          `Added ${qty} ${upsellItem.name}. Your order total is ${formatINR(totals.totalAmount)} including GST, and estimated preparation time is ${estimatedPrepMinutes} minutes. Shall I confirm?`,
          `${qty} ${upsellItem.name} जोड़ दिया है। आपका कुल बिल ${formatINR(totals.totalAmount)} है और तैयारी में ${estimatedPrepMinutes} मिनट लगेंगे। क्या मैं ऑर्डर कन्फर्म कर दूं?`,
          `${qty} ${upsellItem.name} add kar diya hai. Aapka total ${formatINR(totals.totalAmount)} hai aur prep time ${estimatedPrepMinutes} minutes hai. Confirm kar doon?`,
          `${qty} ${upsellItem.name} சேர்க்கப்பட்டது. மொத்த தொகை ${formatINR(totals.totalAmount)}, தயாரிப்பு நேரம் ${estimatedPrepMinutes} நிமிடங்கள். உறுதிப்படுத்தவா?`,
          `${qty} ${upsellItem.name} add pannitten. Total ${formatINR(totals.totalAmount)}, prep time ${estimatedPrepMinutes} mins aagum. Confirm pannalama?`
        ),
        detectedLanguage: language,
        intent: "accept_upsell",
        actions: [
          {
            type: "add_item",
            menuItemId: upsellItem.id,
            quantity: qty,
            isUpsell: true,
          },
        ],
        provider: "local-fallback",
      };
    }
  }

  if (isConfirmPhrase || (isAffirmative && !lastUpsellMenuItemId)) {
    if (currentDraftItems.length === 0) {
      return {
        reply: formatLocalizedReply(
          language,
          "Your order cart is still empty. Which dishes would you like to order today?",
          "आपकी टोकरी अभी खाली है। आप क्या ऑर्डर करना चाहेंगे?",
          "Abhi tak koi item add nahi hua hai. Aap kya order karna chahenge?",
          "உங்கள் ஆர்டரில் இன்னும் உணவுகள் சேர்க்கப்படவில்லை. என்ன ஆர்டர் செய்யலாம்?",
          "Order-la innum ethuvum add aagala. Enna dish venum nu sollunga?"
        ),
        detectedLanguage: language,
        intent: "other",
        actions: [],
        provider: "local-fallback",
      };
    }

    const totals = calculateOrderTotals(currentDraftItems, gstRatePercent);
    return {
      reply: formatLocalizedReply(
        language,
        `Your order for ${formatINR(totals.totalAmount)} is confirmed and sent to the kitchen! Estimated preparation time is ${estimatedPrepMinutes} minutes.`,
        `आपका ${formatINR(totals.totalAmount)} का ऑर्डर कन्फर्म हो गया है और किचन में भेज दिया गया है। तैयारी का समय ${estimatedPrepMinutes} मिनट है।`,
        `Aapka ${formatINR(totals.totalAmount)} ka order confirm ho gaya hai aur kitchen mein bhej diya hai! ${estimatedPrepMinutes} minutes mein ready hoga.`,
        `உங்கள் ${formatINR(totals.totalAmount)} ஆர்டர் உறுதி செய்யப்பட்டு சமையலறைக்கு அனுப்பப்பட்டது! ${estimatedPrepMinutes} நிமிடங்களில் தயாராகும்.`,
        `Unga ${formatINR(totals.totalAmount)} order confirm aayiduchu, kitchen-ku anuppitten! ${estimatedPrepMinutes} mins-la ready aagum.`
      ),
      detectedLanguage: language,
      intent: "confirm_order",
      actions: [{ type: "confirm_order" }],
      provider: "local-fallback",
    };
  }

  if (matches.length > 0) {
    const addedLabels: string[] = [];
    const rejectedMessages: string[] = [];
    const simulatedDraft = currentDraftItems.map((d) => ({ ...d }));

    for (const match of matches) {
      const qty = extractQuantityBeforeIndex(utterance, match.index);
      const item = match.item;
      const currentInCart =
        simulatedDraft.find((d) => d.menuItemId === item.id)?.quantity ?? 0;
      const available = inventory[item.id]?.availableStock ?? 0;

      if (!item.isAvailable || available <= 0) {
        const alt = findAvailableAlternative(item, menuItems, inventory);
        rejectedMessages.push(
          alt
            ? `${item.name} is currently out of stock, would you like ${alt.name} (${formatINR(alt.sellingPrice)}) instead?`
            : `${item.name} is currently out of stock.`
        );
        continue;
      }

      if (currentInCart + qty > available) {
        const remaining = Math.max(0, available - currentInCart);
        rejectedMessages.push(
          remaining > 0
            ? `Only ${remaining} more ${item.unitType} of ${item.name} are left in stock.`
            : `${item.name} has only ${available} ${item.unitType} available, already in your order.`
        );
        continue;
      }

      const isUpsell =
        lastUpsellMenuItemId === item.id ||
        ((item.category === "Beverages" || item.category === "Sides") &&
          currentDraftItems.length > 0);

      actions.push({
        type: "add_item",
        menuItemId: item.id,
        quantity: qty,
        isUpsell,
      });

      const existing = simulatedDraft.find((d) => d.menuItemId === item.id);
      if (existing) {
        existing.quantity += qty;
      } else {
        simulatedDraft.push({
          menuItemId: item.id,
          dishName: item.name,
          quantity: qty,
          unitPrice: item.sellingPrice,
          costPrice: item.costPrice,
          unitType: item.unitType,
          isUpsell,
        });
      }
      addedLabels.push(`${qty} ${item.name}`);
    }

    if (addedLabels.length === 0 && rejectedMessages.length > 0) {
      return {
        reply: rejectedMessages.join(" "),
        detectedLanguage: language,
        intent: "order_items",
        actions: [],
        provider: "local-fallback",
      };
    }

    const draftIds = new Set(simulatedDraft.map((d) => d.menuItemId));
    const upsell = findUpsellCandidate(draftIds, menuItems, inventory);
    const totals = calculateOrderTotals(simulatedDraft, gstRatePercent);

    let reply = "";
    if (addedLabels.length > 0) {
      const joined = addedLabels.join(" and ");
      if (upsell) {
        reply = formatLocalizedReply(
          language,
          `Sure! Added ${joined}. Would you like to add a ${upsell.name} (${formatINR(upsell.sellingPrice)}) with your order?`,
          `जी बिल्कुल! ${joined} जोड़ दिया है। क्या आप इसके साथ ${upsell.name} (${formatINR(upsell.sellingPrice)}) भी लेना चाहेंगे?`,
          `Bilkul! ${joined} add kar diya hai. Kya aap saath mein ${upsell.name} (${formatINR(upsell.sellingPrice)}) lena chahenge?`,
          `நிச்சயமாக! ${joined} சேர்க்கப்பட்டது. இதனுடன் ${upsell.name} (${formatINR(upsell.sellingPrice)}) சேர்க்கலாமா?`,
          `Seri! ${joined} add pannitten. Idhukooda ${upsell.name} (${formatINR(upsell.sellingPrice)}) onnu add pannalama?`
        );
      } else {
        reply = formatLocalizedReply(
          language,
          `Sure! Added ${joined}. Your order total is ${formatINR(totals.totalAmount)} and estimated prep time is ${estimatedPrepMinutes} minutes. Shall I confirm?`,
          `जी! ${joined} जोड़ दिया है। कुल राशि ${formatINR(totals.totalAmount)} है और ${estimatedPrepMinutes} मिनट लगेंगे। क्या ऑर्डर कन्फर्म कर दें?`,
          `Done! ${joined} add ho gaya. Total ${formatINR(totals.totalAmount)} hai aur ${estimatedPrepMinutes} mins lagenge. Confirm kar doon?`,
          `சேர்க்கப்பட்டது: ${joined}. மொத்த தொகை ${formatINR(totals.totalAmount)}, நேரம் ${estimatedPrepMinutes} நிமிடங்கள். உறுதிப்படுத்தவா?`,
          `${joined} add pannitten. Total ${formatINR(totals.totalAmount)}, ${estimatedPrepMinutes} mins-la ready aagum. Confirm pannalama?`
        );
      }
      if (rejectedMessages.length > 0) {
        reply = `${reply} Note: ${rejectedMessages.join(" ")}`;
      }
    }

    return {
      reply,
      detectedLanguage: language,
      intent: "order_items",
      actions,
      upsellMenuItemId: upsell?.id,
      provider: "local-fallback",
    };
  }

  // Greeting or menu inquiry
  const availableNames = menuItems
    .filter((m) => m.isAvailable && (inventory[m.id]?.availableStock ?? 0) > 0)
    .slice(0, 4)
    .map((m) => `${m.name} (${formatINR(m.sellingPrice)})`)
    .join(", ");

  return {
    reply: formatLocalizedReply(
      language,
      `Welcome to Madras Spice Kitchen! Today's popular available items include ${availableNames}. What would you like to order?`,
      `मद्रास स्पाइस किचन में आपका स्वागत है! आज हमारे पास ${availableNames} उपलब्ध हैं। आप क्या ऑर्डर करना चाहेंगे?`,
      `Madras Spice Kitchen mein swagat hai! Aaj ${availableNames} available hain. Aap kya order karenge?`,
      `மெட்ராஸ் ஸ்பைஸ் கிச்சனுக்கு வரவேற்கிறோம்! இன்று ${availableNames} தயாராக உள்ளன. என்ன ஆர்டர் செய்யலாம்?`,
      `Madras Spice Kitchen-ku varaverkirom! Inniku ${availableNames} ellam ready-a irukku. Enna order pannalam?`
    ),
    detectedLanguage: language,
    intent: "ask_menu",
    actions: [],
    provider: "local-fallback",
  };
}

export async function processVoiceOrderTurn(params: {
  utterance: string;
  language: SupportedLanguage;
  customerName: string;
  customerPreferences?: string;
  menuItems: MenuItem[];
  inventory: Record<string, InventoryRecord>;
  currentDraftItems: DraftOrderItem[];
  activePendingOrders: number;
  estimatedPrepMinutes: number;
  gstRatePercent: number;
  transcriptHistory: TranscriptEntry[];
  lastUpsellMenuItemId?: string;
}): Promise<VoiceOrderAiResult> {
  const menuSnapshot = params.menuItems.map((m) => ({
    menuItemId: m.id,
    name: m.name,
    category: m.category,
    priceINR: m.sellingPrice,
    unitType: m.unitType,
    isAvailable: m.isAvailable,
    availableStock: params.inventory[m.id]?.availableStock ?? 0,
  }));

  try {
    const resp = await fetch("/api/ai/voice-order", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        utterance: params.utterance,
        language: params.language,
        customerName: params.customerName,
        customerPreferences: params.customerPreferences,
        menuSnapshot,
        currentDraftItems: params.currentDraftItems,
        activePendingOrders: params.activePendingOrders,
        estimatedPrepMinutes: params.estimatedPrepMinutes,
        transcriptHistory: params.transcriptHistory,
      }),
    });

    if (resp.ok) {
      const json = await resp.json();
      if (json?.data?.reply) {
        return {
          reply: json.data.reply,
          detectedLanguage:
            (json.data.detectedLanguage as SupportedLanguage) || params.language,
          intent: json.data.intent || "other",
          actions: Array.isArray(json.data.actions) ? json.data.actions : [],
          upsellMenuItemId: json.data.upsellMenuItemId,
          provider: "gemini",
        };
      }
    }
  } catch {
    // Fall through cleanly to local multilingual engine
  }

  return runLocalVoiceOrderFallback({
    utterance: params.utterance,
    language: params.language,
    menuItems: params.menuItems,
    inventory: params.inventory,
    currentDraftItems: params.currentDraftItems,
    lastUpsellMenuItemId: params.lastUpsellMenuItemId,
    estimatedPrepMinutes: params.estimatedPrepMinutes,
    gstRatePercent: params.gstRatePercent,
  });
}

export function runLocalKitchenCommandParser(params: {
  commandText: string;
  orders: Order[];
  menuItems: MenuItem[];
}): KitchenCommandAiResult {
  const { commandText, menuItems } = params;
  const lower = commandText.toLowerCase().trim();

  // 1. Stock adjustment: "Added 20 portions of Chicken Biryani" or "Remove 5 Chicken Biryani"
  const stockAddMatch = lower.match(
    /(?:add|added|restock|restocked|increase|plus)\s+(\d+)/
  );
  const stockSubMatch = lower.match(
    /(?:remove|removed|deduct|deducted|decrease|minus|reduce)\s+(\d+)/
  );
  const matchedDishes = findMatchingDishesInText(commandText, menuItems);

  if (stockAddMatch || stockSubMatch) {
    if (matchedDishes.length === 0) {
      return {
        actionType: "ambiguous",
        clarificationPrompt:
          "Which dish should I adjust the stock for? Please specify the dish name (for example: 'Added 20 portions of Chicken Biryani').",
        summary: "Clarification needed: dish name missing for stock update.",
        provider: "local-fallback",
      };
    }
    if (matchedDishes.length > 1) {
      return {
        actionType: "ambiguous",
        clarificationPrompt: `Multiple dishes detected (${matchedDishes
          .map((d) => d.item.name)
          .join(", ")}). Please adjust one dish at a time.`,
        summary: "Clarification needed: multiple dishes mentioned.",
        provider: "local-fallback",
      };
    }
    const targetDish = matchedDishes[0].item;
    const qty = parseInt((stockAddMatch || stockSubMatch)![1], 10);
    const delta = stockAddMatch ? qty : -qty;
    return {
      actionType: "adjust_stock",
      menuItemId: targetDish.id,
      stockDelta: delta,
      summary: `${delta >= 0 ? "Increase" : "Decrease"} ${targetDish.name} stock by ${Math.abs(delta)} ${targetDish.unitType}`,
      provider: "local-fallback",
    };
  }

  // 2. Availability toggle: "Chicken Biryani out of stock" / "Paneer Tikka is available again"
  const isOutOfStock = /\b(out of stock|unavailable|finished|over|sold out|stop)\b/.test(
    lower
  );
  const isAvailableAgain = /\b(available again|back in stock|available|restored|resume|enable)\b/.test(
    lower
  );

  if (isOutOfStock || isAvailableAgain) {
    if (matchedDishes.length === 0) {
      return {
        actionType: "ambiguous",
        clarificationPrompt:
          "Which menu item is changing availability? Please include the exact dish name.",
        summary: "Clarification needed: dish name missing for availability update.",
        provider: "local-fallback",
      };
    }
    const targetDish = matchedDishes[0].item;
    return {
      actionType: isOutOfStock ? "set_stock_out" : "set_stock_available",
      menuItemId: targetDish.id,
      summary: isOutOfStock
        ? `Mark ${targetDish.name} out of stock`
        : `Mark ${targetDish.name} available again`,
      provider: "local-fallback",
    };
  }

  // 3. Order status command: "Order 102 ready", "Start preparing order 105", "Complete order 103"
  const orderNumMatch = lower.match(/(?:order\s*#?\s*|#)(\d{2,5})/);
  let targetStatus: OrderStatus | undefined;
  if (/\b(preparing|prepare|start|accept|cooking)\b/.test(lower)) {
    targetStatus = "preparing";
  } else if (/\b(ready|pickup|packed)\b/.test(lower)) {
    targetStatus = "ready";
  } else if (/\b(complete|completed|delivered|served|handover|done)\b/.test(lower)) {
    targetStatus = "completed";
  } else if (/\b(cancel|cancelled)\b/.test(lower)) {
    targetStatus = "cancelled";
  }

  if (targetStatus || orderNumMatch) {
    if (!orderNumMatch) {
      return {
        actionType: "ambiguous",
        clarificationPrompt:
          "Which order number should I update? Please specify the order number (for example: 'Order 102 ready').",
        summary: "Clarification needed: order number missing.",
        provider: "local-fallback",
      };
    }
    if (!targetStatus) {
      return {
        actionType: "ambiguous",
        clarificationPrompt: `What status should I set for Order #${orderNumMatch[1]}? Say 'preparing', 'ready', 'completed', or 'cancelled'.`,
        summary: `Clarification needed: status missing for Order #${orderNumMatch[1]}.`,
        provider: "local-fallback",
      };
    }
    return {
      actionType: "update_order_status",
      orderNumber: parseInt(orderNumMatch[1], 10),
      targetStatus,
      summary: `Update Order #${orderNumMatch[1]} to ${targetStatus}`,
      provider: "local-fallback",
    };
  }

  return {
    actionType: "ambiguous",
    clarificationPrompt:
      "I couldn't match a clear kitchen action. Try 'Order 102 ready', 'Start preparing order 105', 'Chicken Biryani out of stock', or 'Added 20 portions of Chicken Biryani'.",
    summary: "Command not recognized; requested clarification.",
    provider: "local-fallback",
  };
}

export async function processKitchenVoiceCommand(params: {
  commandText: string;
  orders: Order[];
  menuItems: MenuItem[];
}): Promise<KitchenCommandAiResult> {
  try {
    const resp = await fetch("/api/ai/kitchen-command", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        commandText: params.commandText,
        ordersSnapshot: params.orders
          .filter((o) => o.status !== "completed" && o.status !== "cancelled")
          .map((o) => ({
            orderNumber: o.orderNumber,
            status: o.status,
            customerName: o.customerName,
          })),
        menuSnapshot: params.menuItems.map((m) => ({
          menuItemId: m.id,
          name: m.name,
          unitType: m.unitType,
          isAvailable: m.isAvailable,
        })),
      }),
    });

    if (resp.ok) {
      const json = await resp.json();
      if (json?.data?.actionType) {
        return {
          ...json.data,
          provider: "gemini",
        };
      }
    }
  } catch {
    // Fall through cleanly to deterministic local parser
  }

  return runLocalKitchenCommandParser(params);
}
