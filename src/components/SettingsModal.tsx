import React, { useState } from "react";
import { X, Save, Server, Volume2 } from "lucide-react";
import { useAppStore } from "../store/appStore";
import { integrationStatusRegistry } from "../services/integrations";

interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({ open, onClose }) => {
  const { state, updateRestaurantProfile, geminiConfigured } = useAppStore();
  const [name, setName] = useState(state.restaurant.name);
  const [outletLocation, setOutletLocation] = useState(
    state.restaurant.outletLocation
  );
  const [upiId, setUpiId] = useState(state.restaurant.upiId);
  const [gstRatePercent, setGstRatePercent] = useState(
    String(state.restaurant.gstRatePercent)
  );
  const [commissionRatePercent, setCommissionRatePercent] = useState(
    String(state.restaurant.commissionRatePercent)
  );
  const [autoSpeakResponses, setAutoSpeakResponses] = useState(
    state.restaurant.autoSpeakResponses
  );
  const [savedNotice, setSavedNotice] = useState(false);

  if (!open) return null;

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const gst = Math.max(0, Math.min(28, Number(gstRatePercent) || 0));
    const comm = Math.max(0, Math.min(30, Number(commissionRatePercent) || 0));
    updateRestaurantProfile({
      name: name.trim() || state.restaurant.name,
      outletLocation: outletLocation.trim() || state.restaurant.outletLocation,
      upiId: upiId.trim() || state.restaurant.upiId,
      gstRatePercent: gst,
      commissionRatePercent: comm,
      autoSpeakResponses,
    });
    setSavedNotice(true);
    setTimeout(() => {
      setSavedNotice(false);
      onClose();
    }, 650);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-modal-title"
    >
      <div className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-xl border border-slate-700/80 bg-[#1E293B] p-6 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-700/70 pb-4">
          <div>
            <h2
              id="settings-modal-title"
              className="text-lg font-semibold text-[#F8FAFC]"
            >
              Restaurant & System Settings
            </h2>
            <p className="mt-0.5 text-xs text-[#94A3B8]">
              Configure outlet profile, tax & commission rates, and voice playback.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-slate-800 hover:text-white"
            aria-label="Close settings"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSave} className="mt-5 space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-slate-300">
                Restaurant Name
              </label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-slate-700 bg-[#0F172A] px-3 py-2 text-sm text-[#F8FAFC] focus:border-[#F97316] focus:outline-none"
                required
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-300">
                Outlet Location
              </label>
              <input
                type="text"
                value={outletLocation}
                onChange={(e) => setOutletLocation(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-slate-700 bg-[#0F172A] px-3 py-2 text-sm text-[#F8FAFC] focus:border-[#F97316] focus:outline-none"
                required
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label className="block text-xs font-medium text-slate-300">
                UPI ID (Preview)
              </label>
              <input
                type="text"
                value={upiId}
                onChange={(e) => setUpiId(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-slate-700 bg-[#0F172A] px-3 py-2 font-mono text-xs text-[#F8FAFC] focus:border-[#F97316] focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-300">
                GST Rate (%)
              </label>
              <input
                type="number"
                min={0}
                max={28}
                step={0.5}
                value={gstRatePercent}
                onChange={(e) => setGstRatePercent(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-slate-700 bg-[#0F172A] px-3 py-2 font-mono text-sm tabular-nums text-[#F8FAFC] focus:border-[#F97316] focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-300">
                Proposed Commission (%)
              </label>
              <input
                type="number"
                min={0}
                max={30}
                step={0.5}
                value={commissionRatePercent}
                onChange={(e) => setCommissionRatePercent(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-slate-700 bg-[#0F172A] px-3 py-2 font-mono text-sm tabular-nums text-[#F8FAFC] focus:border-[#F97316] focus:outline-none"
              />
            </div>
          </div>

          <label className="flex cursor-pointer items-center justify-between rounded-lg border border-slate-700/70 bg-[#0F172A]/70 px-4 py-3">
            <div className="flex items-center gap-3">
              <Volume2 className="h-4 w-4 text-[#F97316]" />
              <div>
                <div className="text-sm font-medium text-[#F8FAFC]">
                  Auto-Speak AI Voice Responses
                </div>
                <div className="text-xs text-[#94A3B8]">
                  Uses Browser SpeechSynthesis API when supported by your device.
                </div>
              </div>
            </div>
            <input
              type="checkbox"
              checked={autoSpeakResponses}
              onChange={(e) => setAutoSpeakResponses(e.target.checked)}
              className="h-4 w-4 accent-[#F97316]"
            />
          </label>

          <div className="rounded-lg border border-slate-700/70 bg-[#0F172A]/70 p-4">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-200">
              <Server className="h-3.5 w-3.5 text-[#F97316]" />
              <span>Integration Adapter Registry (Demo Environment)</span>
            </div>
            <div className="mt-3 space-y-2">
              {integrationStatusRegistry.map((item) => (
                <div
                  key={item.id}
                  className="flex items-center justify-between text-xs"
                >
                  <span className="text-slate-300">{item.label}</span>
                  <span className="font-mono text-[#94A3B8]">
                    {item.id === "gemini"
                      ? geminiConfigured
                        ? "Server Proxy Connected"
                        : "Local Multilingual Fallback Active"
                      : item.mode}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-between pt-2">
            {savedNotice ? (
              <span className="text-xs font-medium text-[#10B981]">
                Settings saved cleanly.
              </span>
            ) : (
              <span className="text-xs text-[#94A3B8]">
                Changes sync immediately across all 5 modules.
              </span>
            )}
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-slate-700 px-4 py-2 text-sm font-medium text-slate-300 hover:bg-slate-800 whitespace-nowrap"
              >
                Close
              </button>
              <button
                type="submit"
                className="inline-flex items-center gap-2 rounded-lg bg-[#F97316] px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-orange-600 whitespace-nowrap"
              >
                <Save className="h-4 w-4" />
                Save Changes
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
