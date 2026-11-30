import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "../index.css";

/**
 * Wave 0 placeholder popup root.
 * Implemented in Wave 1D (`src/popup/popup.tsx`).
 */
function PopupPlaceholder() {
  return <main className="w-[320px] p-4 text-sm text-slate-900">Qwerty</main>;
}

const rootElement = document.getElementById("root");
if (rootElement) {
  createRoot(rootElement).render(
    <StrictMode>
      <PopupPlaceholder />
    </StrictMode>
  );
}
