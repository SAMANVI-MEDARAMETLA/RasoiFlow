export interface TranscriptionResult {
  transcript: string;
  provider: "gemini-3.5-transcribe" | "browser-speech-fallback";
  error?: string;
}

export interface AudioRecorderController {
  stopAndTranscribe: (contextHint?: string) => Promise<TranscriptionResult>;
  cancel: () => void;
}

function pickSupportedAudioMimeType(): string {
  if (typeof MediaRecorder === "undefined") return "audio/webm";
  const candidates = [
    "audio/webm;codecs=opus",
    "audio/webm",
    "audio/mp4",
    "audio/ogg;codecs=opus",
  ];
  for (const type of candidates) {
    if (MediaRecorder.isTypeSupported(type)) {
      return type;
    }
  }
  return "audio/webm";
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === "string" ? reader.result : "";
      const commaIdx = result.indexOf(",");
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error("Failed to read recorded audio."));
    reader.readAsDataURL(blob);
  });
}

export function isAudioRecordingSupported(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof navigator !== "undefined" &&
    Boolean(navigator.mediaDevices?.getUserMedia) &&
    typeof MediaRecorder !== "undefined"
  );
}

export async function startKitchenAudioRecording(
  onAudioLevel?: (level: number) => void
): Promise<AudioRecorderController> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  const mimeType = pickSupportedAudioMimeType();
  const recorder = new MediaRecorder(stream, { mimeType });
  const chunks: BlobPart[] = [];

  let audioCtx: AudioContext | null = null;
  let rafId = 0;

  if (onAudioLevel) {
    try {
      audioCtx = new AudioContext();
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 256;
      const src = audioCtx.createMediaStreamSource(stream);
      src.connect(analyser);
      const dataArray = new Uint8Array(analyser.frequencyBinCount);

      const tick = () => {
        analyser.getByteFrequencyData(dataArray);
        let sum = 0;
        for (let i = 0; i < dataArray.length; i++) {
          sum += dataArray[i];
        }
        const avg = sum / dataArray.length / 255;
        onAudioLevel(Math.min(1, avg * 2.2));
        rafId = requestAnimationFrame(tick);
      };
      rafId = requestAnimationFrame(tick);
    } catch {
      // Optional meter
    }
  }

  recorder.ondataavailable = (e) => {
    if (e.data && e.data.size > 0) {
      chunks.push(e.data);
    }
  };

  recorder.start(150);

  const cleanup = () => {
    if (rafId) cancelAnimationFrame(rafId);
    for (const track of stream.getTracks()) {
      track.stop();
    }
    if (audioCtx) {
      void audioCtx.close();
      audioCtx = null;
    }
    onAudioLevel?.(0);
  };

  return {
    cancel: () => {
      try {
        if (recorder.state !== "inactive") recorder.stop();
      } catch {
        // ignore
      }
      cleanup();
    },
    stopAndTranscribe: (contextHint?: string) =>
      new Promise((resolve) => {
        recorder.onstop = async () => {
          cleanup();
          try {
            const cleanMime = mimeType.split(";")[0] || "audio/webm";
            const blob = new Blob(chunks, { type: cleanMime });
            if (blob.size < 400) {
              resolve({
                transcript: "",
                provider: "gemini-3.5-transcribe",
                error: "Recording was too short. Please speak clearly for at least 1 second.",
              });
              return;
            }
            const audioBase64 = await blobToBase64(blob);
            const resp = await fetch("/api/ai/transcribe", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                audioBase64,
                mimeType: cleanMime,
                contextHint,
              }),
            });

            const json = await resp.json().catch(() => ({}));
            if (!resp.ok) {
              resolve({
                transcript: "",
                provider: "gemini-3.5-transcribe",
                error:
                  json?.message ||
                  "Gemini Audio Transcription unavailable — use browser mic or type command.",
              });
              return;
            }

            resolve({
              transcript: (json.transcript || "").trim(),
              provider: "gemini-3.5-transcribe",
            });
          } catch (err) {
            resolve({
              transcript: "",
              provider: "gemini-3.5-transcribe",
              error:
                err instanceof Error
                  ? err.message
                  : "Failed to transcribe recorded audio.",
            });
          }
        };

        if (recorder.state !== "inactive") {
          recorder.stop();
        } else {
          cleanup();
          resolve({
            transcript: "",
            provider: "gemini-3.5-transcribe",
            error: "Recorder was not active.",
          });
        }
      }),
  };
}
