import express from "express";
import dotenv from "dotenv";
import http from "http";
import path from "path";
import { fileURLToPath } from "url";
import { WebSocketServer, WebSocket } from "ws";
import {
  FunctionDeclaration,
  GoogleGenAI,
  LiveServerMessage,
  Modality,
  ThinkingLevel,
  Type,
} from "@google/genai";

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === "MY_GEMINI_API_KEY") {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });
}

async function withGeminiRetry<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes("503") || msg.includes("429") || msg.includes("UNAVAILABLE")) {
      await new Promise((r) => setTimeout(r, 750));
      return fn();
    }
    throw err;
  }
}

const LIVE_ORDER_TOOLS: FunctionDeclaration[] = [
  {
    name: "add_dish_to_draft",
    description:
      "Add or increment a menu item in the customer's draft order after checking live stock. Only call with exact menuItemId from the live menu.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        menuItemId: {
          type: Type.STRING,
          description: "Exact menuItemId from liveMenuAndStock",
        },
        quantity: {
          type: Type.INTEGER,
          description: "Positive integer quantity requested",
        },
        customizations: {
          type: Type.STRING,
          description: "Optional spice level or preparation note",
        },
        isUpsell: {
          type: Type.BOOLEAN,
          description: "True if this item was added from an upsell suggestion",
        },
      },
      required: ["menuItemId", "quantity"],
    },
  },
  {
    name: "remove_dish_from_draft",
    description: "Remove a dish from the customer's current draft order.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        menuItemId: {
          type: Type.STRING,
          description: "Exact menuItemId to remove",
        },
      },
      required: ["menuItemId"],
    },
  },
  {
    name: "request_order_confirmation",
    description:
      "Confirm and submit the customer's draft order to the kitchen ONLY after the customer explicitly agrees to confirm the order total and preparation estimate.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        specialInstructions: {
          type: Type.STRING,
          description: "Optional overall kitchen note",
        },
      },
    },
  },
];

async function startServer() {
  const app = express();
  app.use(express.json({ limit: "12mb" }));

  app.get("/api/health", (_req, res) => {
    const apiKey = process.env.GEMINI_API_KEY?.trim();
    res.json({
      ok: true,
      geminiConfigured: Boolean(apiKey && apiKey !== "MY_GEMINI_API_KEY"),
      features: {
        liveApi: "gemini-3.8-live",
        audioTranscription: "gemini-3.5-transcribe",
        chatbot: "gemini-4-hydrogen",
      },
      timestamp: new Date().toISOString(),
    });
  });

  // 1. Existing structured text voice-order turn (fallback / text mode)
  app.post("/api/ai/voice-order", async (req, res) => {
    const ai = getGeminiClient();
    if (!ai) {
      return res.status(503).json({
        error: "GEMINI_NOT_CONFIGURED",
        message: "Gemini API key is not configured on the server; using local fallback.",
      });
    }

    try {
      const {
        utterance,
        language,
        customerName,
        customerPreferences,
        menuSnapshot,
        currentDraftItems,
        activePendingOrders,
        estimatedPrepMinutes,
        transcriptHistory,
      } = req.body;

      const systemInstruction = `You are RasoiFlow AI, a warm, efficient multilingual restaurant voice ordering assistant for an Indian restaurant ("Madras Spice Kitchen").
Supported languages: Tamil, Tanglish (Tamil in Latin script), Hindi, Hinglish (Hindi in Latin script), and English.
Always reply naturally in the requested conversation language: "${language}".
Strictly obey the live menu and sellable-unit inventory snapshot provided. NEVER add or confirm any dish whose isAvailable is false or whose availableStock is less than the requested total quantity (including what is already in currentDraftItems).
If an item is unavailable or out of stock, politely apologize in "${language}" and suggest a similar available dish from the menu.
When items are added or present and the customer hasn't added a beverage or side (e.g., Coke, Fresh Lime Soda, Raita, Gulab Jamun), suggest a profitable relevant add-on that IS in stock.
Formula for prep time: 12 + (3 * ${activePendingOrders}) = ${estimatedPrepMinutes} minutes. Quote ${estimatedPrepMinutes} minutes when summarizing or confirming.
Keep responses concise (1 to 3 spoken-style sentences) suitable for phone voice playback.
All currency values are in Indian Rupees (₹).`;

      const promptPayload = {
        customerName: customerName || "Guest Caller",
        customerPreferences: customerPreferences || "None",
        selectedLanguage: language,
        utterance,
        currentDraftItems,
        activePendingOrders,
        estimatedPrepMinutes,
        recentTranscript: (transcriptHistory || []).slice(-6),
        liveMenuAndStock: menuSnapshot,
      };

      const response = await ai.models.generateContent({
        model: "gemini-4-hydrogen",
        contents: JSON.stringify(promptPayload),
        config: {
          systemInstruction,
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              reply: {
                type: Type.STRING,
                description: "Natural conversational reply in the selected language.",
              },
              detectedLanguage: {
                type: Type.STRING,
                description: "One of: Tamil, Tanglish, Hindi, Hinglish, English",
              },
              intent: {
                type: Type.STRING,
                description:
                  "Primary intent: order_items, accept_upsell, modify_order, confirm_order, cancel_order, ask_menu, greeting, other",
              },
              actions: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    type: {
                      type: Type.STRING,
                      description:
                        "One of: add_item, remove_item, set_quantity, confirm_order, cancel_order, none",
                    },
                    menuItemId: {
                      type: Type.STRING,
                      description: "Exact menuItemId from liveMenuAndStock if applicable",
                    },
                    quantity: {
                      type: Type.INTEGER,
                      description: "Quantity requested (positive integer)",
                    },
                    customizations: {
                      type: Type.STRING,
                      description: "Optional spice level or special instructions",
                    },
                    isUpsell: {
                      type: Type.BOOLEAN,
                      description: "True if this item was added in response to an upsell suggestion",
                    },
                  },
                },
              },
              upsellMenuItemId: {
                type: Type.STRING,
                description: "Optional menuItemId of recommended available add-on",
              },
            },
            required: ["reply", "intent", "actions"],
          },
        },
      });

      const rawText = (response.text ?? "{}").trim();
      const parsed = JSON.parse(rawText);
      return res.json({ provider: "gemini", data: parsed });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Gemini request failed";
      return res.status(500).json({ error: "GEMINI_REQUEST_FAILED", message });
    }
  });

  // 2. Kitchen command interpretation
  app.post("/api/ai/kitchen-command", async (req, res) => {
    const ai = getGeminiClient();
    if (!ai) {
      return res.status(503).json({
        error: "GEMINI_NOT_CONFIGURED",
        message: "Gemini API key is not configured on the server; using local parser.",
      });
    }

    try {
      const { commandText, ordersSnapshot, menuSnapshot } = req.body;

      const systemInstruction = `You are the RasoiFlow Kitchen Voice Co-Pilot parser.
Convert kitchen staff voice commands into a single structured action against the live orders and sellable-unit menu items.
Supported actionType values:
- update_order_status (targetStatus: 'preparing' | 'ready' | 'completed' | 'cancelled', orderNumber: number)
- set_stock_out (menuItemId: string)
- set_stock_available (menuItemId: string)
- adjust_stock (menuItemId: string, stockDelta: number)
- ambiguous (when order number or dish name is missing or unclear, set clarificationPrompt)

Never guess an order number or dish if multiple could match or none match. Return ambiguous with a clear question.`;

      const response = await ai.models.generateContent({
        model: "gemini-4-hydrogen",
        contents: JSON.stringify({
          commandText,
          activeOrders: ordersSnapshot,
          menuItems: menuSnapshot,
        }),
        config: {
          systemInstruction,
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              actionType: {
                type: Type.STRING,
                description:
                  "update_order_status | set_stock_out | set_stock_available | adjust_stock | ambiguous",
              },
              orderNumber: { type: Type.INTEGER },
              targetStatus: { type: Type.STRING },
              menuItemId: { type: Type.STRING },
              stockDelta: { type: Type.INTEGER },
              clarificationPrompt: { type: Type.STRING },
              summary: { type: Type.STRING },
            },
            required: ["actionType", "summary"],
          },
        },
      });

      const rawText = (response.text ?? "{}").trim();
      const parsed = JSON.parse(rawText);
      return res.json({ provider: "gemini", data: parsed });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Kitchen AI parsing failed";
      return res.status(500).json({ error: "GEMINI_REQUEST_FAILED", message });
    }
  });

  // 3. Gemini Audio Transcription (gemini-3.5-transcribe)
  app.post("/api/ai/transcribe", async (req, res) => {
    const ai = getGeminiClient();
    if (!ai) {
      return res.status(503).json({
        error: "GEMINI_NOT_CONFIGURED",
        message: "Gemini API key is not configured for audio transcription.",
      });
    }

    try {
      const { audioBase64, mimeType, contextHint } = req.body;
      if (!audioBase64 || typeof audioBase64 !== "string") {
        return res.status(400).json({
          error: "INVALID_AUDIO",
          message: "Base64 audio payload is required.",
        });
      }

      const audioPart = {
        inlineData: {
          mimeType: mimeType || "audio/webm",
          data: audioBase64,
        },
      };

      const promptText = contextHint
        ? `Transcribe this restaurant kitchen audio command accurately as plain text without extra commentary. Context dishes: ${contextHint}`
        : "Transcribe this audio accurately as plain text without extra commentary.";

      const response = await withGeminiRetry(() =>
        ai.models.generateContent({
          model: "gemini-3.5-transcribe",
          contents: { parts: [audioPart, { text: promptText }] },
        })
      );

      const transcript = (response.text ?? "").trim();
      return res.json({
        provider: "gemini-3.5-transcribe",
        transcript,
      });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Audio transcription failed";
      return res.status(500).json({ error: "TRANSCRIBE_FAILED", message });
    }
  });

  // 4. Gemini Context-Aware Chatbot (gemini-4-hydrogen)
  app.post("/api/ai/chatbot", async (req, res) => {
    const ai = getGeminiClient();
    if (!ai) {
      return res.status(503).json({
        error: "GEMINI_NOT_CONFIGURED",
        message: "Gemini API key is not configured; using local state-grounded assistant.",
      });
    }

    try {
      const { message, activeModule, history, stateSnapshot } = req.body;
      if (!message || typeof message !== "string") {
        return res.status(400).json({ error: "INVALID_MESSAGE", message: "Message is required." });
      }

      const systemInstruction = `You are RasoiFlow AI Assistant, the unified operational intelligence copilot inside RasoiFlow for "${stateSnapshot?.restaurant?.name || "Madras Spice Kitchen"}".
Current user module: "${activeModule || "overview"}".
You assist across 4 core operational domains:
1. Customer Ordering Assistance: Explain menu items, prices in ₹, available alternatives, add-ons, and preparation time estimates (12 + 3 × pending orders).
2. Kitchen Assistance: Find pending/preparing/ready orders, explain order status, summarize kitchen workload, and help interpret voice commands.
3. Inventory Assistance: Check sellable-unit stock (Portions, Pieces, Glasses, Bottles — never raw ingredients), identify low-stock or unavailable items, and suggest replenishment quantities based on actual stock & thresholds.
4. Owner Intelligence: Summarize live revenue, best-selling dishes, upselling revenue, profitable dish combinations, completed orders, and AI-generated order metrics.

CRITICAL GROUNDING RULES:
- Use ONLY the numbers, dish names, stock quantities, and order records provided in the live stateSnapshot JSON.
- NEVER invent revenue figures, order numbers, or stock levels.
- If a metric is 0 or no records match, state that clearly.
- Format Indian currency with ₹. Keep answers concise, clear, and actionable (2–5 sentences or tight bullet points).`;

      const contents = [
        ...(Array.isArray(history) ? history.slice(-8) : []).map(
          (h: { role: string; text: string }) => ({
            role: h.role === "model" ? "model" : "user",
            parts: [{ text: h.text }],
          })
        ),
        {
          role: "user",
          parts: [
            {
              text: `LIVE_APP_STATE_SNAPSHOT:\n${JSON.stringify(stateSnapshot)}\n\nUSER_QUESTION:\n${message}`,
            },
          ],
        },
      ];

      const response = await withGeminiRetry(() =>
        ai.models.generateContent({
          model: "gemini-4-hydrogen",
          contents,
          config: {
            systemInstruction,
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          },
        })
      );

      return res.json({
        provider: "gemini-4-hydrogen",
        reply: (response.text ?? "").trim(),
      });
    } catch (error) {
      const msg = error instanceof Error ? error.message : "Chatbot request failed";
      return res.status(500).json({ error: "CHATBOT_FAILED", message: msg });
    }
  });

  if (process.env.NODE_ENV !== "production") {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, "dist");
    app.use(express.static(distPath));
    app.get("*", (_req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  const server = http.createServer(app);

  // 5. Gemini Live API WebSocket Bridge (gemini-3.8-live)
  const wss = new WebSocketServer({ server, path: "/ws/live-voice" });

  wss.on("connection", (clientWs: WebSocket) => {
    let liveSession: Awaited<ReturnType<GoogleGenAI["live"]["connect"]>> | null =
      null;
    let closed = false;

    const sendJson = (payload: Record<string, unknown>) => {
      if (clientWs.readyState === WebSocket.OPEN) {
        clientWs.send(JSON.stringify(payload));
      }
    };

    clientWs.on("message", async (raw) => {
      try {
        const msg = JSON.parse(raw.toString());

        if (msg.type === "start") {
          const ai = getGeminiClient();
          if (!ai) {
            sendJson({
              type: "error",
              code: "GEMINI_NOT_CONFIGURED",
              message:
                "Gemini API key is not configured on the server. Using text & browser speech fallback.",
            });
            return;
          }

          if (liveSession) {
            try {
              liveSession.close();
            } catch {
              // ignore
            }
          }

          const {
            language,
            customerName,
            customerPreferences,
            menuSnapshot,
            currentDraftItems,
            activePendingOrders,
            estimatedPrepMinutes,
          } = msg;

          const systemInstruction = `You are RasoiFlow Voice, an AI restaurant receptionist for "${
            msg.restaurantName || "Madras Spice Kitchen"
          }".
Caller: ${customerName || "Guest Caller"}. Preferences: ${customerPreferences || "None"}.
Active conversation language: ${language || "English"}. Speak naturally in ${language || "English"} (supports Tamil, Tanglish, Hindi, Hinglish, and English).
Current draft items: ${JSON.stringify(currentDraftItems || [])}.
Active pending kitchen orders: ${activePendingOrders ?? 0}. Current preparation estimate: ${estimatedPrepMinutes ?? 12} minutes (formula: 12 + 3 × pending orders).
Live menu & sellable-unit inventory: ${JSON.stringify(menuSnapshot || [])}.

RULES:
1. Greet the caller warmly and concisely.
2. When the caller orders dishes, verify availability and stock in the live menu above, then call add_dish_to_draft with exact menuItemId and quantity.
3. NEVER add or promise an item with isAvailable=false or availableStock < requested quantity. Suggest an available alternative from the menu instead.
4. Recommend 1 relevant available add-on (e.g., Coke, Fresh Lime Soda, Raita, Gulab Jamun) if not already in the order.
5. Before confirming, state the items, total in Indian Rupees (₹), and preparation estimate (${estimatedPrepMinutes ?? 12} mins), and ask for confirmation.
6. Only call request_order_confirmation AFTER the customer explicitly confirms.
Keep spoken replies concise, warm, and natural.`;

          liveSession = await ai.live.connect({
            model: "gemini-3.8-live",
            config: {
              responseModalities: [Modality.AUDIO],
              speechConfig: {
                voiceConfig: { prebuiltVoiceConfig: { voiceName: "Zephyr" } },
              },
              inputAudioTranscription: {},
              outputAudioTranscription: {},
              tools: [{ functionDeclarations: LIVE_ORDER_TOOLS }],
              systemInstruction,
            },
            callbacks: {
              onopen: () => {
                if (!closed) {
                  sendJson({ type: "ready", model: "gemini-3.8-live" });
                }
              },
              onmessage: (message: LiveServerMessage) => {
                if (closed) return;
                const content = message.serverContent;

                if (content?.inputTranscription?.text) {
                  sendJson({
                    type: "input_transcript",
                    text: content.inputTranscription.text,
                  });
                }
                if (content?.outputTranscription?.text) {
                  sendJson({
                    type: "output_transcript",
                    text: content.outputTranscription.text,
                  });
                }

                for (const part of content?.modelTurn?.parts ?? []) {
                  if (part.inlineData?.data) {
                    sendJson({
                      type: "audio",
                      data: part.inlineData.data,
                    });
                  }
                }

                if (content?.interrupted) {
                  sendJson({ type: "interrupted" });
                }

                if (content?.turnComplete) {
                  sendJson({ type: "turn_complete" });
                }

                for (const call of message.toolCall?.functionCalls ?? []) {
                  sendJson({
                    type: "tool_call",
                    call: {
                      id: call.id,
                      name: call.name,
                      args: call.args || {},
                    },
                  });
                }
              },
              onerror: (err) => {
                sendJson({
                  type: "error",
                  code: "LIVE_STREAM_ERROR",
                  message:
                    err instanceof Error ? err.message : "Live API connection error.",
                });
              },
              onclose: () => {
                if (!closed) {
                  sendJson({ type: "closed" });
                }
              },
            },
          });
        } else if (msg.type === "audio" && liveSession && msg.data) {
          liveSession.sendRealtimeInput({
            audio: { data: msg.data, mimeType: "audio/pcm;rate=16000" },
          });
        } else if (msg.type === "text" && liveSession && msg.text) {
          liveSession.sendRealtimeInput({ text: String(msg.text) });
        } else if (msg.type === "tool_response" && liveSession) {
          liveSession.sendToolResponse({
            functionResponses: [
              {
                id: msg.id,
                name: msg.name,
                response: msg.response || { ok: true },
              },
            ],
          });
        } else if (msg.type === "stop" && liveSession) {
          liveSession.close();
          liveSession = null;
        }
      } catch (err) {
        sendJson({
          type: "error",
          code: "WS_ERROR",
          message:
            err instanceof Error ? err.message : "Failed to process Live API message.",
        });
      }
    });

    clientWs.on("close", () => {
      closed = true;
      if (liveSession) {
        try {
          liveSession.close();
        } catch {
          // ignore
        }
        liveSession = null;
      }
    });
  });

  server.listen(PORT, "0.0.0.0", () => {
    console.log(`RasoiFlow server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
