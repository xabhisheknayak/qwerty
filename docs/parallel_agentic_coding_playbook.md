# Parallel Agentic Coding Playbook (`ParaDev`) — Qwerty Edition

**Parallel Agentic Coding (ParaDev)** is the practice of splitting a software project into isolated, non-overlapping tracks so multiple AI coding agents can build, test, and verify features **simultaneously** without overwriting each other's files or breaking shared contracts.

This guide gives you the exact workflow, git worktree setup, task-splitting rules, and merge verification protocol for building **Qwerty** with parallel agents.

---

## 1. The 4 Golden Rules of Parallel Agentic Coding

1. **Contracts Before Code (Freeze Interfaces First):**
   Never launch parallel agents until shared TypeScript interfaces (`src/types/qwerty.ts`), database schemas (`src/lib/db.ts`), and `manifest.json` are written and committed.
2. **Disjoint File Ownership (Zero Overlap):**
   Two parallel agents must **never** edit the same file during the same wave. Every file in the repository belongs to at most one agent per wave.
3. **Effort-Level Routing (Smart Model Allocation):**
   * Use **`high`** (fast reasoning) for UI components, Tailwind styling, TipTap editor blocks, and CRUD forms.
   * Use **`xhigh`** (deep reasoning) for race conditions, Chrome MV3 message passing, YouTube SPA navigation, `<video>` frame buffering, and integration debugging.
4. **Gate Every Wave with Type-Checking:**
   No wave is complete until `npx tsc --noEmit` and `npm run build` pass with zero errors.

---

## 2. Isolating Parallel Agents (Two Methods)

### Method A: Directory-Scoped Parallel Sessions (Fastest — Single Repo)
Best when running 2–4 agents inside the same Antigravity workspace.
* All agents work in the same project folder (`qwerty/`).
* Enforced strictly via `AGENTS.md` (each agent is told: *"Edit ONLY files in your assigned directory"*).
* Zero branch merging required, but requires strict discipline not to touch shared files.

### Method B: Git Worktrees (Zero-Conflict Isolation — Pro Setup)
Best when agents need to run `npm run build` or modify configs independently without stepping on each other's working tree.

Run these commands from your `qwerty/` root to spin up 4 isolated folders on separate branches:

```bash
# 1. Commit Wave 0 foundation first
git add .
git commit -m "wave-0: foundation contracts and db"

# 2. Create 4 isolated worktrees for Wave 1
git worktree add ../qwerty-agent-a -b feat/ai-background
git worktree add ../qwerty-agent-b -b feat/youtube-capture
git worktree add ../qwerty-agent-c -b feat/sidebar-editor
git worktree add ../qwerty-agent-d -b feat/popup-pdf
```

Open each folder (`qwerty-agent-a`, `qwerty-agent-b`, etc.) in its own Antigravity agent window. When all 4 finish, merge them cleanly back into `main`:

```bash
cd ../qwerty
git merge feat/ai-background
git merge feat/youtube-capture
git merge feat/sidebar-editor
git merge feat/popup-pdf

# Clean up worktrees after merging
git worktree remove ../qwerty-agent-a
git worktree remove ../qwerty-agent-b
git worktree remove ../qwerty-agent-c
git worktree remove ../qwerty-agent-d
```

---

## 3. Parallel Execution Timeline for Qwerty

```text
TIME    WAVE 0 (1 Agent)          WAVE 1 (4 Parallel Agents)                 WAVE 2 (1 Integrator)
──────────────────────────────────────────────────────────────────────────────────────────────────
00:00   [Architect - high]
        • manifest.json
        • vite.config.ts
        • src/types/qwerty.ts
        • src/lib/db.ts
00:20   ──► Git Commit ─────────► [Agent A - xhigh]  gemini.ts + background
                                  [Agent B - xhigh]  videoCapture + ShadowDOM
                                  [Agent C - high]   SidebarApp + TipTap
                                  [Agent D - high]   Popup + Print PDF
00:55   ◄── All 4 Complete ───────┘
01:00   ───────────────────────────────────────────────────────────────────► [Integrator - xhigh]
                                                                             • Wire props & messages
                                                                             • Fix TS/Vite errors
                                                                             • Verify dist/ build
01:30   ──► DONE: Load dist/ in chrome://extensions/
```

---

## 4. Parallel Task Ticket Template

Whenever you assign a task to a parallel agent, structure your prompt using this 4-part ticket format so the agent never hallucinates or drifts out of scope:

```markdown
### AGENT TICKET: [Agent Name]
- **Mode:** [high | xhigh]
- **Read First:** `AGENTS.md`, `src/types/qwerty.ts`
- **Write Scope (ONLY touch these files):**
  - `path/to/file1.ts`
  - `path/to/file2.tsx`
- **Forbidden Scope:** Do NOT modify `manifest.json`, `vite.config.ts`, or `src/types/qwerty.ts`.
- **Inputs / Props Expected:** [Exact function signatures or props]
- **Outputs / Exports Required:** [Exact functions or components to export]
- **Done Criteria:** `npx tsc --noEmit` passes with 0 errors.
```

---

## 5. Handling Cross-Agent Dependencies Without Blocking

Often, **Agent C (Sidebar UI)** needs functions built by **Agent B (YouTube Capture)** (`captureCurrentFrame`, `captureAllSections`, `seekVideoTo`). Instead of making Agent C wait for Agent B:

1. **Define the Prop Interface in Wave 0** (`src/types/qwerty.ts`):
   ```typescript
   export interface CaptureBridge {
     getVideoId: () => string | null;
     seekVideoTo: (seconds: number) => void;
     captureCurrentFrame: () => Promise<{ dataUrl: string; timestampSeconds: number; timestampLabel: string }>;
     captureAllSections: (
       sections: LectureSection[],
       onProgress: (msg: string, pct: number) => void
     ) => Promise<LectureSection[]>;
   }
   ```
2. **Agent B** implements `CaptureBridge` in `src/content/videoCapture.ts`.
3. **Agent C** builds `<SidebarApp capture={captureBridge} />` against the `CaptureBridge` TypeScript interface.
4. Both agents compile independently with 100% type safety and snap together like Lego bricks in Wave 2.

---

## 6. Post-Merge Verification Protocol (Wave 2)

After parallel agents complete Wave 1, run these 4 checks before loading **Qwerty** into Chrome:

1. **Type Check:**
   ```bash
   npx tsc --noEmit
   ```
2. **Production Bundle Check:**
   ```bash
   npm run build
   ```
3. **Manifest V3 Asset Audit:**
   Verify that `dist/manifest.json` exists and every path referenced inside it (`service_worker`, `content_scripts`, `default_popup`, `web_accessible_resources`) resolves to an actual compiled file inside `dist/`.
4. **Zero-CDN Audit:**
   Search `dist/` for `http://` or `https://` inside `<script>` or `<link>` tags to confirm no external CDN dependencies slipped in (which Chrome Web Store / MV3 CSP blocks).