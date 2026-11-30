import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChefHat,
  Clock,
  HelpCircle,
  Loader2,
  Mic,
  Send,
  Square,
  Star,
  X,
  XCircle,
} from "lucide-react";
import { useAppStore } from "../../store/appStore";
import { Order, OrderStatus } from "../../types";
import {
  KitchenCommandAiResult,
  processKitchenVoiceCommand,
} from "../../services/aiService";
import {
  AudioRecorderController,
  isAudioRecordingSupported,
  startKitchenAudioRecording,
} from "../../services/audioTranscriptionService";
import {
  getSpeechCapabilities,
  SpeechRecognitionInstance,
  startSpeechRecognition,
} from "../../services/speechService";
import {
  formatINR,
  formatTimeAgo,
  getElapsedMinutes,
} from "../../utils/calculations";

const SAMPLE_KITCHEN_COMMANDS = [
  "Order 102 ready.",
  "Start preparing order 105.",
  "Chicken Biryani out of stock.",
  "Added 20 portions of Chicken Biryani.",
  "Paneer Tikka is available again.",
];

interface PendingConfirmationState {
  commandText: string;
  parsed: KitchenCommandAiResult;
  transcriptProvider: string;
}

export const RasoiKitchenPage: React.FC = () => {
  const {
    state,
    updateOrderStatus,
    adjustInventoryStock,
    setMenuAvailability,
    logKitchenActivity,
    openFeedbackModal,
    geminiConfigured,
  } = useAppStore();

  const [commandInput, setCommandInput] = useState("");
  const [commandProcessing, setCommandProcessing] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [isRecordingAudio, setIsRecordingAudio] = useState(false);
  const [recordingLevel, setRecordingLevel] = useState(0);
  const [confirmBeforeExecute, setConfirmBeforeExecute] = useState(true);
  const [lastTranscriptText, setLastTranscriptText] = useState<string | null>(
    null
  );
  const [pendingConfirm, setPendingConfirm] =
    useState<PendingConfirmationState | null>(null);

  const [copilotNotice, setCopilotNotice] = useState<{
    tone: "success" | "clarification" | "error";
    text: string;
  } | null>(null);

  const [isListeningFallback, setIsListeningFallback] = useState(false);
  const [micPermissionState, setMicPermissionState] = useState<string>(
    "Ready (Record Gemini Transcribe or type)"
  );
  const [showHistory, setShowHistory] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const recorderRef = useRef<AudioRecorderController | null>(null);
  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  // Prevents duplicate command execution within rapid succession
  const lastExecutedFingerprintRef = useRef<{ key: string; at: number } | null>(
    null
  );

  const speechCaps = useMemo(() => getSpeechCapabilities(), []);
  const recordingSupported = useMemo(() => isAudioRecordingSupported(), []);

  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 10_000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    return () => {
      recorderRef.current?.cancel();
      recognitionRef.current?.stop();
    };
  }, []);

  const columns: {
    status: "pending" | "preparing" | "ready";
    title: string;
    accentClass: string;
  }[] = [
    { status: "pending", title: "Pending", accentClass: "text-amber-400" },
    { status: "preparing", title: "Preparing", accentClass: "text-[#F97316]" },
    { status: "ready", title: "Ready", accentClass: "text-[#10B981]" },
  ];

  const archivedOrders = useMemo(
    () =>
      state.orders.filter(
        (o) => o.status === "completed" || o.status === "cancelled"
      ),
    [state.orders]
  );

  const applyStructuredKitchenCommand = (
    cmd: string,
    parsed: KitchenCommandAiResult
  ) => {
    const fingerprint = `${parsed.actionType}:${parsed.orderNumber || ""}:${
      parsed.targetStatus || ""
    }:${parsed.menuItemId || ""}:${parsed.stockDelta || ""}`;
    const now = Date.now();

    if (
      lastExecutedFingerprintRef.current &&
      lastExecutedFingerprintRef.current.key === fingerprint &&
      now - lastExecutedFingerprintRef.current.at < 4000
    ) {
      setCopilotNotice({
        tone: "clarification",
        text: `Duplicate command "${cmd}" prevented — this exact action was already applied moments ago.`,
      });
      return;
    }

    if (parsed.actionType === "ambiguous") {
      const prompt =
        parsed.clarificationPrompt ||
        "Command was ambiguous. Please specify an order number or dish name.";
      logKitchenActivity({
        commandText: cmd,
        actionType: "clarification",
        actionDescription: prompt,
        status: "clarification",
        actor: "voice-copilot",
      });
      setCopilotNotice({ tone: "clarification", text: prompt });
      return;
    }

    if (
      parsed.actionType === "update_order_status" &&
      parsed.orderNumber &&
      parsed.targetStatus
    ) {
      const targetOrder = state.orders.find(
        (o) => o.orderNumber === parsed.orderNumber
      );
      if (!targetOrder) {
        const msg = `Order #${parsed.orderNumber} was not found.`;
        logKitchenActivity({
          commandText: cmd,
          actionType: "error",
          actionDescription: msg,
          status: "failed",
          actor: "voice-copilot",
        });
        setCopilotNotice({ tone: "error", text: msg });
        return;
      }

      const res = updateOrderStatus(
        targetOrder.id,
        parsed.targetStatus,
        "voice-copilot",
        cmd
      );
      if (res.ok) {
        lastExecutedFingerprintRef.current = { key: fingerprint, at: now };
      } else {
        logKitchenActivity({
          commandText: cmd,
          actionType: "error",
          actionDescription: res.message,
          orderId: targetOrder.id,
          status: "failed",
          actor: "voice-copilot",
        });
      }
      setCopilotNotice({
        tone: res.ok ? "success" : "error",
        text: res.message,
      });
      return;
    }

    if (parsed.actionType === "set_stock_out" && parsed.menuItemId) {
      const res = setMenuAvailability(
        parsed.menuItemId,
        false,
        "voice-copilot",
        cmd
      );
      if (res.ok) lastExecutedFingerprintRef.current = { key: fingerprint, at: now };
      setCopilotNotice({
        tone: res.ok ? "success" : "error",
        text: res.message,
      });
      return;
    }

    if (parsed.actionType === "set_stock_available" && parsed.menuItemId) {
      const res = setMenuAvailability(
        parsed.menuItemId,
        true,
        "voice-copilot",
        cmd
      );
      if (res.ok) {
        lastExecutedFingerprintRef.current = { key: fingerprint, at: now };
      } else {
        logKitchenActivity({
          commandText: cmd,
          actionType: "error",
          actionDescription: res.message,
          menuItemId: parsed.menuItemId,
          status: "failed",
          actor: "voice-copilot",
        });
      }
      setCopilotNotice({
        tone: res.ok ? "success" : "error",
        text: res.message,
      });
      return;
    }

    if (
      parsed.actionType === "adjust_stock" &&
      parsed.menuItemId &&
      typeof parsed.stockDelta === "number"
    ) {
      const res = adjustInventoryStock(
        parsed.menuItemId,
        parsed.stockDelta,
        "voice-copilot",
        cmd
      );
      if (res.ok) {
        lastExecutedFingerprintRef.current = { key: fingerprint, at: now };
      } else {
        logKitchenActivity({
          commandText: cmd,
          actionType: "error",
          actionDescription: res.message,
          menuItemId: parsed.menuItemId,
          status: "failed",
          actor: "voice-copilot",
        });
      }
      setCopilotNotice({
        tone: res.ok ? "success" : "error",
        text: res.message,
      });
      return;
    }

    setCopilotNotice({
      tone: "clarification",
      text: "Could not map command. Try specifying the order number or dish name.",
    });
  };

  const handleInterpretAndRun = async (
    rawCmd?: string,
    opts?: { fromVoice?: boolean; providerLabel?: string }
  ) => {
    const cmd = (rawCmd ?? commandInput).trim();
    if (!cmd || commandProcessing) return;

    if (!rawCmd) setCommandInput("");
    setCommandProcessing(true);
    setCopilotNotice(null);
    setPendingConfirm(null);

    const parsed = await processKitchenVoiceCommand({
      commandText: cmd,
      orders: state.orders,
      menuItems: state.menuItems,
    });

    setCommandProcessing(false);

    if (parsed.actionType === "ambiguous") {
      applyStructuredKitchenCommand(cmd, parsed);
      return;
    }

    const isDestructive =
      parsed.actionType === "update_order_status" &&
      parsed.targetStatus === "cancelled";

    if ((opts?.fromVoice && confirmBeforeExecute) || isDestructive) {
      setPendingConfirm({
        commandText: cmd,
        parsed,
        transcriptProvider: opts?.providerLabel || "Voice Command",
      });
      return;
    }

    applyStructuredKitchenCommand(cmd, parsed);
  };

  const handleRecordVoiceCommand = async () => {
    if (isRecordingAudio && recorderRef.current) {
      setIsRecordingAudio(false);
      setTranscribing(true);
      setMicPermissionState("Transcribing with Gemini 3.5 Transcribe...");
      const dishContext = state.menuItems.map((m) => m.name).join(", ");
      const res = await recorderRef.current.stopAndTranscribe(dishContext);
      recorderRef.current = null;
      setTranscribing(false);

      if (res.error || !res.transcript) {
        setMicPermissionState(res.error || "No speech detected — try again or type");
        setCopilotNotice({
          tone: "error",
          text:
            res.error ||
            "Could not transcribe audio. Try speaking clearly or using text input.",
        });
        return;
      }

      setMicPermissionState("Transcribed via gemini-3.5-transcribe");
      setLastTranscriptText(res.transcript);
      setCommandInput(res.transcript);
      await handleInterpretAndRun(res.transcript, {
        fromVoice: true,
        providerLabel: "gemini-3.5-transcribe",
      });
      return;
    }

    // If Gemini API is not configured, use Browser Web Speech API fallback
    if (!geminiConfigured || !recordingSupported) {
      if (isListeningFallback && recognitionRef.current) {
        recognitionRef.current.stop();
        setIsListeningFallback(false);
        setMicPermissionState("Stopped");
        return;
      }
      if (!speechCaps.recognitionSupported) {
        setMicPermissionState(
          "Speech recognition unavailable — type kitchen command below"
        );
        return;
      }
      setMicPermissionState("Listening (Browser Speech Fallback)...");
      setIsListeningFallback(true);
      recognitionRef.current = startSpeechRecognition({
        language: "English",
        onResult: (text, isFinal) => {
          setCommandInput(text);
          if (isFinal) {
            setIsListeningFallback(false);
            setMicPermissionState("Captured via Browser Speech Fallback");
            setLastTranscriptText(text);
            void handleInterpretAndRun(text, {
              fromVoice: true,
              providerLabel: "Browser Speech Fallback",
            });
          }
        },
        onError: (err) => {
          setIsListeningFallback(false);
          setMicPermissionState(
            err === "not-allowed"
              ? "Microphone permission denied — use text input"
              : `Mic unavailable (${err})`
          );
        },
        onEnd: () => {
          setIsListeningFallback(false);
        },
      });
      return;
    }

    // Start Gemini Audio Recording
    try {
      setCopilotNotice(null);
      const controller = await startKitchenAudioRecording((lvl) => {
        setRecordingLevel(lvl);
      });
      recorderRef.current = controller;
      setIsRecordingAudio(true);
      setMicPermissionState("Recording audio... click Stop & Transcribe");
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Microphone permission denied";
      setMicPermissionState(`Mic error (${msg}) — use text input`);
      setCopilotNotice({
        tone: "error",
        text: `Microphone access failed (${msg}). You can still run commands via text input.`,
      });
    }
  };

  const renderOrderCard = (order: Order) => {
    const elapsed = getElapsedMinutes(order.createdAt, nowMs);
    const isDelayed = elapsed > order.estimatedPrepMinutes;
    const createdFormatted = new Date(order.createdAt).toLocaleTimeString(
      "en-IN",
      { hour: "2-digit", minute: "2-digit" }
    );

    const handleAction = (next: OrderStatus) => {
      updateOrderStatus(order.id, next, "manual-kds");
    };

    return (
      <div
        key={order.id}
        className={`rounded-xl border p-4 transition-colors ${
          isDelayed
            ? "border-red-500/60 bg-[#1E293B]"
            : "border-slate-800 bg-[#1E293B]"
        }`}
      >
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="flex items-center gap-2">
              <span className="font-mono text-lg font-bold tabular-nums text-[#F8FAFC]">
                #{order.orderNumber}
              </span>
              <span className="text-xs text-[#94A3B8]">
                ·{" "}
                {order.source === "ai-voice"
                  ? "AI Voice"
                  : order.source === "recovered-voice"
                  ? "Recovered Call"
                  : "Manual POS"}
              </span>
            </div>
            <div className="mt-0.5 text-sm font-semibold text-slate-200">
              {order.customerName}
            </div>
          </div>

          <div className="text-right">
            <div
              className={`inline-flex items-center gap-1 font-mono text-xs font-semibold tabular-nums ${
                isDelayed ? "text-red-400" : "text-slate-300"
              }`}
            >
              <Clock className="h-3.5 w-3.5" />
              {elapsed}m / {order.estimatedPrepMinutes}m
            </div>
            <div className="mt-0.5 font-mono text-[11px] text-[#94A3B8] tabular-nums">
              Placed {createdFormatted}
            </div>
          </div>
        </div>

        {isDelayed && (
          <div className="mt-2.5 flex items-center gap-1.5 text-xs font-medium text-red-400">
            <AlertCircle className="h-3.5 w-3.5 shrink-0" />
            <span>
              Delayed ({elapsed - order.estimatedPrepMinutes}m past ETA)
            </span>
          </div>
        )}

        <div className="mt-3 space-y-1.5 border-y border-slate-800 py-3">
          {order.items.map((item) => (
            <div
              key={item.id}
              className="flex items-start justify-between gap-2 text-sm"
            >
              <div>
                <span className="font-mono font-bold tabular-nums text-[#F97316]">
                  {item.quantity}×
                </span>{" "}
                <span className="font-medium text-[#F8FAFC]">
                  {item.dishName}
                </span>
                {item.customizations && (
                  <div className="text-xs text-[#94A3B8]">
                    Note: {item.customizations}
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>

        {order.specialInstructions && (
          <div className="mt-2.5 text-xs text-amber-300">
            Instructions: {order.specialInstructions}
          </div>
        )}

        <div className="mt-3 flex items-center justify-between text-xs text-[#94A3B8]">
          <span>
            Status:{" "}
            <strong className="capitalize text-slate-200">{order.status}</strong>
          </span>
          <span className="font-mono tabular-nums text-slate-200">
            {formatINR(order.totalAmount)}
          </span>
        </div>

        <div className="mt-3 flex flex-wrap gap-2">
          {order.status === "pending" && (
            <button
              type="button"
              onClick={() => handleAction("preparing")}
              className="flex-1 rounded-lg bg-[#F97316] px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-orange-600 whitespace-nowrap"
            >
              Accept & Start Preparing
            </button>
          )}
          {order.status === "preparing" && (
            <button
              type="button"
              onClick={() => handleAction("ready")}
              className="flex-1 rounded-lg bg-sky-500 px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-sky-600 whitespace-nowrap"
            >
              Mark as Ready
            </button>
          )}
          {order.status === "ready" && (
            <button
              type="button"
              onClick={() => handleAction("completed")}
              className="flex-1 rounded-lg bg-[#10B981] px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-emerald-600 whitespace-nowrap"
            >
              Complete Order
            </button>
          )}
          <button
            type="button"
            onClick={() => handleAction("cancelled")}
            className="rounded-lg border border-slate-700 px-3 py-2 text-xs font-medium text-slate-300 transition-colors hover:border-red-500/50 hover:bg-red-500/10 hover:text-red-300 whitespace-nowrap"
          >
            Cancel
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="mx-auto max-w-[1360px] space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-[#F8FAFC]">
            Rasoi Kitchen — Kitchen Display System
          </h1>
          <p className="mt-1 text-sm text-[#94A3B8]">
            Gemini Audio Transcription Voice Co-Pilot & real-time Kanban ticket management
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowHistory((v) => !v)}
          className="rounded-lg border border-slate-700 bg-[#1E293B] px-3.5 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800 whitespace-nowrap"
        >
          {showHistory
            ? "Hide Completed & Cancelled"
            : `View Completed / Cancelled (${archivedOrders.length})`}
        </button>
      </div>

      {/* Kitchen Voice Co-Pilot Bar */}
      <div className="rounded-xl border border-slate-800 bg-[#1E293B] p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2.5">
            <ChefHat className="h-5 w-5 text-[#F97316]" />
            <div>
              <h2 className="text-base font-semibold text-[#F8FAFC]">
                Kitchen Voice Co-Pilot
              </h2>
              <p className="text-xs text-[#94A3B8]">
                Mic →{" "}
                <span className="text-slate-200">
                  {geminiConfigured
                    ? "Gemini Audio Transcription (gemini-3.5-transcribe)"
                    : "Browser Speech Fallback"}
                </span>{" "}
                → Validated Action ·{" "}
                <span className="text-slate-300">{micPermissionState}</span>
              </p>
            </div>
          </div>

          <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-300">
            <input
              type="checkbox"
              checked={confirmBeforeExecute}
              onChange={(e) => setConfirmBeforeExecute(e.target.checked)}
              className="h-3.5 w-3.5 accent-[#F97316]"
            />
            Confirm spoken commands before executing
          </label>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleInterpretAndRun();
          }}
          className="mt-4 flex flex-col gap-2.5 sm:flex-row"
        >
          <div className="flex flex-1 items-center gap-2">
            <button
              type="button"
              disabled={transcribing || commandProcessing}
              onClick={handleRecordVoiceCommand}
              className={`inline-flex items-center gap-2 rounded-lg border px-3 py-2.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                isRecordingAudio || isListeningFallback
                  ? "border-red-500 bg-red-500/15 text-red-300"
                  : "border-slate-700 bg-[#0F172A] text-slate-200 hover:border-[#F97316]"
              }`}
              title="Speak a kitchen command"
              aria-label="Record kitchen voice command"
            >
              {transcribing ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin text-[#F97316]" />
                  Transcribing...
                </>
              ) : isRecordingAudio ? (
                <>
                  <Square className="h-3.5 w-3.5 fill-current" />
                  Stop & Transcribe
                </>
              ) : isListeningFallback ? (
                <>
                  <Square className="h-3.5 w-3.5 fill-current" />
                  Listening...
                </>
              ) : (
                <>
                  <Mic className="h-4 w-4 text-[#F97316]" />
                  {geminiConfigured ? "Speak Command" : "Mic (Fallback)"}
                </>
              )}
            </button>

            <input
              type="text"
              value={commandInput}
              onChange={(e) => setCommandInput(e.target.value)}
              placeholder='Try: "Order 102 ready." or "Added 20 portions of Chicken Biryani."'
              className="min-w-0 flex-1 rounded-lg border border-slate-700 bg-[#0F172A] px-3.5 py-2.5 text-sm text-[#F8FAFC] placeholder:text-slate-500 focus:border-[#F97316] focus:outline-none"
            />
          </div>

          <button
            type="submit"
            disabled={commandProcessing || transcribing || !commandInput.trim()}
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#F97316] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-orange-600 disabled:opacity-45 whitespace-nowrap"
          >
            <Send className="h-4 w-4" />
            {commandProcessing ? "Interpreting..." : "Run Command"}
          </button>
        </form>

        {/* Live Recording Waveform Bar */}
        {isRecordingAudio && (
          <div className="mt-3 flex items-center gap-3 rounded-lg border border-red-500/30 bg-[#0F172A] px-4 py-2.5">
            <span className="text-xs font-medium text-red-300">
              Capturing audio for gemini-3.5-transcribe
            </span>
            <div className="flex flex-1 items-center gap-1">
              {Array.from({ length: 18 }).map((_, i) => {
                const h = Math.max(
                  4,
                  Math.round(recordingLevel * 24 * (((i % 5) + 2) / 6))
                );
                return (
                  <span
                    key={i}
                    style={{ height: `${h}px` }}
                    className="w-1 rounded-full bg-[#F97316] transition-all duration-75"
                  />
                );
              })}
            </div>
          </div>
        )}

        {/* Transcribed Preview */}
        {lastTranscriptText && !pendingConfirm && (
          <div className="mt-3 text-xs text-[#94A3B8]">
            Last Transcribed Speech:{" "}
            <span className="font-medium text-slate-200">
              “{lastTranscriptText}”
            </span>
          </div>
        )}

        {/* Confirmation Prompt for Spoken / Destructive Commands */}
        {pendingConfirm && (
          <div className="mt-4 flex flex-col gap-3 rounded-lg border border-[#F97316]/50 bg-[#0F172A] p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-1 text-xs">
              <div className="font-semibold text-[#F8FAFC]">
                Confirm Interpreted Voice Command ({pendingConfirm.transcriptProvider})
              </div>
              <div className="text-[#94A3B8]">
                Recognized Text:{" "}
                <span className="text-slate-200">
                  “{pendingConfirm.commandText}”
                </span>
              </div>
              <div className="text-emerald-300">
                Proposed Action: {pendingConfirm.parsed.summary}
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setPendingConfirm(null)}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-300 hover:bg-slate-800"
              >
                <X className="h-3.5 w-3.5" />
                Discard
              </button>
              <button
                type="button"
                onClick={() => {
                  const p = pendingConfirm;
                  setPendingConfirm(null);
                  applyStructuredKitchenCommand(p.commandText, p.parsed);
                }}
                className="inline-flex items-center gap-1 rounded-lg bg-[#10B981] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-600"
              >
                <Check className="h-3.5 w-3.5" />
                Confirm & Execute
              </button>
            </div>
          </div>
        )}

        {/* Quick Sample Commands */}
        <div className="mt-3 flex flex-wrap gap-2">
          {SAMPLE_KITCHEN_COMMANDS.map((cmd) => (
            <button
              key={cmd}
              type="button"
              disabled={commandProcessing || transcribing}
              onClick={() => void handleInterpretAndRun(cmd)}
              className="rounded-md border border-slate-700/80 bg-[#0F172A] px-2.5 py-1 text-xs text-slate-300 transition-colors hover:border-[#F97316] hover:text-white"
            >
              “{cmd}”
            </button>
          ))}
        </div>

        {copilotNotice && (
          <div
            className={`mt-4 flex items-center gap-2.5 rounded-lg border px-3.5 py-2.5 text-xs ${
              copilotNotice.tone === "success"
                ? "border-[#10B981]/40 bg-[#10B981]/10 text-emerald-300"
                : copilotNotice.tone === "clarification"
                ? "border-amber-500/40 bg-amber-500/10 text-amber-300"
                : "border-red-500/40 bg-red-500/10 text-red-300"
            }`}
          >
            {copilotNotice.tone === "success" ? (
              <CheckCircle2 className="h-4 w-4 shrink-0" />
            ) : copilotNotice.tone === "clarification" ? (
              <HelpCircle className="h-4 w-4 shrink-0" />
            ) : (
              <XCircle className="h-4 w-4 shrink-0" />
            )}
            <span>{copilotNotice.text}</span>
          </div>
        )}
      </div>

      {/* 3-Column KDS Kanban Board */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        {columns.map((col) => {
          const colOrders = state.orders
            .filter((o) => o.status === col.status)
            .sort(
              (a, b) =>
                new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
            );

          return (
            <div
              key={col.status}
              className="flex flex-col rounded-xl border border-slate-800 bg-[#111827]/90 p-4"
            >
              <div className="mb-4 flex items-center justify-between border-b border-slate-800 pb-3">
                <h3 className={`text-base font-bold ${col.accentClass}`}>
                  {col.title}
                </h3>
                <span className="font-mono text-sm font-semibold tabular-nums text-[#94A3B8]">
                  {colOrders.length}
                </span>
              </div>

              {colOrders.length === 0 ? (
                <div className="rounded-lg border border-dashed border-slate-800 py-10 text-center text-xs text-[#94A3B8]">
                  No {col.title.toLowerCase()} orders.
                </div>
              ) : (
                <div className="space-y-3">{colOrders.map(renderOrderCard)}</div>
              )}
            </div>
          );
        })}
      </div>

      {/* Optional Completed / Cancelled Drawer */}
      {showHistory && (
        <div className="rounded-xl border border-slate-800 bg-[#1E293B] p-5">
          <h2 className="text-base font-semibold text-[#F8FAFC]">
            Completed & Cancelled Orders ({archivedOrders.length})
          </h2>
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-800 text-[#94A3B8]">
                  <th className="pb-2.5 font-medium">Order</th>
                  <th className="pb-2.5 font-medium">Customer</th>
                  <th className="pb-2.5 font-medium">Items</th>
                  <th className="pb-2.5 font-medium">Status</th>
                  <th className="pb-2.5 text-right font-medium">Total</th>
                  <th className="pb-2.5 text-right font-medium">Updated</th>
                  <th className="pb-2.5 text-right font-medium">Feedback</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {archivedOrders.map((ord) => {
                  const fb = state.feedbacks.find((f) => f.orderId === ord.id);
                  return (
                    <tr key={ord.id}>
                      <td className="py-2.5 font-mono font-semibold text-[#F8FAFC] tabular-nums">
                        #{ord.orderNumber}
                      </td>
                      <td className="py-2.5 text-slate-200">{ord.customerName}</td>
                      <td className="py-2.5 text-[#94A3B8]">
                        {ord.items.map((i) => `${i.quantity}x ${i.dishName}`).join(", ")}
                      </td>
                      <td className="py-2.5">
                        <span
                          className={`font-medium capitalize ${
                            ord.status === "completed"
                              ? "text-[#10B981]"
                              : "text-red-400"
                          }`}
                        >
                          {ord.status}
                          {ord.stockRestored ? " (Stock Restored)" : ""}
                        </span>
                      </td>
                      <td className="py-2.5 text-right font-mono tabular-nums text-[#F8FAFC]">
                        {formatINR(ord.totalAmount)}
                      </td>
                      <td className="py-2.5 text-right font-mono text-[#94A3B8] tabular-nums">
                        {formatTimeAgo(ord.updatedAt)}
                      </td>
                      <td className="py-2.5 text-right">
                        {ord.status === "completed" ? (
                          <button
                            type="button"
                            onClick={() => openFeedbackModal(ord)}
                            className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-[#0F172A] px-2.5 py-1 text-[11px] font-medium text-slate-200 transition-colors hover:border-[#F97316] hover:text-[#F97316] whitespace-nowrap"
                          >
                            <Star
                              className={`h-3 w-3 ${
                                fb
                                  ? "fill-[#F97316] text-[#F97316]"
                                  : "text-slate-400"
                              }`}
                            />
                            {fb ? `${fb.overallRating}/5` : "Rate Delivery"}
                          </button>
                        ) : (
                          <span className="text-[#94A3B8]">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Kitchen Voice & KDS Activity Log */}
      <div className="rounded-xl border border-slate-800 bg-[#1E293B] p-5">
        <h2 className="text-base font-semibold text-[#F8FAFC]">
          Voice & Kitchen Activity Log
        </h2>
        <p className="mt-0.5 text-xs text-[#94A3B8]">
          Timestamped audit trail of every kitchen voice command and manual ticket transition.
        </p>

        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-800 text-[#94A3B8]">
                <th className="pb-2.5 font-medium">Time</th>
                <th className="pb-2.5 font-medium">Recognized Command / Trigger</th>
                <th className="pb-2.5 font-medium">Action Performed</th>
                <th className="pb-2.5 font-medium">Source</th>
                <th className="pb-2.5 font-medium">Outcome</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {state.kitchenActivities.slice(0, 12).map((act) => (
                <tr key={act.id} className="hover:bg-slate-800/30">
                  <td className="py-2.5 font-mono text-[#94A3B8] tabular-nums whitespace-nowrap">
                    {new Date(act.timestamp).toLocaleTimeString("en-IN", {
                      hour: "2-digit",
                      minute: "2-digit",
                      second: "2-digit",
                    })}
                  </td>
                  <td className="py-2.5 font-medium text-[#F8FAFC]">
                    “{act.commandText}”
                  </td>
                  <td className="py-2.5 text-slate-300">
                    {act.actionDescription}
                  </td>
                  <td className="py-2.5 text-[#94A3B8] whitespace-nowrap">
                    {act.actor === "voice-copilot" ? "Voice Co-Pilot" : "Manual KDS"}
                  </td>
                  <td className="py-2.5 whitespace-nowrap">
                    <span
                      className={`font-semibold capitalize ${
                        act.status === "success"
                          ? "text-[#10B981]"
                          : act.status === "clarification"
                          ? "text-amber-400"
                          : "text-red-400"
                      }`}
                    >
                      {act.status}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
