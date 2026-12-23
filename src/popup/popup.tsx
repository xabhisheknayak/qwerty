import {
  Activity,
  Check,
  Eye,
  EyeOff,
  FileText,
  KeyRound,
  PanelRight,
  RefreshCw,
  Trash2
} from "lucide-react";
import { StrictMode, useCallback, useEffect, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import "../index.css";
import { deleteLecture, listLectures } from "../lib/db";
import { checkAllModelsQuota, listAvailableGeminiModels } from "../lib/gemini";
import {
  DEFAULT_MODEL,
  QWERTY_MODEL_OPTIONS,
  type ChromeMessage,
  type GeminiModelInfo,
  type LectureRecord,
  type MessageResponse,
  type ModelQuotaCheckResult,
  type ModelQuotaStatus
} from "../types/qwerty";

const CUSTOM_SENTINEL = "__custom__";

function getQuotaBadgeClass(status: ModelQuotaStatus): string {
  switch (status) {
    case "available":
      return "border-qwerty-sage/40 bg-qwerty-sageSurface text-qwerty-sage";
    case "high_demand":
      return "border-qwerty-goldBorder bg-qwerty-warnSurface text-qwerty-gold";
    case "rate_limited":
    case "tier_restricted":
    case "unavailable":
    case "invalid_key":
    case "error":
      return "border-qwerty-dangerBorder bg-qwerty-dangerSurface text-qwerty-danger";
  }
}

function getQuotaBadgeLabel(item: ModelQuotaCheckResult): string {
  switch (item.status) {
    case "available":
      return item.latencyMs ? `OK · ${item.latencyMs}ms` : "OK";
    case "high_demand":
      return "503 High Demand";
    case "rate_limited":
      return item.retryAfterSeconds ? `429 · ${item.retryAfterSeconds}s` : "429 Quota";
    case "tier_restricted":
      return "403 Tier";
    case "unavailable":
      return "404 N/A";
    case "invalid_key":
      return "Bad Key";
    case "error":
      return item.httpStatus ? `HTTP ${item.httpStatus}` : "Error";
  }
}

function PopupApp() {
  const [apiKey, setApiKey] = useState("");
  const [showKey, setShowKey] = useState(false);
  const [selectedPreset, setSelectedPreset] = useState<string>(DEFAULT_MODEL);
  const [customModel, setCustomModel] = useState("");
  const [savedModel, setSavedModel] = useState<string>(DEFAULT_MODEL);
  const [liveModels, setLiveModels] = useState<GeminiModelInfo[]>([]);
  const [isLoadingModels, setIsLoadingModels] = useState(false);
  const [modelsFeedback, setModelsFeedback] = useState<string | null>(null);
  const [quotaResults, setQuotaResults] = useState<ModelQuotaCheckResult[]>([]);
  const [isCheckingQuota, setIsCheckingQuota] = useState(false);
  const [quotaFeedback, setQuotaFeedback] = useState<string | null>(null);
  const [saveFeedback, setSaveFeedback] = useState<string | null>(null);
  const [tabFeedback, setTabFeedback] = useState<string | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState<boolean>(true);
  const [lectures, setLectures] = useState<LectureRecord[]>([]);

  const modelOptions = useMemo(() => {
    const merged = new Map<string, string>();
    for (const opt of QWERTY_MODEL_OPTIONS) {
      merged.set(opt.id, opt.label);
    }
    for (const live of liveModels) {
      if (!merged.has(live.id)) {
        merged.set(live.id, `${live.displayName} (${live.id})`);
      }
    }
    return Array.from(merged.entries()).map(([id, label]) => ({ id, label }));
  }, [liveModels]);

  const loadData = useCallback(async () => {
    try {
      const stored = await chrome.storage.local.get({
        apiKey: "",
        model: DEFAULT_MODEL,
        sidebarOpen: true
      });
      const storedKey = typeof stored.apiKey === "string" ? stored.apiKey : "";
      const rawStoredModel =
        typeof stored.model === "string" && stored.model.trim()
          ? stored.model.trim().replace(/^models\//i, "").replace(/^gemini-4-argon$/i, "gemini-4-carbon")
          : DEFAULT_MODEL;
      const storedModel = rawStoredModel || DEFAULT_MODEL;

      setApiKey(storedKey);
      setSavedModel(storedModel);
      setSidebarOpen(typeof stored.sidebarOpen === "boolean" ? stored.sidebarOpen : true);
      if (QWERTY_MODEL_OPTIONS.some((opt) => opt.id === storedModel)) {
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
      ? customModel.trim().replace(/^models\//i, "").replace(/^gemini-4-argon$/i, "gemini-4-carbon") || DEFAULT_MODEL
      : selectedPreset;

  const handleFetchModels = async () => {
    setModelsFeedback(null);
    if (!apiKey.trim()) {
      setModelsFeedback("Enter your Gemini API key first.");
      return;
    }
    setIsLoadingModels(true);
    try {
      const available = await listAvailableGeminiModels(apiKey);
      setLiveModels(available);
      if (available.length === 0) {
        setModelsFeedback("No generateContent Gemini models returned for this key.");
      } else {
        setModelsFeedback(`Loaded ${available.length} available models for your key.`);
        if (selectedPreset === CUSTOM_SENTINEL && available.some((m) => m.id === effectiveModel)) {
          setSelectedPreset(effectiveModel);
          setCustomModel("");
        }
      }
    } catch (err) {
      setModelsFeedback(err instanceof Error ? err.message : "Failed to load models.");
    } finally {
      setIsLoadingModels(false);
    }
  };

  const handleCheckQuota = async () => {
    setQuotaFeedback(null);
    if (!apiKey.trim()) {
      setQuotaFeedback("Enter your Gemini API key first.");
      return;
    }
    setIsCheckingQuota(true);
    try {
      const targetModels = [
        effectiveModel,
        ...modelOptions.map((opt) => opt.id)
      ];
      const results = await checkAllModelsQuota(apiKey, targetModels);
      setQuotaResults(results);
      const okCount = results.filter((item) => item.status === "available").length;
      setQuotaFeedback(`${okCount}/${results.length} checked models ready right now.`);
    } catch (err) {
      setQuotaFeedback(err instanceof Error ? err.message : "Failed to check model quota.");
    } finally {
      setIsCheckingQuota(false);
    }
  };

  const handleSelectModel = (modelId: string) => {
    if (modelOptions.some((opt) => opt.id === modelId)) {
      setSelectedPreset(modelId);
      setCustomModel("");
    } else {
      setSelectedPreset(CUSTOM_SENTINEL);
      setCustomModel(modelId);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await chrome.storage.local.set({
        apiKey: apiKey.trim(),
        model: effectiveModel
      });
      setSavedModel(effectiveModel);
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
      const response = (await chrome.tabs.sendMessage(
        activeTab.id,
        msg
      )) as MessageResponse<{ open: boolean }> | undefined;
      if (response?.ok && typeof response.data?.open === "boolean") {
        setSidebarOpen(response.data.open);
        setTabFeedback(
          response.data.open ? "Sidebar reopened." : "Sidebar minimized."
        );
      } else {
        setTabFeedback("Toggled Qwerty sidebar.");
      }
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
    <main className="w-[320px] bg-qwerty-bg p-3.5 text-qwerty-text">
      <header className="mb-3 flex items-center justify-between border-b border-qwerty-border pb-2.5">
        <div className="flex items-center gap-2">
          <div className="flex h-7 w-7 items-center justify-center rounded-full bg-qwerty-accent text-xs font-bold text-qwerty-text">
            Q
          </div>
          <div>
            <h1 className="text-sm font-bold text-qwerty-text">Qwerty Settings</h1>
            <p className="text-[11px] text-qwerty-muted">BYOK Gemini &amp; Notebook</p>
          </div>
        </div>
      </header>

      <form onSubmit={(e) => void handleSaveSettings(e)} className="space-y-2.5">
        <div>
          <label
            htmlFor="gemini-api-key"
            className="mb-1 flex items-center gap-1 text-[11px] font-medium text-qwerty-text"
          >
            <KeyRound className="h-3 w-3 text-qwerty-accent" />
            Gemini API Key
          </label>
          <div className="relative flex items-center">
            <input
              id="gemini-api-key"
              type={showKey ? "text" : "password"}
              autoComplete="off"
              data-lpignore="true"
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              placeholder="AIza... or AQ..."
              className="w-full rounded-lg border border-qwerty-border bg-qwerty-recessed py-1.5 pl-2.5 pr-8 text-xs text-qwerty-text placeholder-qwerty-subtle focus:border-qwerty-accent focus:outline-none"
            />
            <button
              type="button"
              onClick={() => setShowKey((prev) => !prev)}
              aria-label={showKey ? "Hide API key" : "Show API key"}
              className="absolute right-2 text-qwerty-muted hover:text-qwerty-text"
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
          <div className="mb-1 flex items-center justify-between gap-2">
            <label
              htmlFor="gemini-model"
              className="block text-[11px] font-medium text-qwerty-text"
            >
              Gemini Model
            </label>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void handleFetchModels()}
                disabled={isLoadingModels || isCheckingQuota}
                className="inline-flex items-center gap-1 text-[10px] font-medium text-qwerty-gold hover:underline disabled:opacity-60"
              >
                <RefreshCw className={`h-2.5 w-2.5 ${isLoadingModels ? "animate-spin" : ""}`} />
                {isLoadingModels ? "Loading..." : "Check Models"}
              </button>
              <button
                type="button"
                onClick={() => void handleCheckQuota()}
                disabled={isCheckingQuota || isLoadingModels}
                className="inline-flex items-center gap-1 text-[10px] font-medium text-qwerty-sage hover:underline disabled:opacity-60"
              >
                <Activity className={`h-2.5 w-2.5 ${isCheckingQuota ? "animate-pulse" : ""}`} />
                {isCheckingQuota ? "Probing..." : "Live Quota"}
              </button>
            </div>
          </div>
          <select
            id="gemini-model"
            value={selectedPreset}
            onChange={(e) => setSelectedPreset(e.target.value)}
            className="w-full rounded-lg border border-qwerty-border bg-qwerty-recessed px-2.5 py-1.5 text-xs text-qwerty-text focus:border-qwerty-accent focus:outline-none"
          >
            {modelOptions.map((opt) => (
              <option key={opt.id} value={opt.id}>
                {opt.label}
              </option>
            ))}
            <option value={CUSTOM_SENTINEL}>Custom model ID...</option>
          </select>

          {modelsFeedback && (
            <p className="mt-1 text-[10px] text-qwerty-gold">{modelsFeedback}</p>
          )}
          {quotaFeedback && (
            <p className="mt-1 text-[10px] text-qwerty-sage">{quotaFeedback}</p>
          )}

          {quotaResults.length > 0 && (
            <div className="mt-1.5 rounded-lg border border-qwerty-border bg-qwerty-surface p-2">
              <div className="qwerty-scroll max-h-36 space-y-1.5 overflow-y-auto pr-0.5">
                {quotaResults.map((item) => (
                  <div
                    key={item.modelId}
                    className="flex items-start justify-between gap-2 rounded border border-qwerty-border bg-qwerty-recessed px-2 py-1"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate font-mono text-[10px] text-qwerty-text">
                          {item.modelId}
                        </span>
                        <span
                          className={`shrink-0 rounded border px-1 py-0.5 text-[9px] font-medium ${getQuotaBadgeClass(item.status)}`}
                        >
                          {getQuotaBadgeLabel(item)}
                        </span>
                      </div>
                      <p className="truncate text-[9px] text-qwerty-muted" title={item.summary}>
                        {item.summary}
                        {item.quotaMetric ? ` (${item.quotaMetric})` : ""}
                      </p>
                    </div>
                    {item.status === "available" && effectiveModel !== item.modelId && (
                      <button
                        type="button"
                        onClick={() => handleSelectModel(item.modelId)}
                        className="shrink-0 rounded border border-qwerty-goldBorder bg-qwerty-goldSurface px-1.5 py-0.5 text-[9px] font-medium text-qwerty-gold hover:border-qwerty-gold"
                      >
                        Use
                      </button>
                    )}
                  </div>
                ))}
              </div>
              <p className="mt-1.5 text-[9px] leading-tight text-qwerty-subtle">
                Probes 1 minimal request per model. Exact RPM/RPD counters are only visible in Google AI Studio.
              </p>
            </div>
          )}

          {selectedPreset === CUSTOM_SENTINEL && (
            <div className="mt-1.5 space-y-1">
              <input
                type="text"
                autoComplete="off"
                data-lpignore="true"
                value={customModel}
                onChange={(e) => setCustomModel(e.target.value)}
                placeholder="e.g. gemini-3.8-flash"
                aria-label="Custom Gemini model identifier"
                className="w-full rounded-lg border border-qwerty-border bg-qwerty-recessed px-2.5 py-1.5 text-xs text-qwerty-text placeholder-qwerty-subtle focus:border-qwerty-accent focus:outline-none"
              />
              <button
                type="button"
                onClick={() => {
                  setSelectedPreset(DEFAULT_MODEL);
                  setCustomModel("");
                }}
                className="text-[10px] text-qwerty-gold hover:underline"
              >
                Reset to {DEFAULT_MODEL}
              </button>
            </div>
          )}

          <p className="mt-1 text-[10px] text-qwerty-muted">
            Active saved model: <span className="font-mono text-qwerty-gold">{savedModel}</span>
            {savedModel !== effectiveModel && (
              <span className="ml-1 text-qwerty-accentHover">(unsaved — click Save Settings)</span>
            )}
          </p>
        </div>

        <button
          type="submit"
          className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-qwerty-accent px-3 py-1.5 text-xs font-semibold text-qwerty-text transition hover:bg-qwerty-accentHover"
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

      <div className="mt-3 border-t border-qwerty-border pt-3">
        <button
          type="button"
          onClick={() => void handleToggleSidebar()}
          className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-qwerty-borderStrong bg-qwerty-surface px-3 py-1.5 text-xs font-medium text-qwerty-text transition hover:bg-qwerty-border"
        >
          <PanelRight className="h-3.5 w-3.5 text-qwerty-gold" />
          {sidebarOpen
            ? "Hide Sidebar on Current Video"
            : "Reopen Sidebar on Current Video"}
        </button>
        {tabFeedback && (
          <p className="mt-1.5 text-center text-[11px] text-qwerty-muted">
            {tabFeedback}
          </p>
        )}
      </div>

      <section className="mt-3.5 border-t border-qwerty-border pt-3">
        <h2 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-qwerty-muted">
          Saved Lectures ({lectures.length})
        </h2>

        {lectures.length === 0 ? (
          <p className="rounded-lg border border-dashed border-qwerty-borderStrong bg-qwerty-surface p-3 text-center text-[11px] text-qwerty-muted">
            No lectures saved yet. Open a YouTube lecture and click Auto-Generate or
            press Alt+S.
          </p>
        ) : (
          <div className="qwerty-scroll max-h-48 space-y-2 overflow-y-auto pr-0.5">
            {lectures.map((lecture) => (
              <div
                key={lecture.videoId}
                className="flex items-center justify-between gap-2 rounded-lg border border-qwerty-border bg-qwerty-surface p-2"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-medium text-qwerty-text">
                    {lecture.videoTitle}
                  </p>
                  <p className="text-[10px] text-qwerty-muted">
                    {lecture.sections.length} sections
                  </p>
                </div>

                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    onClick={() => void handleOpenPdf(lecture.videoId)}
                    title="Open PDF / Notes"
                    className="inline-flex items-center gap-1 rounded border border-qwerty-goldBorder bg-qwerty-goldSurface px-2 py-1 text-[10px] font-medium text-qwerty-gold hover:border-qwerty-gold hover:bg-qwerty-border"
                  >
                    <FileText className="h-3 w-3" />
                    Open PDF
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDeleteLecture(lecture.videoId)}
                    title="Delete lecture"
                    aria-label={`Delete ${lecture.videoTitle}`}
                    className="rounded p-1 text-qwerty-muted hover:bg-qwerty-dangerSurface hover:text-qwerty-danger"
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
