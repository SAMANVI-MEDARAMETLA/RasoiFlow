import { DraftOrderItem, Order, RestaurantProfile } from "../types";
import { calculateOrderTotals, formatINR } from "../utils/calculations";

export function buildUpiLinkPreview(
  restaurant: RestaurantProfile,
  orderNumber: number,
  totalAmount: number
): string {
  const pa = encodeURIComponent(restaurant.upiId);
  const pn = encodeURIComponent(restaurant.name);
  const tn = encodeURIComponent(`Order ${orderNumber}`);
  return `upi://pay?pa=${pa}&pn=${pn}&am=${Math.round(totalAmount)}&cu=INR&tn=${tn}`;
}

export function buildSimulatedWhatsAppConfirmation(
  order: Order,
  restaurant: RestaurantProfile
): string {
  const itemLines = order.items
    .map(
      (i) =>
        `• ${i.quantity}x ${i.dishName} (${formatINR(i.quantity * i.unitPrice)})${
          i.customizations ? ` [${i.customizations}]` : ""
        }`
    )
    .join("\n");

  const statusLabel = order.status.charAt(0).toUpperCase() + order.status.slice(1);

  return [
    `*${restaurant.name}* — Order Confirmation (Simulated WhatsApp)`,
    `Order #${order.orderNumber} · Status: ${statusLabel}`,
    `Customer: ${order.customerName}`,
    "",
    itemLines,
    "",
    `Subtotal: ${formatINR(order.subtotal)}`,
    `GST (${restaurant.gstRatePercent}%): ${formatINR(order.taxAmount)}`,
    `*Total Payable: ${formatINR(order.totalAmount)}*`,
    `Estimated Preparation Time: ${order.estimatedPrepMinutes} mins`,
    "",
    `Simulated UPI Payment Link:`,
    order.upiLinkPreview,
    "",
    `_Note: Simulated WhatsApp Business API preview for prototype demonstration._`,
  ].join("\n");
}

export function buildInterruptedCallFollowUp(
  customerName: string,
  draftItems: DraftOrderItem[],
  restaurant: RestaurantProfile
): string {
  const totals = calculateOrderTotals(draftItems, restaurant.gstRatePercent);
  const summary =
    draftItems.length > 0
      ? draftItems.map((d) => `${d.quantity}x ${d.dishName}`).join(", ")
      : "your requested items";
  const upiPreview = `upi://pay?pa=${encodeURIComponent(restaurant.upiId)}&am=${totals.totalAmount}`;

  return [
    `Vanakkam ${customerName || "there"}!`,
    `Looks like our voice call with *${restaurant.name}* got disconnected before we confirmed your order.`,
    `Saved items: ${summary} (Estimated total: ${formatINR(totals.totalAmount)} incl. GST).`,
    `Reply CONFIRM to send this straight to our kitchen, or complete payment via simulated UPI preview: ${upiPreview}`,
    `(Simulated WhatsApp Follow-Up Preview)`,
  ].join("\n");
}
