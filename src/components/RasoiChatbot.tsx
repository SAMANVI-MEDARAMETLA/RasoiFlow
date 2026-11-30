import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Bot,
  Loader2,
  MessageSquare,
  Send,
  Trash2,
  X,
} from "lucide-react";
import { useAppStore } from "../store/appStore";
import { askRasoiChatbot, ChatbotMessage } from "../services/chatbotService";
import { AppModule } from "../types";

const MODULE_LABELS: Record<AppModule, string> = {
  overview: "Overview",
  "rasoi-voice": "Rasoi Voice",
  "rasoi-kitchen": "Rasoi Kitchen",
  "rasoi-menu": "Rasoi Menu",
  "rasoi-intelligence": "Rasoi Intelligence",
};

const QUICK_PROMPTS_BY_MODULE: Record<AppModule, string[]> = {
  overview: [
    "Which dish is selling the most?",
    "What are today's completed orders?",
    "Which items have low stock?",
    "How much revenue came from AI-generated orders?",
  ],
  "rasoi-voice": [
    "How many Chicken Biryani portions are available?",
    "What is the current preparation time?",
    "Which dishes are unavailable right now?",
    "Suggest add-ons for Chicken Biryani",
  ],
  "rasoi-kitchen": [
    "Which orders are currently pending or preparing?",
    "What is the current kitchen workload?",
    "How many Chicken Biryani portions are available?",
    "Help me format a kitchen voice command",
  ],
  "rasoi-menu": [
    "Which items have low stock?",
    "How many Chicken Biryani portions are available?",
    "Suggest replenishment quantities for low-stock dishes",
    "Which dish has the highest selling price?",
  ],
  "rasoi-intelligence": [
    "Which dish is selling the most?",
    "How much revenue came from AI-generated orders?",
    "What are today's completed orders?",
    "What are our top profitable dish combinations?",
  ],
};

export const RasoiChatbot: React.FC = () => {
  const { state, activeModule, geminiConfigured } = useAppStore();
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [messages, setMessages] = useState<ChatbotMessage[]>([
    {
      id: "chat-welcome",
      role: "model",
      text: `Hello! I'm the RasoiFlow AI Assistant for ${state.restaurant.name}. Ask me anything about live orders, kitchen workload, dish stock, or revenue analytics.`,
      timestamp: new Date().toISOString(),
      provider: geminiConfigured ? "gemini-4-hydrogen" : "local-grounded-fallback",
    },
  ]);

  const scrollEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open) {
      scrollEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [messages, open, loading]);

  const suggestions = useMemo(
    () => QUICK_PROMPTS_BY_MODULE[activeModule] || QUICK_PROMPTS_BY_MODULE.overview,
    [activeModule]
  );

  const handleSend = async (rawText?: string) => {
    const question = (rawText ?? input).trim();
    if (!question || loading) return;

    if (!rawText) setInput("");

    const userMsg: ChatbotMessage = {
      id: `u-${Date.now()}`,
      role: "user",
      text: question,
      timestamp: new Date().toISOString(),
    };

    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    setLoading(true);

    const result = await askRasoiChatbot({
      message: question,
      activeModule,
      history: nextHistory,
      state,
    });

    setLoading(false);

    const botMsg: ChatbotMessage = {
      id: `m-${Date.now()}`,
      role: "model",
      text: result.reply,
      timestamp: new Date().toISOString(),
      provider: result.provider,
    };
    setMessages((prev) => [...prev, botMsg]);
  };

  const handleClear = () => {
    setMessages([
      {
        id: `chat-welcome-${Date.now()}`,
        role: "model",
        text: `Cleared conversation. I'm synced with live ${MODULE_LABELS[activeModule]} data — what would you like to check?`,
        timestamp: new Date().toISOString(),
        provider: geminiConfigured ? "gemini-4-hydrogen" : "local-grounded-fallback",
      },
    ]);
  };

  return (
    <>
      {/* Floating Launcher Button */}
      {!open && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="fixed bottom-5 right-5 z-40 inline-flex items-center gap-2.5 rounded-full bg-[#F97316] px-4 py-3 text-sm font-semibold text-white shadow-xl transition-transform hover:scale-[1.02] hover:bg-orange-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-orange-400"
          aria-label="Open RasoiFlow AI Assistant"
        >
          <MessageSquare className="h-4 w-4" />
          <span>RasoiFlow Assistant</span>
        </button>
      )}

      {/* Chatbot Drawer */}
      {open && (
        <div
          className="fixed bottom-4 right-4 z-50 flex h-[540px] max-h-[82vh] w-[calc(100vw-2rem)] max-w-[400px] flex-col overflow-hidden rounded-xl border border-slate-700 bg-[#111827] shadow-2xl"
          role="dialog"
          aria-label="RasoiFlow AI Assistant"
        >
          {/* Header */}
          <div className="flex items-center justify-between border-b border-slate-800 bg-[#1E293B] px-4 py-3">
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#F97316]/15 text-[#F97316]">
                <Bot className="h-4 w-4" />
              </div>
              <div>
                <div className="text-sm font-semibold text-[#F8FAFC]">
                  RasoiFlow AI Assistant
                </div>
                <div className="text-[11px] text-[#94A3B8]">
                  Context: {MODULE_LABELS[activeModule]} ·{" "}
                  <span className={geminiConfigured ? "text-[#10B981]" : "text-amber-400"}>
                    {geminiConfigured ? "Gemini 4" : "Demo Fallback"}
                  </span>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={handleClear}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-200"
                title="Clear conversation"
                aria-label="Clear chat history"
              >
                <Trash2 className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
                aria-label="Close assistant"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Scrollable Thread */}
          <div className="flex-1 space-y-3 overflow-y-auto p-4">
            {messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex flex-col ${
                  msg.role === "user" ? "items-end" : "items-start"
                }`}
              >
                <div
                  className={`max-w-[88%] rounded-xl px-3.5 py-2.5 text-xs leading-relaxed ${
                    msg.role === "user"
                      ? "bg-[#F97316] text-white"
                      : "border border-slate-800 bg-[#1E293B] text-[#F8FAFC]"
                  }`}
                >
                  <p className="whitespace-pre-wrap">{msg.text}</p>
                </div>
                <span className="mt-1 px-1 text-[10px] text-[#94A3B8] tabular-nums">
                  {new Date(msg.timestamp).toLocaleTimeString("en-IN", {
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                  {msg.role === "model" && msg.provider
                    ? ` · ${
                        msg.provider === "gemini-4-hydrogen"
                          ? "Gemini 4"
                          : "Local State Engine"
                      }`
                    : ""}
                </span>
              </div>
            ))}

            {loading && (
              <div className="flex items-center gap-2 text-xs text-[#94A3B8]">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-[#F97316]" />
                <span>Checking live restaurant state...</span>
              </div>
            )}
            <div ref={scrollEndRef} />
          </div>

          {/* Context-Aware Suggestions */}
          <div className="border-t border-slate-800/80 bg-[#0F172A]/70 px-3 py-2">
            <div className="flex gap-1.5 overflow-x-auto pb-1">
              {suggestions.map((q) => (
                <button
                  key={q}
                  type="button"
                  disabled={loading}
                  onClick={() => handleSend(q)}
                  className="shrink-0 rounded-md border border-slate-700/80 bg-[#1E293B] px-2.5 py-1 text-[11px] text-slate-300 transition-colors hover:border-[#F97316] hover:text-white disabled:opacity-40"
                >
                  {q}
                </button>
              ))}
            </div>
          </div>

          {/* Input Form */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleSend();
            }}
            className="flex items-center gap-2 border-t border-slate-800 bg-[#1E293B] p-3"
          >
            <input
              type="text"
              value={input}
              disabled={loading}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask about stock, orders, revenue..."
              className="min-w-0 flex-1 rounded-lg border border-slate-700 bg-[#0F172A] px-3 py-2 text-xs text-[#F8FAFC] placeholder:text-slate-500 focus:border-[#F97316] focus:outline-none"
            />
            <button
              type="submit"
              disabled={loading || !input.trim()}
              className="rounded-lg bg-[#F97316] p-2 text-white transition-colors hover:bg-orange-600 disabled:opacity-40"
              aria-label="Send message to assistant"
            >
              <Send className="h-4 w-4" />
            </button>
          </form>
        </div>
      )}
    </>
  );
};
