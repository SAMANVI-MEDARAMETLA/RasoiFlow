import { DraftOrderItem, InventoryRecord, MenuItem, SupportedLanguage } from "../types";

export interface LiveToolCall {
  id: string;
  name: string;
  args: Record<string, unknown>;
}

export interface LiveVoiceCallbacks {
  onReady: (model: string) => void;
  onInputTranscript: (text: string) => void;
  onOutputTranscript: (text: string) => void;
  onToolCall: (call: LiveToolCall) => Record<string, unknown>;
  onTurnComplete: () => void;
  onAudioLevel: (level: number) => void;
  onAiSpeakingChange: (speaking: boolean) => void;
  onError: (message: string, code?: string) => void;
  onClosed: () => void;
}

function float32ToInt16Base64(float32: Float32Array): string {
  const int16 = new Int16Array(float32.length);
  for (let i = 0; i < float32.length; i++) {
    const s = Math.max(-1, Math.min(1, float32[i]));
    int16[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }
  const bytes = new Uint8Array(int16.buffer);
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function base64PcmToFloat32(base64: string): Float32Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const view = new DataView(bytes.buffer);
  const samples = Math.floor(bytes.byteLength / 2);
  const float32 = new Float32Array(samples);
  for (let i = 0; i < samples; i++) {
    float32[i] = view.getInt16(i * 2, true) / 32768;
  }
  return float32;
}

export class GeminiLiveVoiceClient {
  private ws: WebSocket | null = null;
  private inputCtx: AudioContext | null = null;
  private outputCtx: AudioContext | null = null;
  private stream: MediaStream | null = null;
  private processor: ScriptProcessorNode | null = null;
  private sourceNode: MediaStreamAudioSourceNode | null = null;
  private activeSources: AudioBufferSourceNode[] = [];
  private nextStartTime = 0;
  private muted = false;
  private closed = false;

  setMuted(muted: boolean) {
    this.muted = muted;
  }

  private stopAllPlayback(callbacks: LiveVoiceCallbacks) {
    for (const src of this.activeSources) {
      try {
        src.stop();
      } catch {
        // ignore already stopped
      }
    }
    this.activeSources = [];
    if (this.outputCtx) {
      this.nextStartTime = this.outputCtx.currentTime;
    } else {
      this.nextStartTime = 0;
    }
    callbacks.onAiSpeakingChange(false);
  }

  private scheduleOutputChunk(base64Audio: string, callbacks: LiveVoiceCallbacks) {
    if (!this.outputCtx) return;
    if (this.outputCtx.state === "suspended") {
      void this.outputCtx.resume();
    }

    const pcm = base64PcmToFloat32(base64Audio);
    if (pcm.length === 0) return;

    const audioBuffer = this.outputCtx.createBuffer(1, pcm.length, 24000);
    audioBuffer.copyToChannel(new Float32Array(pcm), 0);

    const source = this.outputCtx.createBufferSource();
    source.buffer = audioBuffer;
    source.connect(this.outputCtx.destination);

    const now = this.outputCtx.currentTime;
    if (this.nextStartTime < now) {
      this.nextStartTime = now + 0.02;
    }
    source.start(this.nextStartTime);
    this.nextStartTime += audioBuffer.duration;

    this.activeSources.push(source);
    callbacks.onAiSpeakingChange(true);

    source.onended = () => {
      this.activeSources = this.activeSources.filter((s) => s !== source);
      if (this.activeSources.length === 0) {
        callbacks.onAiSpeakingChange(false);
      }
    };
  }

  async connect(params: {
    restaurantName: string;
    language: SupportedLanguage;
    customerName: string;
    customerPreferences?: string;
    menuItems: MenuItem[];
    inventory: Record<string, InventoryRecord>;
    currentDraftItems: DraftOrderItem[];
    activePendingOrders: number;
    estimatedPrepMinutes: number;
    callbacks: LiveVoiceCallbacks;
  }): Promise<void> {
    const { callbacks } = params;
    this.closed = false;

    // Request microphone first so permission errors are immediately surfaced
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        channelCount: 1,
        echoCancellation: true,
        noiseSuppression: true,
      },
    });
    this.stream = stream;

    this.inputCtx = new AudioContext({ sampleRate: 16000 });
    this.outputCtx = new AudioContext({ sampleRate: 24000 });
    this.nextStartTime = this.outputCtx.currentTime;

    const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
    const wsUrl = `${protocol}//${window.location.host}/ws/live-voice`;
    const ws = new WebSocket(wsUrl);
    this.ws = ws;

    const menuSnapshot = params.menuItems.map((m) => ({
      menuItemId: m.id,
      name: m.name,
      category: m.category,
      priceINR: m.sellingPrice,
      unitType: m.unitType,
      isAvailable: m.isAvailable,
      availableStock: params.inventory[m.id]?.availableStock ?? 0,
    }));

    ws.onopen = () => {
      ws.send(
        JSON.stringify({
          type: "start",
          restaurantName: params.restaurantName,
          language: params.language,
          customerName: params.customerName,
          customerPreferences: params.customerPreferences,
          menuSnapshot,
          currentDraftItems: params.currentDraftItems,
          activePendingOrders: params.activePendingOrders,
          estimatedPrepMinutes: params.estimatedPrepMinutes,
        })
      );
    };

    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data as string);
        if (msg.type === "ready") {
          this.startMicStreaming(callbacks);
          callbacks.onReady(msg.model || "gemini-3.8-live");
        } else if (msg.type === "audio" && msg.data) {
          this.scheduleOutputChunk(msg.data, callbacks);
        } else if (msg.type === "input_transcript" && msg.text) {
          callbacks.onInputTranscript(msg.text);
        } else if (msg.type === "output_transcript" && msg.text) {
          callbacks.onOutputTranscript(msg.text);
        } else if (msg.type === "interrupted") {
          this.stopAllPlayback(callbacks);
        } else if (msg.type === "turn_complete") {
          callbacks.onTurnComplete();
        } else if (msg.type === "tool_call" && msg.call) {
          const responsePayload = callbacks.onToolCall(msg.call as LiveToolCall);
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(
              JSON.stringify({
                type: "tool_response",
                id: msg.call.id,
                name: msg.call.name,
                response: responsePayload,
              })
            );
          }
        } else if (msg.type === "error") {
          callbacks.onError(
            msg.message || "Gemini Live API unavailable.",
            msg.code
          );
          this.disconnect();
        } else if (msg.type === "closed") {
          callbacks.onClosed();
          this.disconnect();
        }
      } catch {
        // ignore malformed frames
      }
    };

    ws.onerror = () => {
      callbacks.onError("WebSocket connection error to Gemini Live API.");
      this.disconnect();
    };

    ws.onclose = () => {
      if (!this.closed) {
        callbacks.onClosed();
      }
    };
  }

  private startMicStreaming(callbacks: LiveVoiceCallbacks) {
    if (!this.inputCtx || !this.stream || !this.ws) return;
    if (this.inputCtx.state === "suspended") {
      void this.inputCtx.resume();
    }

    const source = this.inputCtx.createMediaStreamSource(this.stream);
    const processor = this.inputCtx.createScriptProcessor(4096, 1, 1);

    source.connect(processor);
    processor.connect(this.inputCtx.destination);

    processor.onaudioprocess = (event) => {
      if (this.closed || !this.ws || this.ws.readyState !== WebSocket.OPEN) {
        return;
      }
      const channelData = event.inputBuffer.getChannelData(0);

      // Compute RMS amplitude for live waveform visualization
      let sumSq = 0;
      for (let i = 0; i < channelData.length; i++) {
        sumSq += channelData[i] * channelData[i];
      }
      const rms = Math.sqrt(sumSq / channelData.length);
      callbacks.onAudioLevel(this.muted ? 0 : Math.min(1, rms * 5));

      if (this.muted) return;

      const base64Pcm = float32ToInt16Base64(channelData);
      this.ws.send(JSON.stringify({ type: "audio", data: base64Pcm }));
    };

    this.sourceNode = source;
    this.processor = processor;
  }

  sendTextTurn(text: string) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN && text.trim()) {
      this.ws.send(JSON.stringify({ type: "text", text: text.trim() }));
    }
  }

  disconnect() {
    this.closed = true;
    for (const src of this.activeSources) {
      try {
        src.stop();
      } catch {
        // ignore
      }
    }
    this.activeSources = [];

    if (this.processor) {
      try {
        this.processor.disconnect();
      } catch {
        // ignore
      }
      this.processor = null;
    }
    if (this.sourceNode) {
      try {
        this.sourceNode.disconnect();
      } catch {
        // ignore
      }
      this.sourceNode = null;
    }
    if (this.stream) {
      for (const track of this.stream.getTracks()) {
        track.stop();
      }
      this.stream = null;
    }
    if (this.inputCtx) {
      void this.inputCtx.close();
      this.inputCtx = null;
    }
    if (this.outputCtx) {
      void this.outputCtx.close();
      this.outputCtx = null;
    }
    if (this.ws) {
      if (this.ws.readyState === WebSocket.OPEN) {
        try {
          this.ws.send(JSON.stringify({ type: "stop" }));
        } catch {
          // ignore
        }
      }
      this.ws.close();
      this.ws = null;
    }
  }
}
