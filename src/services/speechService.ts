import { SupportedLanguage } from "../types";

export interface SpeechCapabilities {
  recognitionSupported: boolean;
  synthesisSupported: boolean;
}

const LANGUAGE_BCP47: Record<SupportedLanguage, string> = {
  English: "en-IN",
  Hindi: "hi-IN",
  Hinglish: "en-IN",
  Tamil: "ta-IN",
  Tanglish: "en-IN",
};

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  0: SpeechRecognitionAlternativeLike;
  isFinal: boolean;
}

interface SpeechRecognitionEventLike {
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionErrorEventLike {
  error: string;
}

export interface SpeechRecognitionInstance {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
}

function getSpeechRecognitionConstructor():
  | (new () => SpeechRecognitionInstance)
  | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as {
    SpeechRecognition?: new () => SpeechRecognitionInstance;
    webkitSpeechRecognition?: new () => SpeechRecognitionInstance;
  };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

export function getSpeechCapabilities(): SpeechCapabilities {
  const recognitionSupported = Boolean(getSpeechRecognitionConstructor());
  const synthesisSupported =
    typeof window !== "undefined" && "speechSynthesis" in window;
  return { recognitionSupported, synthesisSupported };
}

export function startSpeechRecognition(options: {
  language: SupportedLanguage;
  onResult: (transcript: string, isFinal: boolean) => void;
  onError: (errorCode: string) => void;
  onEnd: () => void;
}): SpeechRecognitionInstance | null {
  const Constructor = getSpeechRecognitionConstructor();
  if (!Constructor) {
    options.onError("not-supported");
    return null;
  }

  try {
    const recognition = new Constructor();
    recognition.lang = LANGUAGE_BCP47[options.language] || "en-IN";
    recognition.interimResults = true;
    recognition.continuous = false;
    recognition.maxAlternatives = 1;

    recognition.onresult = (event) => {
      const lastIdx = event.results.length - 1;
      if (lastIdx < 0) return;
      const result = event.results[lastIdx];
      const text = result[0]?.transcript?.trim() ?? "";
      if (text) {
        options.onResult(text, result.isFinal);
      }
    };

    recognition.onerror = (event) => {
      options.onError(event.error || "unknown");
    };

    recognition.onend = () => {
      options.onEnd();
    };

    recognition.start();
    return recognition;
  } catch {
    options.onError("start-failed");
    return null;
  }
}

export function speakText(
  text: string,
  language: SupportedLanguage
): { started: boolean } {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) {
    return { started: false };
  }
  try {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = LANGUAGE_BCP47[language] || "en-IN";
    utterance.rate = 1.02;
    utterance.pitch = 1.0;

    const voices = window.speechSynthesis.getVoices();
    const targetPrefix = utterance.lang.split("-")[0];
    const preferredVoice =
      voices.find((v) => v.lang === utterance.lang) ||
      voices.find((v) => v.lang.startsWith(targetPrefix));
    if (preferredVoice) {
      utterance.voice = preferredVoice;
    }

    window.speechSynthesis.speak(utterance);
    return { started: true };
  } catch {
    return { started: false };
  }
}

export function stopSpeaking(): void {
  if (typeof window !== "undefined" && "speechSynthesis" in window) {
    window.speechSynthesis.cancel();
  }
}
