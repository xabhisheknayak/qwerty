import {
  Check,
  Eye,
  EyeOff,
  FileText,
  KeyRound,
  PanelRight,
  Trash2
} from "lucide-react";
import { StrictMode, useCallback, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import "../index.css";
import { deleteLecture, listLectures } from "../lib/db";
import {
  DEFAULT_MODEL,
  QWERTY_MODEL_OPTIONS,
  type ChromeMessage,
  type LectureRecord
} from "../types/qwerty";

const CUSTOM_SENTINEL = "__custom__";

function isPresetModel(value: string): boolean {
  return QWERTY_MODEL_OPTIONS.some((opt) => opt.id === value);
}

function PopupApp() {
  const [apiKey, setApiKey] = useState("");
  const [showKey, setShowKey] = useState(false);
  const [selectedPreset, setSelectedPreset] = useState<string>(DEFAULT_MODEL);
  const [customModel, setCustomModel] = useState("");
  const [saveFeedback, setSaveFeedback] = useState<string | null>(null);
  const [tabFeedback, setTabFeedback] = useState<string | null>(null);
  const [lectures, setLectures] = useState<LectureRecord[]>([]);

  const loadData = useCallback(async () => {
    try {
      const stored = await chrome.storage.local.get({
        apiKey: "",
        model: DEFAULT_MODEL
      });
      const storedKey = typeof stored.apiKey === "string" ? stored.apiKey : "";
      const storedModel =
        typeof stored.model === "string" && stored.model.trim()
          ? stored.model.trim()
          : DEFAULT_MODEL;

      setApiKey(storedKey);
      if (isPresetModel(storedModel)) {
        setSelectedPreset(storedModel);
        setCustomModel("");
      } else {
        setSelectedPreset(CUSTOM_SENTINEL);
        setCustomModel(storedModel);
      }

      const savedLectures = await listLectures();
      setLectures(savedLectures);
    } catch {
      setTabFeedback("Unable to load saved lectures or settings.");
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const effectiveModel =
    selectedPreset === CUSTOM_SENTINEL
      ? customModel.trim() || DEFAULT_MODEL
      : selectedPreset;

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await chrome.storage.local.set({
        apiKey: apiKey.trim(),
        model: effectiveModel
      });
      setSaveFeedback("Settings saved");
      setTimeout(() => setSaveFeedback(null), 2000);
    } catch {
      setTabFeedback("Failed to save settings.");
    }
  };

  const handleToggleSidebar = async () => {
    setTabFeedback(null);
    try {
      const [activeTab] = await chrome.tabs.query({
        active: true,
        currentWindow: true
      });
      if (!activeTab?.id || !activeTab.url?.includes("youtube.com/watch")) {
        setTabFeedback("Open a YouTube lecture (/watch) tab first.");
        return;
      }

      const msg: ChromeMessage = { type: "TOGGLE_SIDEBAR" };
      await chrome.tabs.sendMessage(activeTab.id, msg);
      setTabFeedback("Toggled Qwerty sidebar.");
    } catch {
      setTabFeedback("Reload the YouTube tab once to connect Qwerty.");
    }
  };

  const handleOpenPdf = async (videoId: string) => {
    const url = chrome.runtime.getURL(
      `src/notes/notes.html?videoId=${encodeURIComponent(videoId)}`
    );
    await chrome.tabs.create({ url });
  };

  const handleDeleteLecture = async (videoId: string) => {
    try {
      await deleteLecture(videoId);
      setLectures((prev) => prev.filter((item) => item.videoId !== videoId));
    } catch {
      setTabFeedback("Failed to delete lecture.");
    }
  };

  return (
    <main className="w-[320px] bg-slate-950 p-3.5 text-slate-100">
      <header className="mb-3 flex items-center justify-between border-b border-slate-800 pb-2.5">
        <div className="flex items-center gap-2">
          <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-indigo-600 text-xs font-bold text-white">
            Q
          </div>
          <div>
            <h1 className="text-sm font-bold text-white">Qwerty Settings</h1>
            <p className="text-[11px] text-slate-400">BYOK Gemini &amp; Notebook</p>
          </div>
        </div>
      </header>

      <form onSubmit={(e) => void handleSaveSettings(e)} className="space-y-2.5">
        <div>
          <label
            htmlFor="gemini-api-key"
            className="mb-1 flex items-center gap-1 text-[11px] font-medium text-slate-300"
          >
            <KeyRound className="h-3 w-3 text-indigo-400" />
            Gemini API Key
          </label>
          <div className="relative flex items-center">
            <input
              id="gemini-api-key"
              type={showKey ? "text" : "password"}
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              placeholder="AIza..."
              className="w-full rounded-lg border border-slate-800 bg-slate-900 py-1.5 pl-2.5 pr-8 text-xs text-slate-100 placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
            />
            <button
              type="button"
              onClick={() => setShowKey((prev) => !prev)}
              aria-label={showKey ? "Hide API key" : "Show API key"}
              className="absolute right-2 text-slate-400 hover:text-slate-200"
            >
              {showKey ? (
                <EyeOff className="h-3.5 w-3.5" />
              ) : (
                <Eye className="h-3.5 w-3.5" />
              )}
            </button>
          </div>
        </div>

        <div>
          <label
            htmlFor="gemini-model"
            className="mb-1 block text-[11px] font-medium text-slate-300"
          >
            Gemini Model
          </label>
          <select
            id="gemini-model"
            value={selectedPreset}
            onChange={(e) => setSelectedPreset(e.target.value)}
            className="w-full rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-100 focus:border-indigo-500 focus:outline-none"
          >
            {QWERTY_MODEL_OPTIONS.map((opt) => (
              <option key={opt.id} value={opt.id}>
                {opt.label}
              </option>
            ))}
            <option value={CUSTOM_SENTINEL}>Custom model ID...</option>
          </select>

          {selectedPreset === CUSTOM_SENTINEL && (
            <input
              type="text"
              value={customModel}
              onChange={(e) => setCustomModel(e.target.value)}
              placeholder="e.g. gemini-2.5-flash"
              aria-label="Custom Gemini model identifier"
              className="mt-1.5 w-full rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-100 placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
            />
          )}
        </div>

        <button
          type="submit"
          className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-indigo-500"
        >
          {saveFeedback ? (
            <>
              <Check className="h-3.5 w-3.5" />
              {saveFeedback}
            </>
          ) : (
            "Save Settings"
          )}
        </button>
      </form>

      <div className="mt-3 border-t border-slate-800 pt-3">
        <button
          type="button"
          onClick={() => void handleToggleSidebar()}
          className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:bg-slate-800"
        >
          <PanelRight className="h-3.5 w-3.5 text-indigo-400" />
          Toggle Sidebar on Current Video
        </button>
        {tabFeedback && (
          <p className="mt-1.5 text-center text-[11px] text-slate-400">
            {tabFeedback}
          </p>
        )}
      </div>

      <section className="mt-3.5 border-t border-slate-800 pt-3">
        <h2 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
          Saved Lectures ({lectures.length})
        </h2>

        {lectures.length === 0 ? (
          <p className="rounded-lg border border-dashed border-slate-800 p-3 text-center text-[11px] text-slate-500">
            No lectures saved yet. Open a YouTube lecture and click Auto-Generate or
            press Alt+S.
          </p>
        ) : (
          <div className="qwerty-scroll max-h-48 space-y-2 overflow-y-auto pr-0.5">
            {lectures.map((lecture) => (
              <div
                key={lecture.videoId}
                className="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-900/80 p-2"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-medium text-slate-100">
                    {lecture.videoTitle}
                  </p>
                  <p className="text-[10px] text-slate-400">
                    {lecture.sections.length} sections
                  </p>
                </div>

                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    onClick={() => void handleOpenPdf(lecture.videoId)}
                    title="Open PDF / Notes"
                    className="inline-flex items-center gap-1 rounded bg-indigo-500/15 px-2 py-1 text-[10px] font-medium text-indigo-300 hover:bg-indigo-500/30"
                  >
                    <FileText className="h-3 w-3" />
                    Open PDF
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDeleteLecture(lecture.videoId)}
                    title="Delete lecture"
                    aria-label={`Delete ${lecture.videoTitle}`}
                    className="rounded p-1 text-slate-400 hover:bg-rose-500/15 hover:text-rose-300"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </main>
  );
}

const rootElement = document.getElementById("root");
if (rootElement) {
  createRoot(rootElement).render(
    <StrictMode>
      <PopupApp />
    </StrictMode>
  );
}
