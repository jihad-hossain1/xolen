import React, { useEffect, useState } from "react";
import { ImagePlus, MessageSquarePlus, Send, Trash2, X } from "lucide-react";
import pkg from "../../../package.json";
import {
  buildFeedbackApplicationName,
  FEEDBACK_DESC_MAX,
  FEEDBACK_TITLE_MAX,
  submitFeedback,
  uploadFeedbackScreenshot,
  validateFeedbackInput,
  type FeedbackType,
} from "../../lib/feedback";
import { useXplorarStore } from "../../store/useXplorarStore";

interface FeedbackDialogProps {
  onClose: () => void;
}

const TYPE_OPTIONS: { id: FeedbackType; label: string }[] = [
  { id: "bug", label: "Bug" },
  { id: "issue", label: "Issue" },
  { id: "feature", label: "New Feature" },
  { id: "other", label: "Other" },
];

export const FeedbackDialog: React.FC<FeedbackDialogProps> = ({ onClose }) => {
  const platform = useXplorarStore((s) => s.platform);
  const pushToast = useXplorarStore((s) => s.pushToast);

  const [type, setType] = useState<FeedbackType>("bug");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!file) {
      setPreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(file);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const selected = e.target.files?.[0];
    if (!selected) return;
    if (!selected.type.startsWith("image/")) {
      setError("Please select a valid image file.");
      return;
    }
    setError(null);
    setFile(selected);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const validationError = validateFeedbackInput(title, description);
    if (validationError) {
      setError(validationError);
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      let screenshotUrl: string | null = null;
      if (file) {
        screenshotUrl = await uploadFeedbackScreenshot(file);
      }
      await submitFeedback({
        type,
        title: title.trim(),
        description: description.trim(),
        screenshotUrl,
        appVersion: pkg.version,
        platform: platform.platform,
        applicationName: buildFeedbackApplicationName(platform.platform),
      });
      pushToast("success", "Feedback submitted. Thank you!");
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !submitting) onClose();
      }}
    >
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden rounded-lg border border-zinc-700 bg-zinc-900 text-zinc-100 shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-zinc-800 bg-zinc-950/60 px-4 py-3">
          <div className="flex items-center gap-2">
            <MessageSquarePlus className="h-4 w-4 text-amber-400" />
            <div>
              <h2 className="text-sm font-semibold">Send Feedback</h2>
              <p className="text-[11px] text-zinc-400">
                Report a bug, issue, or request a new feature
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
            title="Close"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4 text-xs">
          {error && (
            <div className="rounded border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-rose-300">
              {error}
            </div>
          )}

          {/* Category */}
          <div className="space-y-1.5">
            <label className="font-semibold text-zinc-300">Category</label>
            <div className="flex flex-wrap gap-1.5">
              {TYPE_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setType(opt.id)}
                  className={`rounded-full border px-3 py-1 text-[11px] font-medium transition ${
                    type === opt.id
                      ? "border-amber-500/60 bg-amber-500/20 text-amber-300"
                      : "border-zinc-700 bg-zinc-800/70 text-zinc-300 hover:bg-zinc-800"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Title */}
          <div className="space-y-1">
            <div className="flex items-center justify-between">
              <label className="font-semibold text-zinc-300">
                Title <span className="text-rose-400">*</span>
              </label>
              <span className="font-mono text-[10px] text-zinc-500">
                {title.length}/{FEEDBACK_TITLE_MAX}
              </span>
            </div>
            <input
              type="text"
              required
              maxLength={FEEDBACK_TITLE_MAX}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Short summary of the bug or feature"
              className="w-full rounded border border-zinc-700 bg-zinc-950 px-3 py-2 text-zinc-100 outline-none focus:border-amber-500"
            />
          </div>

          {/* Description */}
          <div className="space-y-1">
            <div className="flex items-center justify-between">
              <label className="font-semibold text-zinc-300">
                Description <span className="text-rose-400">*</span>
              </label>
              <span className="font-mono text-[10px] text-zinc-500">
                {description.length}/{FEEDBACK_DESC_MAX}
              </span>
            </div>
            <textarea
              required
              rows={5}
              maxLength={FEEDBACK_DESC_MAX}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Describe the issue, steps to reproduce, or feature details..."
              className="w-full resize-y rounded border border-zinc-700 bg-zinc-950 px-3 py-2 text-zinc-100 outline-none focus:border-amber-500"
            />
          </div>

          {/* Screenshot (optional) */}
          <div className="space-y-1.5">
            <label className="font-semibold text-zinc-300">
              Screenshot{" "}
              <span className="font-normal text-zinc-500">(optional)</span>
            </label>
            {previewUrl ? (
              <div className="relative overflow-hidden rounded-lg border border-zinc-700 bg-zinc-950 p-2">
                <img
                  src={previewUrl}
                  alt="Screenshot preview"
                  className="max-h-44 w-full rounded object-contain"
                />
                <button
                  type="button"
                  onClick={() => setFile(null)}
                  className="absolute right-3 top-3 flex items-center gap-1 rounded bg-zinc-900/90 px-2 py-1 text-[10px] text-rose-400 hover:bg-zinc-800"
                >
                  <Trash2 className="h-3 w-3" />
                  Remove
                </button>
              </div>
            ) : (
              <label className="flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed border-zinc-700 bg-zinc-950/40 px-3 py-4 text-zinc-400 hover:border-amber-500/60 hover:text-zinc-200">
                <ImagePlus className="h-4 w-4 text-amber-400" />
                <span>Click to attach a screenshot image</span>
                <input
                  type="file"
                  accept="image/*"
                  onChange={handleFileChange}
                  className="hidden"
                />
              </label>
            )}
          </div>

          <div className="text-[10px] text-zinc-500">
            Includes app version{" "}
            <span className="font-mono text-zinc-400">v{pkg.version}</span> and
            platform{" "}
            <span className="font-mono text-zinc-400">{platform.platform}</span>
            .
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-zinc-800 bg-zinc-950/60 px-4 py-2.5 text-xs">
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            className="rounded border border-zinc-700 bg-zinc-800 px-3 py-1.5 font-medium text-zinc-200 hover:bg-zinc-700 disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="flex items-center gap-1.5 rounded bg-amber-500 px-4 py-1.5 font-semibold text-zinc-950 hover:bg-amber-400 disabled:opacity-50"
          >
            <Send className="h-3.5 w-3.5" />
            {submitting ? "Submitting..." : "Submit Feedback"}
          </button>
        </div>
      </form>
    </div>
  );
};
