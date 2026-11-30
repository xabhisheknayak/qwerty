import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "../index.css";

/**
 * Wave 0 placeholder printable notes viewer root.
 * Implemented in Wave 1D (`src/notes/notes.tsx`).
 */
function NotesPlaceholder() {
  return <main className="p-6 text-slate-900">Qwerty Lecture Notes</main>;
}

const rootElement = document.getElementById("root");
if (rootElement) {
  createRoot(rootElement).render(
    <StrictMode>
      <NotesPlaceholder />
    </StrictMode>
  );
}
