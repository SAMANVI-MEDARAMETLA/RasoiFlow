import { AppState, Order } from "../../types";

/**
 * Backend-ready integration interface definitions for future production wiring.
 * Note: In this prototype environment, external providers are represented as typed
 * interfaces and simulated previews without claiming live external connections.
 */

export interface SupabaseRepositoryAdapter {
  readonly providerName: "Supabase";
  readonly configured: boolean;
  syncStateSnapshot(state: AppState): Promise<{ synced: boolean; reason?: string }>;
}

export interface VapiVoiceAgentAdapter {
  readonly providerName: "Vapi";
  readonly configured: boolean;
  startInboundSession(phone: string): Promise<{ sessionId: string; simulated: boolean }>;
}

export interface TelephonyProviderAdapter {
  readonly providerName: "Exotel / Twilio Telephony";
  readonly configured: boolean;
  answerCall(callerPhone: string): Promise<{ callSid: string; simulated: boolean }>;
}

export interface WhatsAppBusinessAdapter {
  readonly providerName: "WhatsApp Business API";
  readonly configured: boolean;
  sendOrderConfirmationPreview(order: Order): Promise<{ previewText: string; simulated: boolean }>;
}

export interface UpiPaymentGatewayAdapter {
  readonly providerName: "Razorpay / UPI Intent";
  readonly configured: boolean;
  createPaymentIntent(orderNumber: number, amountInr: number): Promise<{ upiUri: string; simulated: boolean }>;
}

export interface OpenAiFallbackAdapter {
  readonly providerName: "OpenAI";
  readonly configured: boolean;
}

export const integrationStatusRegistry = [
  { id: "gemini", label: "Gemini 4 Chatbot & Ordering", mode: "Server Proxy (/api/ai/*)" },
  { id: "gemini-live", label: "Gemini Live Voice (gemini-3.8-live)", mode: "WebSocket Bridge (/ws/live-voice)" },
  { id: "gemini-transcribe", label: "Gemini Audio Transcribe (gemini-3.5-transcribe)", mode: "Server Proxy (/api/ai/transcribe)" },
  { id: "supabase", label: "Supabase Adapter", mode: "Interface Ready (LocalStorage Active)" },
  { id: "whatsapp", label: "WhatsApp Business API", mode: "Simulated Preview" },
  { id: "upi", label: "UPI Payment Intent", mode: "Simulated Link Preview" },
  { id: "telephony", label: "Vapi / Telephony", mode: "Simulated Inbound Call" },
] as const;
