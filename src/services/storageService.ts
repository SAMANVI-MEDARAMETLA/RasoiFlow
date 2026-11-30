import { createInitialDemoState } from "../data/demoData";
import { AppState } from "../types";

const STORAGE_KEY = "rasoiflow_os_state_v1";

export function loadPersistedState(): AppState {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      const initial = createInitialDemoState();
      savePersistedState(initial);
      return initial;
    }
    const parsed = JSON.parse(raw) as AppState;
    if (!parsed || typeof parsed !== "object" || !Array.isArray(parsed.menuItems)) {
      const fallback = createInitialDemoState();
      savePersistedState(fallback);
      return fallback;
    }
    return {
      ...parsed,
      feedbacks: Array.isArray(parsed.feedbacks) ? parsed.feedbacks : [],
    };
  } catch {
    return createInitialDemoState();
  }
}

export function savePersistedState(state: AppState): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch (err) {
    console.warn("Unable to persist state to localStorage:", err);
  }
}

export function resetPersistedState(): AppState {
  const fresh = createInitialDemoState();
  savePersistedState(fresh);
  return fresh;
}
