import katexCss from "katex/dist/katex.min.css?inline";
import { StrictMode } from "react";
import { createRoot, type Root } from "react-dom/client";
import tailwindCss from "../index.css?inline";
import { SidebarApp } from "../sidebar/SidebarApp";
import { createCaptureBridge, getVideoId } from "./videoCapture";

const HOST_ID = "qwerty-shadow-host";
const KATEX_FONT_STYLE_ID = "qwerty-katex-fontfaces";

function normalizeShadowCss(rawCss: string): string {
  // YouTube sets html { font-size: 10px }; normalize rem -> px against a 16px base.
  const remNormalized = rawCss.replace(
    /(-?\d*\.?\d+)rem\b/g,
    (_match, num: string) => `${Number(num) * 16}px`
  );

  return remNormalized.replace(
    /url\((['"]?)([^)'"]+)\1\)/g,
    (full, quote: string, assetPath: string) => {
      if (/^(data:|https?:|chrome-extension:)/i.test(assetPath)) {
        return full;
      }
      const cleaned = assetPath.replace(/^(\.\/|\/)+/, "");
      const resolved =
        typeof chrome !== "undefined" && chrome.runtime?.getURL
          ? chrome.runtime.getURL(cleaned)
          : assetPath;
      return `url(${quote}${resolved}${quote})`;
    }
  );
}

/**
 * Registers KaTeX `@font-face` rules on the document root as well as inside the
 * Shadow DOM because Chromium can ignore `@font-face` declared only in ShadowRoot.
 */
function ensureDocumentKatexFonts(normalizedKatexCss: string): void {
  if (!document.head || document.getElementById(KATEX_FONT_STYLE_ID)) {
    return;
  }
  const fontFaceBlocks = normalizedKatexCss.match(/@font-face\s*\{[^}]*\}/g);
  if (!fontFaceBlocks || fontFaceBlocks.length === 0) {
    return;
  }
  const fontStyle = document.createElement("style");
  fontStyle.id = KATEX_FONT_STYLE_ID;
  fontStyle.textContent = fontFaceBlocks.join("\n");
  document.head.appendChild(fontStyle);
}

function attachHostToActiveRoot(host: HTMLElement): void {
  const target = document.fullscreenElement || document.body;
  if (target && host.parentElement !== target) {
    target.appendChild(host);
  }
}

function mountQwerty(): void {
  if (!document.body || document.getElementById(HOST_ID)) {
    return;
  }

  const host = document.createElement("div");
  host.id = HOST_ID;
  host.style.position = "fixed";
  host.style.top = "0";
  host.style.right = "0";
  host.style.width = "0";
  host.style.height = "0";
  host.style.zIndex = "2147483647";
  host.style.fontSize = "16px";

  const shadowRoot = host.attachShadow({ mode: "open" });

  const normalizedKatexCss = normalizeShadowCss(katexCss);
  ensureDocumentKatexFonts(normalizedKatexCss);

  const styleEl = document.createElement("style");
  styleEl.textContent = [
    ":host { all: initial; font-size: 16px; }",
    normalizeShadowCss(tailwindCss),
    normalizedKatexCss
  ].join("\n");
  shadowRoot.appendChild(styleEl);

  const appRootEl = document.createElement("div");
  appRootEl.style.fontFamily =
    "system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";

  // Prevent typing inside the Shadow DOM (e.g. f, m, k, space, digits) from
  // bubbling out to YouTube's global player keyboard shortcut handlers.
  const stopYouTubeShortcutLeak = (event: KeyboardEvent) => {
    if (event.altKey && event.code === "KeyS") {
      return;
    }
    event.stopPropagation();
  };
  appRootEl.addEventListener("keydown", stopYouTubeShortcutLeak);
  appRootEl.addEventListener("keyup", stopYouTubeShortcutLeak);
  appRootEl.addEventListener("keypress", stopYouTubeShortcutLeak);

  shadowRoot.appendChild(appRootEl);

  attachHostToActiveRoot(host);

  const captureBridge = createCaptureBridge();
  const reactRoot: Root = createRoot(appRootEl);

  const renderForCurrentRoute = () => {
    attachHostToActiveRoot(host);
    const isWatchPage = window.location.pathname === "/watch";
    const videoId = isWatchPage ? getVideoId() : null;
    reactRoot.render(
      <StrictMode>
        <SidebarApp capture={captureBridge} videoId={videoId} />
      </StrictMode>
    );
  };

  renderForCurrentRoute();

  const handleFullscreenChange = () => {
    attachHostToActiveRoot(host);
  };

  document.addEventListener("fullscreenchange", handleFullscreenChange);
  document.addEventListener("webkitfullscreenchange", handleFullscreenChange);

  window.addEventListener("yt-navigate-finish", renderForCurrentRoute);
  window.addEventListener("popstate", renderForCurrentRoute);
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", mountQwerty, { once: true });
} else {
  mountQwerty();
}
