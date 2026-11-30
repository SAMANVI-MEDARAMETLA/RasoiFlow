import React, { useEffect, useState } from "react";
import { CheckCircle2, MessageSquare, Mic, Star, X } from "lucide-react";
import { useAppStore } from "../store/appStore";
import { CustomerFeedback, Order } from "../types";
import { formatINR } from "../utils/calculations";

const RATING_LABELS: Record<number, string> = {
  1: "Poor",
  2: "Fair",
  3: "Good",
  4: "Very Good",
  5: "Excellent",
};

const FEEDBACK_HIGHLIGHTS = [
  "Natural Voice AI",
  "Accurate Order Capture",
  "Smooth Language Switch",
  "Helpful Add-on Suggestion",
  "Hot & On-Time Delivery",
  "Needs Better Noise Handling",
];

interface CustomerFeedbackModalProps {
  open: boolean;
  order: Order | null;
  onClose: () => void;
  onSubmitted?: (feedback: CustomerFeedback) => void;
}

export const CustomerFeedbackModal: React.FC<CustomerFeedbackModalProps> = ({
  open,
  order,
  onClose,
  onSubmitted,
}) => {
  const { state, submitCustomerFeedback } = useAppStore();

  const existingFeedback = order
    ? state.feedbacks.find((f) => f.orderId === order.id)
    : undefined;

  const [overallRating, setOverallRating] = useState<number>(0);
  const [overallHover, setOverallHover] = useState<number>(0);
  const [voiceRating, setVoiceRating] = useState<number>(0);
  const [voiceHover, setVoiceHover] = useState<number>(0);
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [comment, setComment] = useState<string>("");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submittedEntry, setSubmittedEntry] = useState<CustomerFeedback | null>(
    null
  );

  useEffect(() => {
    if (!open || !order) return;
    const saved = state.feedbacks.find((f) => f.orderId === order.id);
    setOverallRating(saved?.overallRating ?? 0);
    setVoiceRating(saved?.voiceExperienceRating ?? 0);
    setSelectedTags(saved?.tags ?? []);
    setComment(saved?.comment ?? "");
    setOverallHover(0);
    setVoiceHover(0);
    setErrorMsg(null);
    setSubmittedEntry(null);
  }, [open, order?.id]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, onClose]);

  if (!open || !order) return null;

  const sourceLabel =
    order.source === "ai-voice"
      ? "AI Voice"
      : order.source === "recovered-voice"
      ? "Recovered Call"
      : "Manual POS";

  const toggleTag = (tag: string) => {
    setSelectedTags((prev) =>
      prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]
    );
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (overallRating < 1 || voiceRating < 1) {
      setErrorMsg(
        "Please rate both your overall delivery experience and the voice ordering process."
      );
      return;
    }

    const res = submitCustomerFeedback({
      orderId: order.id,
      overallRating,
      voiceExperienceRating: voiceRating,
      tags: selectedTags,
      comment,
    });

    if (!res.ok || !res.data) {
      setErrorMsg(res.message);
      return;
    }

    setSubmittedEntry(res.data);
    onSubmitted?.(res.data);
  };

  const renderStarRow = (params: {
    label: string;
    helper: string;
    value: number;
    hover: number;
    onChange: (val: number) => void;
    onHover: (val: number) => void;
    groupName: string;
    icon: React.ReactNode;
  }) => {
    const activeVal = params.hover || params.value;
    return (
      <div className="space-y-2 border-b border-slate-800 pb-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 text-sm font-semibold text-[#F8FAFC]">
              {params.icon}
              <span>{params.label}</span>
            </div>
            <p className="mt-0.5 text-xs text-[#94A3B8]">{params.helper}</p>
          </div>
          <span className="font-mono text-xs font-medium tabular-nums text-[#F97316] whitespace-nowrap">
            {activeVal > 0
              ? `${activeVal}/5 · ${RATING_LABELS[activeVal]}`
              : "Select rating"}
          </span>
        </div>

        <div
          className="flex items-center gap-1.5 pt-1"
          role="radiogroup"
          aria-label={params.groupName}
        >
          {[1, 2, 3, 4, 5].map((star) => {
            const filled = star <= activeVal;
            return (
              <button
                key={star}
                type="button"
                role="radio"
                aria-checked={params.value === star}
                aria-label={`${star} star${star === 1 ? "" : "s"} for ${params.groupName}`}
                onMouseEnter={() => params.onHover(star)}
                onMouseLeave={() => params.onHover(0)}
                onClick={() => {
                  params.onChange(star);
                  setErrorMsg(null);
                }}
                className={`flex h-10 w-10 items-center justify-center rounded-lg border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F97316] ${
                  filled
                    ? "border-[#F97316]/60 bg-[#F97316]/15 text-[#F97316]"
                    : "border-slate-700 bg-[#0F172A] text-slate-500 hover:border-slate-500 hover:text-slate-300"
                }`}
              >
                <Star
                  className={`h-5 w-5 ${filled ? "fill-[#F97316]" : ""}`}
                />
              </button>
            );
          })}
        </div>
      </div>
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="customer-feedback-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[92vh] w-full max-w-xl flex-col overflow-hidden rounded-xl border border-slate-700 bg-[#1E293B] shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-800 px-6 py-4">
          <div>
            <h2
              id="customer-feedback-modal-title"
              className="font-display text-lg font-semibold text-[#F8FAFC]"
            >
              {submittedEntry
                ? "Feedback Recorded"
                : existingFeedback
                ? "Update Delivery & Voice Feedback"
                : "Order Delivered — Rate Your Experience"}
            </h2>
            <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-[#94A3B8]">
              <span className="font-mono font-semibold tabular-nums text-slate-200">
                #{order.orderNumber}
              </span>
              <span aria-hidden="true">·</span>
              <span className="text-slate-200">{order.customerName}</span>
              <span aria-hidden="true">·</span>
              <span>{sourceLabel}</span>
              <span aria-hidden="true">·</span>
              <span>{order.language}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums text-slate-200">
                {formatINR(order.totalAmount)}
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close feedback modal"
            className="rounded-lg p-1.5 text-[#94A3B8] transition-colors hover:bg-slate-800 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        {submittedEntry ? (
          <div className="space-y-5 p-6">
            <div className="flex items-start gap-3 rounded-lg border border-[#10B981]/40 bg-[#10B981]/10 p-4">
              <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-[#10B981]" />
              <div>
                <div className="text-sm font-semibold text-[#F8FAFC]">
                  Thank you, {submittedEntry.customerName}!
                </div>
                <p className="mt-1 text-xs text-slate-300">
                  Your delivery and voice ordering feedback for Order #
                  {submittedEntry.orderNumber} has been saved to Rasoi Intelligence.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4 border-y border-slate-800 py-4">
              <div>
                <div className="text-xs text-[#94A3B8]">Overall Delivery</div>
                <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-[#F97316]">
                  {submittedEntry.overallRating}/5 ·{" "}
                  {RATING_LABELS[submittedEntry.overallRating]}
                </div>
              </div>
              <div>
                <div className="text-xs text-[#94A3B8]">
                  Voice Ordering Process
                </div>
                <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-[#10B981]">
                  {submittedEntry.voiceExperienceRating}/5 ·{" "}
                  {RATING_LABELS[submittedEntry.voiceExperienceRating]}
                </div>
              </div>
            </div>

            {submittedEntry.tags.length > 0 && (
              <div className="text-xs text-[#94A3B8]">
                Highlights:{" "}
                <span className="text-slate-200">
                  {submittedEntry.tags.join(" · ")}
                </span>
              </div>
            )}

            {submittedEntry.comment && (
              <div className="rounded-lg border border-slate-800 bg-[#0F172A] p-3.5 text-xs leading-relaxed text-slate-200">
                “{submittedEntry.comment}”
              </div>
            )}

            <div className="flex justify-end pt-1">
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg bg-[#F97316] px-5 py-2 text-sm font-semibold text-white transition-colors hover:bg-orange-600"
              >
                Done
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="overflow-y-auto p-6 space-y-5">
            {/* Delivered Items Summary */}
            <div className="rounded-lg border border-slate-800 bg-[#0F172A] px-3.5 py-2.5 text-xs text-[#94A3B8]">
              Delivered items:{" "}
              <span className="text-slate-200">
                {order.items
                  .map((i) => `${i.quantity}x ${i.dishName}`)
                  .join(", ")}
              </span>
            </div>

            {/* Overall Delivery & Food Rating */}
            {renderStarRow({
              label: "Overall Delivery & Food Experience",
              helper: "How satisfied were you with delivery speed, packaging, and food quality?",
              value: overallRating,
              hover: overallHover,
              onChange: setOverallRating,
              onHover: setOverallHover,
              groupName: "Overall Delivery Experience",
              icon: <CheckCircle2 className="h-4 w-4 text-[#10B981]" />,
            })}

            {/* Voice Ordering Process Rating */}
            {renderStarRow({
              label: "Voice Ordering Process",
              helper:
                order.source === "manual"
                  ? "Rate how smooth the voice-assisted ordering & confirmation flow felt."
                  : `How natural, accurate, and helpful was ordering by voice in ${order.language}?`,
              value: voiceRating,
              hover: voiceHover,
              onChange: setVoiceRating,
              onHover: setVoiceHover,
              groupName: "Voice Ordering Process",
              icon: <Mic className="h-4 w-4 text-[#F97316]" />,
            })}

            {/* Interactive Highlight Chips */}
            <div className="space-y-2">
              <div className="text-xs font-medium text-slate-200">
                What stood out during voice ordering & delivery? (Optional)
              </div>
              <div className="flex flex-wrap gap-2">
                {FEEDBACK_HIGHLIGHTS.map((tag) => {
                  const active = selectedTags.includes(tag);
                  return (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => toggleTag(tag)}
                      className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                        active
                          ? "border-[#F97316] bg-[#F97316]/15 text-[#F97316]"
                          : "border-slate-700 bg-[#0F172A] text-slate-300 hover:border-slate-500 hover:text-white"
                      }`}
                    >
                      {tag}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Voice Ordering Comment Box */}
            <div className="space-y-2">
              <label
                htmlFor="voice-feedback-comment"
                className="flex items-center gap-2 text-xs font-medium text-slate-200"
              >
                <MessageSquare className="h-3.5 w-3.5 text-[#94A3B8]" />
                <span>Comments on the Voice Ordering Process & Delivery</span>
              </label>
              <textarea
                id="voice-feedback-comment"
                rows={3}
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                placeholder="Tell us how the voice receptionist handled your language, menu items, customization, or delivery..."
                className="w-full rounded-lg border border-slate-700 bg-[#0F172A] px-3.5 py-2.5 text-sm text-[#F8FAFC] placeholder:text-slate-500 focus:border-[#F97316] focus:outline-none"
              />
            </div>

            {errorMsg && (
              <div className="rounded-lg border border-red-500/40 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-300">
                {errorMsg}
              </div>
            )}

            <div className="flex items-center justify-end gap-3 border-t border-slate-800 pt-4">
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-slate-700 px-4 py-2 text-xs font-medium text-slate-300 transition-colors hover:bg-slate-800 whitespace-nowrap"
              >
                {existingFeedback ? "Cancel" : "Skip"}
              </button>
              <button
                type="submit"
                className="rounded-lg bg-[#F97316] px-5 py-2 text-xs font-semibold text-white transition-colors hover:bg-orange-600 whitespace-nowrap"
              >
                {existingFeedback ? "Update Feedback" : "Submit Feedback"}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
