import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  Copy,
  Loader2,
  MessageSquare,
  Mic,
  MicOff,
  PhoneCall,
  PhoneForwarded,
  PhoneOff,
  Plus,
  Radio,
  Send,
  Trash2,
  UserCheck,
  Volume2,
} from "lucide-react";
import { useAppStore } from "../../store/appStore";
import {
  DraftOrderItem,
  Order,
  SupportedLanguage,
  TranscriptEntry,
  VoiceInteraction,
} from "../../types";
import {
  calculateEstimatedPrepTime,
  calculateOrderTotals,
  formatDuration,
  formatINR,
  formatTimeAgo,
} from "../../utils/calculations";
import { processVoiceOrderTurn } from "../../services/aiService";
import {
  getSpeechCapabilities,
  speakText,
  SpeechRecognitionInstance,
  startSpeechRecognition,
  stopSpeaking,
} from "../../services/speechService";
import {
  buildInterruptedCallFollowUp,
  buildSimulatedWhatsAppConfirmation,
} from "../../services/orderService";
import {
  GeminiLiveVoiceClient,
  LiveToolCall,
} from "../../services/geminiLiveService";

const LANGUAGES: SupportedLanguage[] = [
  "English",
  "Tanglish",
  "Tamil",
  "Hinglish",
  "Hindi",
];

const SAMPLE_UTTERANCES: Record<SupportedLanguage, string[]> = {
  English: [
    "I want two Chicken Biryanis and one Paneer Tikka",
    "Yes, add one Coke",
    "Confirm my order",
  ],
  Tanglish: [
    "Rendu Chicken Biryani, oru Paneer Tikka podunga",
    "Aama, oru Fresh Lime Soda add pannunga",
    "Sari confirm pannunga",
  ],
  Tamil: [
    "இரண்டு சிக்கன் பிரியாணி மற்றும் ஒரு பன்னீர் டிக்கா வேண்டும்",
    "ஆம், ஒரு கோக் சேர்க்கவும்",
    "ஆர்டரை உறுதிப்படுத்தவும்",
  ],
  Hinglish: [
    "Do Chicken Biryani aur ek Paneer Tikka chahiye",
    "Haan, ek Coke add kar do",
    "Order confirm kar do",
  ],
  Hindi: [
    "दो चिकन बिरयानी और एक पनीर टिक्का चाहिए",
    "हाँ, एक कोक जोड़ दें",
    "ऑर्डर कन्फर्म कर दें",
  ],
};

export const RasoiVoicePage: React.FC = () => {
  const {
    state,
    resumingVoiceId,
    setResumingVoiceId,
    createOrder,
    upsertVoiceInteraction,
    setActiveModule,
    geminiConfigured,
  } = useAppStore();

  const [voiceMode, setVoiceMode] = useState<"live" | "fallback">("live");
  const [selectedCustomerId, setSelectedCustomerId] = useState<string>("cust-priya");
  const [callerName, setCallerName] = useState<string>("Priya Venkat");
  const [callerPhone, setCallerPhone] = useState<string>("+91 98401 22319");
  const [language, setLanguage] = useState<SupportedLanguage>("Tanglish");

  const [callActive, setCallActive] = useState<boolean>(false);
  const [liveConnected, setLiveConnected] = useState<boolean>(false);
  const [liveConnecting, setLiveConnecting] = useState<boolean>(false);
  const [micMuted, setMicMuted] = useState<boolean>(false);
  const [liveAudioLevel, setLiveAudioLevel] = useState<number>(0);
  const [aiSpeaking, setAiSpeaking] = useState<boolean>(false);
  const [interimUserText, setInterimUserText] = useState<string>("");
  const [interimAgentText, setInterimAgentText] = useState<string>("");

  const [isResumedSession, setIsResumedSession] = useState<boolean>(false);
  const [activeVoiceId, setActiveVoiceId] = useState<string | null>(null);
  const [callStartedAt, setCallStartedAt] = useState<string | null>(null);
  const [durationSeconds, setDurationSeconds] = useState<number>(0);

  const [transcript, setTranscript] = useState<TranscriptEntry[]>([]);
  const [draftItems, setDraftItems] = useState<DraftOrderItem[]>([]);
  const [specialInstructions, setSpecialInstructions] = useState<string>("");
  const [lastUpsellId, setLastUpsellId] = useState<string | undefined>(undefined);

  const [inputText, setInputText] = useState<string>("");
  const [aiProcessing, setAiProcessing] = useState<boolean>(false);
  const [confirming, setConfirming] = useState<boolean>(false);
  const [feedbackError, setFeedbackError] = useState<string | null>(null);
  const [liveStatusNote, setLiveStatusNote] = useState<string | null>(null);
  const [confirmedOrder, setConfirmedOrder] = useState<Order | null>(null);
  const [copiedWhatsApp, setCopiedWhatsApp] = useState<boolean>(false);

  const [isListening, setIsListening] = useState<boolean>(false);
  const [micStatus, setMicStatus] = useState<string>("Ready");

  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const liveClientRef = useRef<GeminiLiveVoiceClient | null>(null);
  const submissionKeyRef = useRef<string>("");

  // Fresh refs for Live API async callbacks (prevents stale React closures)
  const stateRef = useRef(state);
  stateRef.current = state;
  const draftItemsRef = useRef(draftItems);
  draftItemsRef.current = draftItems;
  const transcriptRef = useRef(transcript);
  transcriptRef.current = transcript;
  const interimUserRef = useRef("");
  const interimAgentRef = useRef("");
  const activeVoiceIdRef = useRef<string | null>(activeVoiceId);
  activeVoiceIdRef.current = activeVoiceId;

  const speechCaps = useMemo(() => getSpeechCapabilities(), []);

  const recognizedCustomer = useMemo(
    () => state.customers.find((c) => c.id === selectedCustomerId) || null,
    [state.customers, selectedCustomerId]
  );

  const activePendingCount = useMemo(
    () => state.orders.filter((o) => o.status === "pending").length,
    [state.orders]
  );

  const estimatedPrepMinutes = useMemo(
    () => calculateEstimatedPrepTime(state.orders),
    [state.orders]
  );

  const totals = useMemo(
    () => calculateOrderTotals(draftItems, state.restaurant.gstRatePercent),
    [draftItems, state.restaurant.gstRatePercent]
  );

  const interruptedCalls = useMemo(
    () => state.voiceInteractions.filter((v) => v.status === "interrupted"),
    [state.voiceInteractions]
  );

  const whatsappPreviewText = useMemo(() => {
    if (!confirmedOrder) return "";
    return buildSimulatedWhatsAppConfirmation(confirmedOrder, state.restaurant);
  }, [confirmedOrder, state.restaurant]);

  useEffect(() => {
    if (!callActive) return;
    const timer = setInterval(() => {
      setDurationSeconds((s) => s + 1);
    }, 1000);
    return () => clearInterval(timer);
  }, [callActive]);

  useEffect(() => {
    return () => {
      liveClientRef.current?.disconnect();
      recognitionRef.current?.stop();
      stopSpeaking();
    };
  }, []);

  useEffect(() => {
    if (!resumingVoiceId) return;
    const found = state.voiceInteractions.find((v) => v.id === resumingVoiceId);
    if (found) {
      resumeInterruptedInteraction(found);
    }
    setResumingVoiceId(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resumingVoiceId]);

  const handleSelectProfile = (custId: string) => {
    if (callActive) return;
    setSelectedCustomerId(custId);
    if (custId === "unknown") {
      setCallerName("Unknown Caller");
      setCallerPhone("+91 98111 45092");
      setLanguage("English");
      return;
    }
    const cust = state.customers.find((c) => c.id === custId);
    if (cust) {
      setCallerName(cust.name);
      setCallerPhone(cust.phone);
      setLanguage(cust.preferredLanguage);
    }
  };

  const buildGreeting = (name: string, lang: SupportedLanguage, known: boolean) => {
    const first = name.split(" ")[0] || "there";
    switch (lang) {
      case "Tamil":
        return known
          ? `வணக்கம் ${first}! மெட்ராஸ் ஸ்பைஸ் கிச்சனுக்கு மீண்டும் வரவேற்கிறோம். இன்று என்ன ஆர்டர் செய்யலாம்?`
          : `வணக்கம்! மெட்ராஸ் ஸ்பைஸ் கிச்சன் பேசுகிறேன். இன்று என்ன ஆர்டர் செய்ய விரும்புகிறீர்கள்?`;
      case "Tanglish":
        return known
          ? `Vanakkam ${first}! Madras Spice Kitchen pesuren. Inniku unga usual order-a illa vera edhavadhu venuma?`
          : `Vanakkam! Madras Spice Kitchen pesuren. Enna order pannalam?`;
      case "Hindi":
        return known
          ? `नमस्ते ${first}! मद्रास स्पाइस किचन में फिर से स्वागत है। आज क्या ऑर्डर करना चाहेंगे?`
          : `नमस्ते! मद्रास स्पाइस किचन में आपका स्वागत है। आज क्या ऑर्डर करेंगे?`;
      case "Hinglish":
        return known
          ? `Namaste ${first}! Madras Spice Kitchen mein wapas swagat hai. Aaj kya order karna chahenge?`
          : `Namaste! Madras Spice Kitchen bol rahe hain. Aaj kya order karenge?`;
      default:
        return known
          ? `Hello ${first}, welcome back to ${state.restaurant.name}! What can I get started for you today?`
          : `Hello! Welcome to ${state.restaurant.name}. What would you like to order today?`;
    }
  };

  const applyDraftItemUpdate = (
    menuItemId: string,
    qtyChange: number,
    mode: "add" | "set" | "remove",
    isUpsell?: boolean,
    customizations?: string
  ): { ok: boolean; error?: string; updatedDraft?: DraftOrderItem[] } => {
    const currentState = stateRef.current;
    const dish = currentState.menuItems.find((m) => m.id === menuItemId);
    if (!dish) return { ok: false, error: "Dish not found on menu." };
    const available = currentState.inventory[menuItemId]?.availableStock ?? 0;

    if (mode === "remove") {
      const next = draftItemsRef.current.filter((d) => d.menuItemId !== menuItemId);
      draftItemsRef.current = next;
      setDraftItems(next);
      return { ok: true, updatedDraft: next };
    }

    if (!dish.isAvailable || available <= 0) {
      return {
        ok: false,
        error: `${dish.name} is currently out of stock.`,
      };
    }

    const prev = draftItemsRef.current;
    const existing = prev.find((d) => d.menuItemId === menuItemId);
    const targetQty =
      mode === "set" ? qtyChange : (existing?.quantity ?? 0) + qtyChange;

    if (targetQty <= 0) {
      const next = prev.filter((d) => d.menuItemId !== menuItemId);
      draftItemsRef.current = next;
      setDraftItems(next);
      return { ok: true, updatedDraft: next };
    }

    if (targetQty > available) {
      return {
        ok: false,
        error: `Only ${available} ${dish.unitType} of ${dish.name} available in stock.`,
      };
    }

    const next = existing
      ? prev.map((d) =>
          d.menuItemId === menuItemId
            ? {
                ...d,
                quantity: targetQty,
                customizations: customizations || d.customizations,
                isUpsell: d.isUpsell || isUpsell,
              }
            : d
        )
      : [
          ...prev,
          {
            menuItemId: dish.id,
            dishName: dish.name,
            quantity: targetQty,
            unitPrice: dish.sellingPrice,
            costPrice: dish.costPrice,
            unitType: dish.unitType,
            customizations,
            isUpsell,
          },
        ];

    draftItemsRef.current = next;
    setDraftItems(next);
    return { ok: true, updatedDraft: next };
  };

  const handleConfirmOrder = (
    overrideDraft?: DraftOrderItem[],
    overrideNotes?: string
  ) => {
    if (confirming) return { ok: false, message: "Confirmation already in progress." };
    const itemsToSubmit = overrideDraft ?? draftItemsRef.current;
    if (itemsToSubmit.length === 0) {
      const msg = "Add at least one available dish before confirming.";
      setFeedbackError(msg);
      return { ok: false, message: msg };
    }

    setConfirming(true);
    setFeedbackError(null);

    const res = createOrder({
      customerId: recognizedCustomer?.id,
      customerName: callerName,
      customerPhone: callerPhone,
      source: isResumedSession ? "recovered-voice" : "ai-voice",
      language,
      items: itemsToSubmit,
      specialInstructions: overrideNotes ?? specialInstructions,
      wasRecoveredCall: isResumedSession,
      idempotencyKey: submissionKeyRef.current || `voice-${Date.now()}`,
      voiceInteractionId: activeVoiceIdRef.current || undefined,
    });

    setConfirming(false);

    if (!res.ok || !res.data) {
      setFeedbackError(res.message);
      submissionKeyRef.current = `voice-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      return { ok: false, message: res.message };
    }

    liveClientRef.current?.disconnect();
    liveClientRef.current = null;
    setLiveConnected(false);
    setLiveConnecting(false);
    setAiSpeaking(false);
    setLiveAudioLevel(0);

    setConfirmedOrder(res.data);
    setCallActive(false);
    setActiveVoiceId(null);
    setIsResumedSession(false);
    if (recognitionRef.current) {
      recognitionRef.current.stop();
      setIsListening(false);
    }
    return { ok: true, orderNumber: res.data.orderNumber, totalAmount: res.data.totalAmount };
  };

  const handleLiveToolCall = (call: LiveToolCall): Record<string, unknown> => {
    if (call.name === "add_dish_to_draft") {
      const menuItemId = String(call.args.menuItemId || "");
      const quantity = Math.max(1, Number(call.args.quantity) || 1);
      const customizations = call.args.customizations
        ? String(call.args.customizations)
        : undefined;
      const isUpsell = Boolean(call.args.isUpsell);

      const res = applyDraftItemUpdate(
        menuItemId,
        quantity,
        "add",
        isUpsell,
        customizations
      );
      if (!res.ok) {
        setFeedbackError(res.error || "Stock check rejected item.");
        return { ok: false, error: res.error };
      }
      setFeedbackError(null);
      const updated = res.updatedDraft || [];
      const totalsNow = calculateOrderTotals(
        updated,
        stateRef.current.restaurant.gstRatePercent
      );
      return {
        ok: true,
        currentDraft: updated.map((d) => ({
          dishName: d.dishName,
          quantity: d.quantity,
          subtotalINR: d.quantity * d.unitPrice,
        })),
        orderTotalInclGstINR: totalsNow.totalAmount,
        estimatedPrepMinutes: calculateEstimatedPrepTime(stateRef.current.orders),
      };
    }

    if (call.name === "remove_dish_from_draft") {
      const menuItemId = String(call.args.menuItemId || "");
      const res = applyDraftItemUpdate(menuItemId, 0, "remove");
      return { ok: res.ok, currentDraft: res.updatedDraft || [] };
    }

    if (call.name === "request_order_confirmation") {
      const notes = call.args.specialInstructions
        ? String(call.args.specialInstructions)
        : undefined;
      if (notes) setSpecialInstructions(notes);
      const res = handleConfirmOrder(draftItemsRef.current, notes);
      return res;
    }

    return { ok: false, error: "Unsupported tool call" };
  };

  const flushInterimTurns = () => {
    const uText = interimUserRef.current.trim();
    const aText = interimAgentRef.current.trim();
    if (!uText && !aText) return;

    const nowIso = new Date().toISOString();
    const additions: TranscriptEntry[] = [];
    if (uText) {
      additions.push({
        id: `tr-lu-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        speaker: "customer",
        text: uText,
        timestamp: nowIso,
        language,
      });
    }
    if (aText) {
      additions.push({
        id: `tr-la-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        speaker: "agent",
        text: aText,
        timestamp: nowIso,
        language,
        provider: "gemini",
      });
    }

    interimUserRef.current = "";
    interimAgentRef.current = "";
    setInterimUserText("");
    setInterimAgentText("");

    const next = [...transcriptRef.current, ...additions];
    transcriptRef.current = next;
    setTranscript(next);

    if (activeVoiceIdRef.current) {
      upsertVoiceInteraction({
        id: activeVoiceIdRef.current,
        customerId: recognizedCustomer?.id,
        customerName: callerName,
        customerPhone: callerPhone,
        language,
        startedAt: callStartedAt || nowIso,
        durationSeconds,
        status: isResumedSession ? "resumed" : "active",
        transcript: next,
        draftItems: draftItemsRef.current,
        specialInstructions,
      });
    }
  };

  const startSimulatedCall = async () => {
    stopSpeaking();
    const id = `vi-${Date.now()}`;
    const nowIso = new Date().toISOString();

    setActiveVoiceId(id);
    activeVoiceIdRef.current = id;
    setCallStartedAt(nowIso);
    setDurationSeconds(0);
    setDraftItems([]);
    draftItemsRef.current = [];
    setSpecialInstructions("");
    setLastUpsellId(undefined);
    setConfirmedOrder(null);
    setFeedbackError(null);
    setLiveStatusNote(null);
    setIsResumedSession(false);
    setMicMuted(false);
    setInterimUserText("");
    setInterimAgentText("");
    interimUserRef.current = "";
    interimAgentRef.current = "";
    setCallActive(true);
    submissionKeyRef.current = `voice-${id}`;

    const shouldTryLive = voiceMode === "live" && geminiConfigured;

    if (shouldTryLive) {
      setLiveConnecting(true);
      setMicStatus("Connecting Gemini Live...");
      setTranscript([]);
      transcriptRef.current = [];

      upsertVoiceInteraction({
        id,
        customerId: recognizedCustomer?.id,
        customerName: callerName,
        customerPhone: callerPhone,
        language,
        startedAt: nowIso,
        durationSeconds: 0,
        status: "active",
        transcript: [],
        draftItems: [],
      });

      const client = new GeminiLiveVoiceClient();
      liveClientRef.current = client;

      try {
        await client.connect({
          restaurantName: state.restaurant.name,
          language,
          customerName: callerName,
          customerPreferences: recognizedCustomer?.preferences,
          menuItems: state.menuItems,
          inventory: state.inventory,
          currentDraftItems: [],
          activePendingOrders: activePendingCount,
          estimatedPrepMinutes,
          callbacks: {
            onReady: (model) => {
              setLiveConnecting(false);
              setLiveConnected(true);
              setMicStatus("Live Audio Active");
              setLiveStatusNote(`Connected to ${model} — speak naturally into your mic.`);
              client.sendTextTurn(
                `Caller connected (${callerName}). Greet them warmly in ${language} and ask for their order.`
              );
            },
            onInputTranscript: (chunk) => {
              interimUserRef.current = `${interimUserRef.current} ${chunk}`.trim();
              setInterimUserText(interimUserRef.current);
            },
            onOutputTranscript: (chunk) => {
              interimAgentRef.current = `${interimAgentRef.current} ${chunk}`.trim();
              setInterimAgentText(interimAgentRef.current);
            },
            onToolCall: handleLiveToolCall,
            onTurnComplete: () => {
              flushInterimTurns();
            },
            onAudioLevel: (lvl) => {
              setLiveAudioLevel(lvl);
            },
            onAiSpeakingChange: (speaking) => {
              setAiSpeaking(speaking);
            },
            onError: (msg) => {
              setLiveConnecting(false);
              setLiveConnected(false);
              setMicStatus("Fallback Active");
              setVoiceMode("fallback");
              setLiveStatusNote(
                `${msg} Switched cleanly to text & browser speech fallback.`
              );
              const fallbackGreeting = buildGreeting(
                callerName,
                language,
                Boolean(recognizedCustomer)
              );
              const entry: TranscriptEntry = {
                id: `tr-fb-${Date.now()}`,
                speaker: "agent",
                text: fallbackGreeting,
                timestamp: new Date().toISOString(),
                language,
                provider: "local-fallback",
              };
              setTranscript((prev) => [...prev, entry]);
            },
            onClosed: () => {
              flushInterimTurns();
              setLiveConnected(false);
              setLiveConnecting(false);
              setAiSpeaking(false);
              setLiveAudioLevel(0);
            },
          },
        });
        return;
      } catch (err) {
        liveClientRef.current = null;
        setLiveConnecting(false);
        setLiveConnected(false);
        setVoiceMode("fallback");
        const reason =
          err instanceof Error ? err.message : "Microphone unavailable";
        setMicStatus("Mic denied/unavailable — Text Fallback");
        setLiveStatusNote(
          `Live audio could not start (${reason}). Using text & browser speech fallback.`
        );
      }
    }

    // Text & Browser Speech Fallback Start
    const greeting = buildGreeting(
      callerName,
      language,
      Boolean(recognizedCustomer)
    );
    const initialTranscript: TranscriptEntry[] = [
      {
        id: `tr-${Date.now()}`,
        speaker: "agent",
        text: greeting,
        timestamp: nowIso,
        language,
        provider: geminiConfigured ? "gemini" : "local-fallback",
      },
    ];
    setTranscript(initialTranscript);
    transcriptRef.current = initialTranscript;
    if (!geminiConfigured) {
      setLiveStatusNote(
        "Demo Fallback Mode: Gemini API key not set. Text & browser speech ordering active."
      );
    }

    upsertVoiceInteraction({
      id,
      customerId: recognizedCustomer?.id,
      customerName: callerName,
      customerPhone: callerPhone,
      language,
      startedAt: nowIso,
      durationSeconds: 0,
      status: "active",
      transcript: initialTranscript,
      draftItems: [],
    });

    if (state.restaurant.autoSpeakResponses) {
      speakText(greeting, language);
    }
  };

  const resumeInterruptedInteraction = (vi: VoiceInteraction) => {
    stopSpeaking();
    liveClientRef.current?.disconnect();
    setLiveConnected(false);
    setLiveConnecting(false);

    setSelectedCustomerId(vi.customerId || "unknown");
    setCallerName(vi.customerName);
    setCallerPhone(vi.customerPhone);
    setLanguage(vi.language);
    setActiveVoiceId(vi.id);
    activeVoiceIdRef.current = vi.id;
    setCallStartedAt(vi.startedAt);
    setDurationSeconds(vi.durationSeconds);
    setDraftItems(vi.draftItems);
    draftItemsRef.current = vi.draftItems;
    setSpecialInstructions(vi.specialInstructions || "");
    setConfirmedOrder(null);
    setFeedbackError(null);
    setIsResumedSession(true);
    setCallActive(true);
    submissionKeyRef.current = `voice-${vi.id}-resumed-${Date.now()}`;

    const resumeLine: TranscriptEntry = {
      id: `tr-res-${Date.now()}`,
      speaker: "agent",
      text: `Hi ${vi.customerName.split(" ")[0]}, resuming your saved order (${vi.draftItems
        .map((d) => `${d.quantity}x ${d.dishName}`)
        .join(", ")}). Would you like to confirm or adjust anything?`,
      timestamp: new Date().toISOString(),
      language: vi.language,
      provider: "local-fallback",
    };

    const nextTranscript = [...vi.transcript, resumeLine];
    setTranscript(nextTranscript);
    transcriptRef.current = nextTranscript;
    upsertVoiceInteraction({
      ...vi,
      status: "resumed",
      transcript: nextTranscript,
    });
  };

  const endCallWithoutConfirming = () => {
    if (!callActive || !activeVoiceId) return;
    stopSpeaking();
    flushInterimTurns();
    liveClientRef.current?.disconnect();
    liveClientRef.current = null;
    setLiveConnected(false);
    setLiveConnecting(false);
    setAiSpeaking(false);
    setLiveAudioLevel(0);

    if (recognitionRef.current) {
      recognitionRef.current.stop();
      setIsListening(false);
    }

    const nowIso = new Date().toISOString();
    const sysEntry: TranscriptEntry = {
      id: `tr-end-${Date.now()}`,
      speaker: "system",
      text:
        draftItemsRef.current.length > 0
          ? "Call ended prior to confirmation. Saved as an interrupted recovery opportunity."
          : "Call ended without items.",
      timestamp: nowIso,
      language,
    };
    const finalTranscript = [...transcriptRef.current, sysEntry];
    const hasDraft = draftItemsRef.current.length > 0;

    upsertVoiceInteraction({
      id: activeVoiceId,
      customerId: recognizedCustomer?.id,
      customerName: callerName,
      customerPhone: callerPhone,
      language,
      startedAt: callStartedAt || nowIso,
      endedAt: nowIso,
      durationSeconds,
      status: hasDraft ? "interrupted" : "completed",
      transcript: finalTranscript,
      draftItems: draftItemsRef.current,
      specialInstructions,
      followUpWhatsAppPreview: hasDraft
        ? buildInterruptedCallFollowUp(
            callerName,
            draftItemsRef.current,
            state.restaurant
          )
        : undefined,
    });

    setCallActive(false);
    setActiveVoiceId(null);
    setIsResumedSession(false);
  };

  const handleToggleMute = () => {
    const nextMuted = !micMuted;
    setMicMuted(nextMuted);
    liveClientRef.current?.setMuted(nextMuted);
    setMicStatus(nextMuted ? "Mic Muted" : liveConnected ? "Live Audio Active" : "Ready");
  };

  const handleSendUtterance = async (rawText?: string) => {
    const text = (rawText ?? inputText).trim();
    if (!text || aiProcessing) return;
    if (!callActive) {
      setFeedbackError("Start a simulated call first to converse with Rasoi Voice.");
      return;
    }

    setFeedbackError(null);
    if (!rawText) setInputText("");

    // If Gemini Live WebSocket is actively connected, send text directly into the live session!
    if (liveConnected && liveClientRef.current) {
      const entry: TranscriptEntry = {
        id: `tr-c-${Date.now()}`,
        speaker: "customer",
        text,
        timestamp: new Date().toISOString(),
        language,
      };
      const next = [...transcriptRef.current, entry];
      setTranscript(next);
      transcriptRef.current = next;
      liveClientRef.current.sendTextTurn(text);
      return;
    }

    const customerEntry: TranscriptEntry = {
      id: `tr-c-${Date.now()}`,
      speaker: "customer",
      text,
      timestamp: new Date().toISOString(),
      language,
    };

    const nextTranscript = [...transcriptRef.current, customerEntry];
    setTranscript(nextTranscript);
    transcriptRef.current = nextTranscript;
    setAiProcessing(true);

    const aiResult = await processVoiceOrderTurn({
      utterance: text,
      language,
      customerName: callerName,
      customerPreferences: recognizedCustomer?.preferences,
      menuItems: state.menuItems,
      inventory: state.inventory,
      currentDraftItems: draftItemsRef.current,
      activePendingOrders: activePendingCount,
      estimatedPrepMinutes,
      gstRatePercent: state.restaurant.gstRatePercent,
      transcriptHistory: nextTranscript,
      lastUpsellMenuItemId: lastUpsellId,
    });

    setAiProcessing(false);

    let shouldConfirmAfterActions = false;
    let shouldCancelAfterActions = false;

    for (const action of aiResult.actions) {
      if (action.type === "add_item" && action.menuItemId) {
        const qty = Math.max(1, action.quantity || 1);
        const res = applyDraftItemUpdate(
          action.menuItemId,
          qty,
          "add",
          action.isUpsell,
          action.customizations
        );
        if (!res.ok && res.error) {
          setFeedbackError(res.error);
        }
      } else if (action.type === "remove_item" && action.menuItemId) {
        applyDraftItemUpdate(action.menuItemId, 0, "remove");
      } else if (action.type === "set_quantity" && action.menuItemId) {
        const qty = Math.max(1, action.quantity || 1);
        applyDraftItemUpdate(action.menuItemId, qty, "set");
      } else if (action.type === "confirm_order") {
        shouldConfirmAfterActions = true;
      } else if (action.type === "cancel_order") {
        shouldCancelAfterActions = true;
      }
    }

    if (aiResult.upsellMenuItemId) {
      setLastUpsellId(aiResult.upsellMenuItemId);
    } else if (aiResult.intent === "accept_upsell") {
      setLastUpsellId(undefined);
    }

    const agentEntry: TranscriptEntry = {
      id: `tr-a-${Date.now()}`,
      speaker: "agent",
      text: aiResult.reply,
      timestamp: new Date().toISOString(),
      language,
      provider: aiResult.provider,
    };

    const updatedTranscript = [...nextTranscript, agentEntry];
    setTranscript(updatedTranscript);
    transcriptRef.current = updatedTranscript;

    if (activeVoiceId) {
      upsertVoiceInteraction({
        id: activeVoiceId,
        customerId: recognizedCustomer?.id,
        customerName: callerName,
        customerPhone: callerPhone,
        language,
        startedAt: callStartedAt || new Date().toISOString(),
        durationSeconds,
        status: isResumedSession ? "resumed" : "active",
        transcript: updatedTranscript,
        draftItems: draftItemsRef.current,
        specialInstructions,
      });
    }

    if (state.restaurant.autoSpeakResponses) {
      speakText(aiResult.reply, language);
    }

    if (shouldCancelAfterActions) {
      setDraftItems([]);
      draftItemsRef.current = [];
      setCallActive(false);
      setActiveVoiceId(null);
      return;
    }

    if (shouldConfirmAfterActions && draftItemsRef.current.length > 0) {
      handleConfirmOrder(draftItemsRef.current);
    }
  };

  const handleToggleMic = () => {
    if (liveConnected) {
      handleToggleMute();
      return;
    }
    if (isListening && recognitionRef.current) {
      recognitionRef.current.stop();
      setIsListening(false);
      setMicStatus("Stopped");
      return;
    }

    if (!speechCaps.recognitionSupported) {
      setMicStatus("Speech API unsupported in this browser — use text input");
      return;
    }

    setMicStatus("Listening...");
    setIsListening(true);
    recognitionRef.current = startSpeechRecognition({
      language,
      onResult: (text, isFinal) => {
        setInputText(text);
        if (isFinal) {
          setIsListening(false);
          setMicStatus("Captured");
          handleSendUtterance(text);
        }
      },
      onError: (err) => {
        setIsListening(false);
        setMicStatus(
          err === "not-allowed"
            ? "Mic permission denied — type below"
            : `Mic fallback (${err})`
        );
      },
      onEnd: () => {
        setIsListening(false);
      },
    });
  };

  const handleCopyWhatsApp = async () => {
    if (!whatsappPreviewText) return;
    try {
      await navigator.clipboard.writeText(whatsappPreviewText);
      setCopiedWhatsApp(true);
      setTimeout(() => setCopiedWhatsApp(false), 2000);
    } catch {
      setCopiedWhatsApp(false);
    }
  };

  return (
    <div className="mx-auto max-w-[1360px] space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-[#F8FAFC]">
            Rasoi Voice — AI Customer Ordering Agent
          </h1>
          <p className="mt-1 text-sm text-[#94A3B8]">
            Gemini Live real-time voice conversations & multilingual text fallback · Live menu & stock sync
          </p>
        </div>
        <div className="flex items-center gap-2 rounded-lg border border-slate-800 bg-[#111827] p-1 self-start">
          <button
            type="button"
            disabled={callActive}
            onClick={() => setVoiceMode("live")}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors disabled:opacity-60 whitespace-nowrap ${
              voiceMode === "live"
                ? "bg-[#F97316] text-white"
                : "text-[#94A3B8] hover:text-white"
            }`}
          >
            <Radio className="h-3.5 w-3.5" />
            Gemini Live Audio
          </button>
          <button
            type="button"
            disabled={callActive}
            onClick={() => setVoiceMode("fallback")}
            className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors disabled:opacity-60 whitespace-nowrap ${
              voiceMode === "fallback"
                ? "bg-slate-800 text-[#F8FAFC]"
                : "text-[#94A3B8] hover:text-white"
            }`}
          >
            Text & Web Speech
          </button>
        </div>
      </div>

      {liveStatusNote && (
        <div className="rounded-lg border border-slate-700 bg-[#1E293B] px-4 py-2.5 text-xs text-slate-200">
          {liveStatusNote}
        </div>
      )}

      {/* Main 3-Column Interactive Workspace */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Column 1: Caller Simulator & Customer Recognition */}
        <div className="space-y-5 lg:col-span-4">
          <div className="rounded-xl border border-slate-800 bg-[#1E293B] p-5">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-[#F8FAFC]">
                Call & Live Audio Control
              </h2>
              <span className="text-xs font-medium text-amber-400">
                {liveConnected ? "Gemini Live (gemini-3.8-live)" : "Demo Call"}
              </span>
            </div>

            <div className="mt-4 space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-300">
                  Incoming Caller Profile
                </label>
                <select
                  value={selectedCustomerId}
                  disabled={callActive}
                  onChange={(e) => handleSelectProfile(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-slate-700 bg-[#0F172A] px-3 py-2 text-sm text-[#F8FAFC] disabled:opacity-60 focus:border-[#F97316] focus:outline-none"
                >
                  {state.customers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.preferredLanguage})
                    </option>
                  ))}
                  <option value="unknown">New / Unknown Caller</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300">
                  Conversation Language
                </label>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {LANGUAGES.map((lang) => (
                    <button
                      key={lang}
                      type="button"
                      disabled={liveConnected}
                      onClick={() => setLanguage(lang)}
                      className={`rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors disabled:opacity-60 whitespace-nowrap ${
                        language === lang
                          ? "bg-[#F97316] text-white"
                          : "border border-slate-700 bg-[#0F172A] text-slate-300 hover:bg-slate-800"
                      }`}
                    >
                      {lang}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Recognized Customer Profile Card */}
            <div className="mt-4 rounded-lg border border-slate-800 bg-[#0F172A]/80 p-3.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <UserCheck className="h-4 w-4 text-[#10B981]" />
                  <span className="text-sm font-semibold text-[#F8FAFC]">
                    {callerName}
                  </span>
                </div>
                <span className="font-mono text-xs text-[#94A3B8] tabular-nums">
                  {callerPhone}
                </span>
              </div>

              {recognizedCustomer ? (
                <div className="mt-2.5 space-y-1.5 text-xs text-[#94A3B8]">
                  <div>
                    Preferred Language:{" "}
                    <span className="text-slate-200">
                      {recognizedCustomer.preferredLanguage}
                    </span>{" "}
                    · Previous Orders:{" "}
                    <span className="font-mono text-slate-200 tabular-nums">
                      {recognizedCustomer.previousOrdersCount}
                    </span>
                  </div>
                  <div>
                    Frequent:{" "}
                    <span className="text-slate-200">
                      {recognizedCustomer.frequentDishIds
                        .map(
                          (id) =>
                            state.menuItems.find((m) => m.id === id)?.name || id
                        )
                        .join(", ")}
                    </span>
                  </div>
                  <div>Notes: {recognizedCustomer.preferences}</div>
                </div>
              ) : (
                <p className="mt-2 text-xs text-[#94A3B8]">
                  Guest caller — ordering without registration required.
                </p>
              )}
            </div>

            {/* Call Status & Real-Time Waveform Visualizer */}
            <div className="mt-4 rounded-lg border border-slate-800 bg-[#0F172A] p-4">
              <div className="flex items-center justify-between text-xs">
                <span
                  className={`font-semibold ${
                    callActive ? "text-[#10B981]" : "text-[#94A3B8]"
                  }`}
                >
                  {liveConnecting
                    ? "Connecting Gemini Live..."
                    : callActive
                    ? liveConnected
                      ? aiSpeaking
                        ? "AI Speaking (24kHz Audio)"
                        : micMuted
                        ? "Live Call (Mic Muted)"
                        : "Live Voice Active (Listening)"
                      : isResumedSession
                      ? "Call Active (Resumed)"
                      : "Call Connected (Text / Speech)"
                    : "Line Idle"}
                </span>
                <span className="font-mono text-sm font-semibold tabular-nums text-[#F8FAFC]">
                  {formatDuration(durationSeconds)}
                </span>
              </div>

              {/* Real-time Audio Waveform */}
              <div className="my-4 flex h-12 items-center justify-center gap-1.5">
                {[0.55, 0.8, 1.0, 0.7, 0.95, 0.65, 1.0, 0.75, 0.9, 0.6].map(
                  (weight, i) => {
                    const dynamicHeight = liveConnected
                      ? Math.max(
                          8,
                          Math.round(
                            (aiSpeaking ? 0.65 : liveAudioLevel) * 40 * weight
                          )
                        )
                      : callActive
                      ? 24
                      : 8;
                    return (
                      <span
                        key={i}
                        style={{
                          height: callActive && !liveConnected ? undefined : `${dynamicHeight}px`,
                          animationDelay: `${i * 0.12}s`,
                        }}
                        className={`w-1.5 rounded-full transition-all duration-75 ${
                          liveConnected
                            ? aiSpeaking
                              ? "bg-[#10B981]"
                              : micMuted
                              ? "bg-slate-600"
                              : "bg-[#F97316]"
                            : callActive
                            ? "voice-bar h-8 bg-[#F97316]"
                            : "bg-slate-700"
                        }`}
                      />
                    );
                  }
                )}
              </div>

              <div className="flex items-center justify-between text-[11px] text-[#94A3B8]">
                <span>Mic: {micStatus}</span>
                <span>
                  {geminiConfigured && voiceMode === "live"
                    ? "Gemini 3.8 Live"
                    : "Fallback Engine"}
                </span>
              </div>

              <div className="mt-4 flex gap-2">
                {!callActive ? (
                  <button
                    type="button"
                    onClick={startSimulatedCall}
                    className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-[#10B981] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-emerald-600 whitespace-nowrap"
                  >
                    <PhoneCall className="h-4 w-4" />
                    {voiceMode === "live" && geminiConfigured
                      ? "Start Live Voice Call"
                      : "Start Simulated Call"}
                  </button>
                ) : (
                  <>
                    {liveConnected && (
                      <button
                        type="button"
                        onClick={handleToggleMute}
                        className={`inline-flex items-center justify-center gap-1.5 rounded-lg border px-3 py-2.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                          micMuted
                            ? "border-amber-500/50 bg-amber-500/15 text-amber-300"
                            : "border-slate-700 bg-slate-800 text-slate-200 hover:bg-slate-700"
                        }`}
                      >
                        {micMuted ? (
                          <>
                            <MicOff className="h-4 w-4" />
                            Unmute
                          </>
                        ) : (
                          <>
                            <Mic className="h-4 w-4" />
                            Mute
                          </>
                        )}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={endCallWithoutConfirming}
                      className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-[#EF4444] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-red-600 whitespace-nowrap"
                    >
                      <PhoneOff className="h-4 w-4" />
                      End Call
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>

          {/* Interrupted / Dropped-Call Recovery Queue */}
          <div className="rounded-xl border border-slate-800 bg-[#1E293B] p-5">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-[#F8FAFC]">
                Dropped-Call Recovery
              </h2>
              <span className="font-mono text-xs tabular-nums text-amber-400">
                {interruptedCalls.length} saved
              </span>
            </div>
            <p className="mt-1 text-xs text-[#94A3B8]">
              Calls disconnected before confirmation preserve items for instant operator recovery.
            </p>

            {interruptedCalls.length === 0 ? (
              <div className="mt-4 rounded-lg border border-slate-800 bg-[#0F172A]/60 p-4 text-center text-xs text-[#94A3B8]">
                No interrupted calls waiting.
              </div>
            ) : (
              <div className="mt-4 space-y-3">
                {interruptedCalls.map((vi) => (
                  <div
                    key={vi.id}
                    className="rounded-lg border border-slate-700/80 bg-[#0F172A]/80 p-3.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-[#F8FAFC]">
                        {vi.customerName}
                      </span>
                      <span className="text-[11px] text-[#94A3B8] tabular-nums">
                        {formatTimeAgo(vi.startedAt)}
                      </span>
                    </div>
                    <div className="mt-1 text-xs text-[#94A3B8]">
                      {vi.language} ·{" "}
                      {vi.draftItems
                        .map((d) => `${d.quantity}x ${d.dishName}`)
                        .join(", ")}
                    </div>
                    {vi.followUpWhatsAppPreview && (
                      <div className="mt-2 rounded border border-slate-800 bg-[#111827] p-2 text-[11px] leading-relaxed text-slate-300">
                        {vi.followUpWhatsAppPreview}
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={() => resumeInterruptedInteraction(vi)}
                      className="mt-3 inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-[#F97316]/15 px-3 py-2 text-xs font-semibold text-[#F97316] transition-colors hover:bg-[#F97316] hover:text-white whitespace-nowrap"
                    >
                      <PhoneForwarded className="h-3.5 w-3.5" />
                      Resume & Convert Order
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Column 2: Conversation Transcript & Live Transcription */}
        <div className="flex flex-col rounded-xl border border-slate-800 bg-[#1E293B] lg:col-span-4">
          <div className="flex items-center justify-between border-b border-slate-800 px-5 py-4">
            <div>
              <h2 className="text-base font-semibold text-[#F8FAFC]">
                Live Call Transcript
              </h2>
              <p className="text-xs text-[#94A3B8]">
                {liveConnected
                  ? `Two-way Gemini Live Audio (${language})`
                  : callActive
                  ? `Speaking in ${language}`
                  : "Start or resume a call to begin"}
              </p>
            </div>
            <span className="font-mono text-xs text-[#94A3B8] tabular-nums">
              {transcript.length} turns
            </span>
          </div>

          <div className="flex-1 space-y-3 overflow-y-auto p-5 min-h-[360px] max-h-[520px]">
            {transcript.length === 0 && !interimUserText && !interimAgentText ? (
              <div className="flex h-full flex-col items-center justify-center py-12 text-center">
                {liveConnecting ? (
                  <Loader2 className="h-8 w-8 animate-spin text-[#F97316]" />
                ) : (
                  <PhoneCall className="h-8 w-8 text-slate-600" />
                )}
                <p className="mt-3 text-sm font-medium text-slate-300">
                  {liveConnecting
                    ? "Establishing Gemini Live audio session..."
                    : "No active call transcript"}
                </p>
                <p className="mt-1 max-w-xs text-xs text-[#94A3B8]">
                  Select a customer profile and start a call to order via live voice or text.
                </p>
              </div>
            ) : (
              <>
                {transcript.map((entry) => (
                  <div
                    key={entry.id}
                    className={`flex flex-col ${
                      entry.speaker === "customer"
                        ? "items-end"
                        : entry.speaker === "system"
                        ? "items-center"
                        : "items-start"
                    }`}
                  >
                    {entry.speaker === "system" ? (
                      <div className="rounded-lg border border-slate-700 bg-[#0F172A] px-3 py-1.5 text-center text-[11px] text-amber-300">
                        {entry.text}
                      </div>
                    ) : (
                      <div
                        className={`max-w-[90%] rounded-xl px-3.5 py-2.5 text-sm leading-relaxed ${
                          entry.speaker === "customer"
                            ? "bg-[#F97316] text-white"
                            : "border border-slate-700/80 bg-[#0F172A] text-[#F8FAFC]"
                        }`}
                      >
                        <div className="mb-1 flex items-center justify-between gap-3 text-[11px] opacity-75">
                          <span className="font-semibold">
                            {entry.speaker === "customer"
                              ? callerName
                              : entry.provider === "gemini"
                              ? "Rasoi Voice AI · Gemini"
                              : "Rasoi Voice AI · Demo Fallback"}
                          </span>
                          {entry.speaker === "agent" &&
                            speechCaps.synthesisSupported &&
                            !liveConnected && (
                              <button
                                type="button"
                                onClick={() => speakText(entry.text, entry.language)}
                                className="inline-flex items-center gap-1 hover:text-[#F97316]"
                                title="Play voice reply"
                              >
                                <Volume2 className="h-3 w-3" />
                              </button>
                            )}
                        </div>
                        <p>{entry.text}</p>
                      </div>
                    )}
                  </div>
                ))}

                {interimUserText && (
                  <div className="flex flex-col items-end">
                    <div className="max-w-[90%] rounded-xl border border-[#F97316]/50 bg-[#F97316]/20 px-3.5 py-2 text-xs text-orange-100">
                      <span className="font-semibold">Speaking: </span>
                      {interimUserText}
                    </div>
                  </div>
                )}

                {interimAgentText && (
                  <div className="flex flex-col items-start">
                    <div className="max-w-[90%] rounded-xl border border-[#10B981]/40 bg-[#0F172A] px-3.5 py-2 text-xs text-emerald-100">
                      <span className="font-semibold text-[#10B981]">
                        Rasoi Voice AI:{" "}
                      </span>
                      {interimAgentText}
                    </div>
                  </div>
                )}
              </>
            )}

            {aiProcessing && (
              <div className="flex items-center gap-2 text-xs text-[#94A3B8]">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-[#F97316]" />
                <span>Checking live menu & sellable stock...</span>
              </div>
            )}
          </div>

          {/* Quick Test Phrases + Mic + Text Input */}
          <div className="border-t border-slate-800 p-4 space-y-3">
            <div className="flex flex-wrap gap-1.5">
              {SAMPLE_UTTERANCES[language].map((sample) => (
                <button
                  key={sample}
                  type="button"
                  disabled={!callActive || aiProcessing}
                  onClick={() => handleSendUtterance(sample)}
                  className="rounded-md border border-slate-700/80 bg-[#0F172A] px-2.5 py-1 text-[11px] text-slate-300 transition-colors hover:border-[#F97316] hover:text-white disabled:opacity-40"
                >
                  “{sample}”
                </button>
              ))}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleSendUtterance();
              }}
              className="flex items-center gap-2"
            >
              <button
                type="button"
                disabled={!callActive}
                onClick={handleToggleMic}
                className={`rounded-lg border p-2.5 transition-colors disabled:opacity-40 ${
                  isListening || (liveConnected && !micMuted)
                    ? "border-[#10B981] bg-[#10B981]/15 text-[#10B981]"
                    : micMuted
                    ? "border-amber-500 bg-amber-500/15 text-amber-400"
                    : "border-slate-700 bg-[#0F172A] text-slate-300 hover:border-[#F97316] hover:text-white"
                }`}
                title={
                  liveConnected
                    ? "Mute / unmute live microphone"
                    : "Speak using browser Web Speech API"
                }
                aria-label="Toggle microphone"
              >
                {micMuted ? (
                  <MicOff className="h-4 w-4" />
                ) : (
                  <Mic className="h-4 w-4" />
                )}
              </button>

              <input
                type="text"
                disabled={!callActive || aiProcessing}
                value={inputText}
                onChange={(e) => setInputText(e.target.value)}
                placeholder={
                  liveConnected
                    ? "Speak into mic or type a message into Live session..."
                    : callActive
                    ? `Type or speak in ${language}...`
                    : "Start call to order..."
                }
                className="min-w-0 flex-1 rounded-lg border border-slate-700 bg-[#0F172A] px-3 py-2 text-sm text-[#F8FAFC] placeholder:text-slate-500 disabled:opacity-50 focus:border-[#F97316] focus:outline-none"
              />

              <button
                type="submit"
                disabled={!callActive || aiProcessing || !inputText.trim()}
                className="rounded-lg bg-[#F97316] p-2.5 text-white transition-colors hover:bg-orange-600 disabled:opacity-40"
                aria-label="Send customer message"
              >
                <Send className="h-4 w-4" />
              </button>
            </form>
          </div>
        </div>

        {/* Column 3: Editable Order Summary & Simulated WhatsApp Confirmation */}
        <div className="space-y-5 lg:col-span-4">
          <div className="rounded-xl border border-slate-800 bg-[#1E293B] p-5">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-[#F8FAFC]">
                Editable Order Summary
              </h2>
              <span className="font-mono text-xs tabular-nums text-[#94A3B8]">
                ETA: {estimatedPrepMinutes} mins
              </span>
            </div>
            <p className="mt-1 text-xs text-[#94A3B8]">
              Formula: 12 + (3 × {activePendingCount} pending orders) ={" "}
              {estimatedPrepMinutes} mins
            </p>

            {/* Quick Add Item */}
            <div className="mt-4">
              <label className="block text-xs font-medium text-slate-300">
                Add Item Manually (Live Stock Checked)
              </label>
              <div className="mt-1.5 flex gap-2">
                <select
                  defaultValue=""
                  onChange={(e) => {
                    if (!e.target.value) return;
                    const res = applyDraftItemUpdate(e.target.value, 1, "add");
                    if (!res.ok && res.error) setFeedbackError(res.error);
                    else setFeedbackError(null);
                    e.target.value = "";
                  }}
                  className="min-w-0 flex-1 rounded-lg border border-slate-700 bg-[#0F172A] px-3 py-2 text-xs text-[#F8FAFC] focus:border-[#F97316] focus:outline-none"
                >
                  <option value="">+ Select available dish to add...</option>
                  {state.menuItems.map((m) => {
                    const stock = state.inventory[m.id]?.availableStock ?? 0;
                    const disabled = !m.isAvailable || stock <= 0;
                    return (
                      <option key={m.id} value={m.id} disabled={disabled}>
                        {m.name} — {formatINR(m.sellingPrice)} (
                        {disabled ? "OUT OF STOCK" : `${stock} ${m.unitType}`})
                      </option>
                    );
                  })}
                </select>
              </div>
            </div>

            {/* Draft Line Items */}
            <div className="mt-4 space-y-2.5">
              {draftItems.length === 0 ? (
                <div className="rounded-lg border border-slate-800 bg-[#0F172A]/60 py-8 text-center text-xs text-[#94A3B8]">
                  No dishes in draft yet. Speak, type, or select items above.
                </div>
              ) : (
                draftItems.map((item) => (
                  <div
                    key={item.menuItemId}
                    className="rounded-lg border border-slate-800 bg-[#0F172A]/80 p-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-sm font-medium text-[#F8FAFC]">
                          {item.dishName}
                          {item.isUpsell && (
                            <span className="ml-2 text-[11px] font-medium text-[#10B981]">
                              Add-on
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-[#94A3B8] tabular-nums">
                          {formatINR(item.unitPrice)} × {item.quantity} ={" "}
                          <span className="text-slate-200">
                            {formatINR(item.unitPrice * item.quantity)}
                          </span>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            const res = applyDraftItemUpdate(
                              item.menuItemId,
                              -1,
                              "add"
                            );
                            if (!res.ok && res.error) setFeedbackError(res.error);
                          }}
                          className="h-7 w-7 rounded border border-slate-700 text-xs text-slate-200 hover:bg-slate-800"
                          aria-label={`Decrease ${item.dishName}`}
                        >
                          -
                        </button>
                        <span className="w-6 text-center font-mono text-xs tabular-nums text-white">
                          {item.quantity}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            const res = applyDraftItemUpdate(
                              item.menuItemId,
                              1,
                              "add"
                            );
                            if (!res.ok && res.error) setFeedbackError(res.error);
                          }}
                          className="h-7 w-7 rounded border border-slate-700 text-xs text-slate-200 hover:bg-slate-800"
                          aria-label={`Increase ${item.dishName}`}
                        >
                          +
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            applyDraftItemUpdate(item.menuItemId, 0, "remove")
                          }
                          className="p-1.5 text-slate-500 hover:text-red-400"
                          aria-label={`Remove ${item.dishName}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    <input
                      type="text"
                      value={item.customizations || ""}
                      onChange={(e) => {
                        const val = e.target.value;
                        setDraftItems((prev) =>
                          prev.map((d) =>
                            d.menuItemId === item.menuItemId
                              ? { ...d, customizations: val }
                              : d
                          )
                        );
                      }}
                      placeholder="Customization (e.g., extra spicy, less oil)"
                      className="mt-2 w-full rounded border border-slate-800 bg-[#111827] px-2.5 py-1 text-xs text-slate-200 placeholder:text-slate-600 focus:border-[#F97316] focus:outline-none"
                    />
                  </div>
                ))
              )}
            </div>

            <div className="mt-3">
              <input
                type="text"
                value={specialInstructions}
                onChange={(e) => setSpecialInstructions(e.target.value)}
                placeholder="Order-wide kitchen instructions..."
                className="w-full rounded-lg border border-slate-700 bg-[#0F172A] px-3 py-2 text-xs text-[#F8FAFC] placeholder:text-slate-500 focus:border-[#F97316] focus:outline-none"
              />
            </div>

            {/* Totals Breakdown */}
            <div className="mt-4 space-y-1.5 border-t border-slate-800 pt-3 text-xs tabular-nums">
              <div className="flex justify-between text-[#94A3B8]">
                <span>Subtotal</span>
                <span>{formatINR(totals.subtotal)}</span>
              </div>
              <div className="flex justify-between text-[#94A3B8]">
                <span>GST ({state.restaurant.gstRatePercent}%)</span>
                <span>{formatINR(totals.taxAmount)}</span>
              </div>
              <div className="flex justify-between pt-1 text-base font-bold text-[#F8FAFC]">
                <span>Final Total</span>
                <span className="font-mono">{formatINR(totals.totalAmount)}</span>
              </div>
            </div>

            {feedbackError && (
              <div className="mt-3 rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-300">
                {feedbackError}
              </div>
            )}

            <div className="mt-4 grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setDraftItems([]);
                  draftItemsRef.current = [];
                  setFeedbackError(null);
                  if (callActive) endCallWithoutConfirming();
                }}
                className="rounded-lg border border-slate-700 px-3 py-2.5 text-xs font-medium text-slate-300 hover:bg-slate-800 whitespace-nowrap"
              >
                Cancel Order
              </button>
              <button
                type="button"
                disabled={confirming || draftItems.length === 0}
                onClick={() => handleConfirmOrder()}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#F97316] px-3 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-orange-600 disabled:cursor-not-allowed disabled:opacity-45 whitespace-nowrap"
              >
                <Plus className="h-3.5 w-3.5" />
                Confirm Order
              </button>
            </div>
          </div>

          {/* Simulated WhatsApp Confirmation */}
          {confirmedOrder && (
            <div className="rounded-xl border border-[#10B981]/40 bg-[#1E293B] p-5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <MessageSquare className="h-4 w-4 text-[#10B981]" />
                  <h3 className="text-sm font-semibold text-[#F8FAFC]">
                    WhatsApp Confirmation Preview
                  </h3>
                </div>
                <span className="text-[11px] font-medium text-amber-400">
                  Simulated Integration
                </span>
              </div>
              <p className="mt-1 text-xs text-[#94A3B8]">
                Order #{confirmedOrder.orderNumber} sent to Rasoi Kitchen & stock deducted.
              </p>

              <pre className="mt-3 whitespace-pre-wrap rounded-lg border border-slate-800 bg-[#0F172A] p-3 font-sans text-xs leading-relaxed text-slate-200">
                {whatsappPreviewText}
              </pre>

              <div className="mt-3 flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={handleCopyWhatsApp}
                  className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-slate-700 bg-[#0F172A] px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800 whitespace-nowrap"
                >
                  {copiedWhatsApp ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-[#10B981]" />
                      Copied Message
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      Copy Message
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setActiveModule("rasoi-kitchen")}
                  className="rounded-lg bg-[#10B981] px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-600 whitespace-nowrap"
                >
                  Track in Kitchen
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Voice Conversation History */}
      <div className="rounded-xl border border-slate-800 bg-[#1E293B] p-5">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-base font-semibold text-[#F8FAFC]">
              Voice Conversation History
            </h2>
            <p className="mt-0.5 text-xs text-[#94A3B8]">
              Recent inbound calls, transcripts, and conversion outcomes synced with Rasoi Kitchen.
            </p>
          </div>
          <span className="font-mono text-xs tabular-nums text-[#94A3B8]">
            {state.voiceInteractions.length} calls
          </span>
        </div>

        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-800 text-[#94A3B8]">
                <th className="pb-2.5 font-medium">Caller</th>
                <th className="pb-2.5 font-medium">Language</th>
                <th className="pb-2.5 font-medium">Status</th>
                <th className="pb-2.5 font-medium">Items Discussed</th>
                <th className="pb-2.5 text-right font-medium">Turns</th>
                <th className="pb-2.5 text-right font-medium">When</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {state.voiceInteractions.slice(0, 8).map((vi) => (
                <tr key={vi.id} className="hover:bg-slate-800/30">
                  <td className="py-2.5">
                    <div className="font-medium text-[#F8FAFC]">{vi.customerName}</div>
                    <div className="font-mono text-[11px] text-[#94A3B8] tabular-nums">
                      {vi.customerPhone}
                    </div>
                  </td>
                  <td className="py-2.5 text-slate-300">{vi.language}</td>
                  <td className="py-2.5">
                    <span
                      className={`font-semibold capitalize ${
                        vi.status === "completed"
                          ? "text-[#10B981]"
                          : vi.status === "interrupted"
                          ? "text-amber-400"
                          : "text-[#F97316]"
                      }`}
                    >
                      {vi.status}
                    </span>
                  </td>
                  <td className="py-2.5 text-[#94A3B8]">
                    {vi.draftItems.length > 0
                      ? vi.draftItems.map((d) => `${d.quantity}x ${d.dishName}`).join(", ")
                      : "No items"}
                  </td>
                  <td className="py-2.5 text-right font-mono tabular-nums text-slate-300">
                    {vi.transcript.length}
                  </td>
                  <td className="py-2.5 text-right font-mono tabular-nums text-[#94A3B8]">
                    {formatTimeAgo(vi.startedAt)}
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
