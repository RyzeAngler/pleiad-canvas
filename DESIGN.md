# DESIGN.md — Pleiad Canvas UI/UX Design System

> **For Coding Agents**: This document is the single source of truth for Pleiad Canvas UI/UX styling, layout invariants, accessibility, interaction behavior, and copy standards. Follow these rules whenever creating or modifying styles, components, user-facing strings, or UI state transitions.

---

## 1. Visual Identity & Design Philosophy

* **Product Purpose**: An AI-assisted e-commerce creative studio for product imagery and copywriting (Chinese product UI; canonical headline `"创作商品图片与文案"`).
* **Aesthetic Direction (UI 43 · AI-Native Light Editorial)**: Built around a **Slate light-gray canvas**, **crisp white content cards**, and **Violet 600 brand accents**, prioritizing calm whitespace and subtle hierarchy.
* **Content First**: Generated imagery, copy, and the conversation stream always own the visual focus. Never clutter the viewport with heavy decorative cards, saturated banners, or permanent instructional chrome.

---

## 2. Design Tokens & Color System

All visual tokens live in a single canonical file: [frontend/src/styles/tokens.css](frontend/src/styles/tokens.css), consumed by [frontend/src/styles/global.css](frontend/src/styles/global.css). **Never hardcode undocumented hex colors or ad-hoc radii in feature CSS.**

### 2.1 Ink & Surface Scale

| Role | Token | Value | Usage |
| :--- | :--- | :--- | :--- |
| Primary ink | `--ink` | `#0f172a` | Headings, primary copy, high-contrast control labels |
| Secondary ink | `--ink-secondary` | `#334155` | Supporting copy, form labels, secondary text |
| Muted ink | `--muted` | `#64748b` | Metadata, timestamps, completed activity summaries, plain duration text |
| Subtle ink | `--ink-subtle` | `#94a3b8` | Placeholders and low-priority metadata |
| App canvas | `--bg-canvas` | `#f8fafc` | Global page background |
| Primary surface | `--surface` | `#ffffff` | Cards, message surfaces, editors, modals, inputs |
| Soft surface | `--surface-soft` | `#f1f5f9` | Quiet button hover, subtle pills |
| Subtle surface | `--surface-subtle` | `#f8fafc` | Low-emphasis collapsible or preview sections |
| Media stage | `--surface-stage` | `#eef2f7` | Image canvas and comparison backdrop |

### 2.2 Brand, Focus, Borders & Elevation

| Role | Token | Value | Usage |
| :--- | :--- | :--- | :--- |
| Brand accent | `--accent` | `#7c3aed` | `.primary` / `.send` actions, user bubbles, active borders, annotation pins |
| Brand hover | `--accent-hover` | `#6d28d9` | Primary button hover, link hover |
| Brand soft | `--accent-soft` | `#ede9fe` | Standard button hover background, light selection tint |
| Brand border | `--accent-border` | `#c4b5fd` | Standard button hover border, active outlines |
| Focus ring | `--focus` | `#8b5cf6` | `:focus-visible` `2px` outline |
| Structural divider | `--line` | `#e2e8f0` | Card borders, header bottom rule, flat side-pane dividers |
| Control border | `--control-line` | `#cbd5e1` | Default button and input borders |
| Elevation | `--shadow-card` / `--shadow-md` / `--shadow-lg` / `--shadow-ring` | Defined in `tokens.css` | Card lift, skip links/popovers, modals, and purple focus ring |

### 2.3 Semantic Status & Restraint Rules

| Status | Foreground / Border Token | Soft Background Token | Usage Rules |
| :--- | :--- | :--- | :--- |
| Success | `--success` (`#15803d`) | `--success-soft` (`#dcfce7`) | Reserve for explicit save or probe confirmations. **Do not stack green checkmarks on routine completed activity lines; keep completed summaries in `--muted`.** |
| Warning | `--warning` (`#b45309`) | `--warning-soft` (`#fef3c7`) / `--warning-border` (`#fde68a`) | Pending human confirmation, read-only banners, quota/access notices |
| Danger | `--danger` (`#be123c`) | `--danger-soft` (`#ffe4e6`) | Real failures (`role="alert"`), destructive confirmations; never mask real errors as success |
| Info | `--info` (`#2563eb`) | `--info-soft` (`#dbeafe`) | Active guidance or informational status banners |

---

## 3. Typography & Hierarchy

* **Font Stack**: `Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif` with `font-synthesis: none` for clean Chinese/Latin mixed rendering.
* **Type Scale**:
  * Page title `h1`: `28px`, `font-weight: 600`, `letter-spacing: -0.7px`
  * Section heading `h2`: `18px`, `font-weight: 600`
  * Card heading `h3`: `15px`, `font-weight: 600`
  * Body & activity summary: `14px`, `line-height: 1.6` (standalone copy editor may use `16px` for long-form comfort)
  * Controls & activity detail lines: `13px`, `line-height: 1.5`
  * Captions / metadata (`small`): `12px`, `--muted`
* **Overflow Defense**: Apply `overflow-wrap: anywhere` on paragraphs, and `min-width: 0; max-width: 100%` on inputs, textareas, selects, and flex/grid children so long titles or narrow viewports never cause horizontal overflow.

---

## 4. Layout Architecture & Responsive Breakpoints

### 4.1 Workspace Geometry
1. **Single-Column Conversation Flow**: Replace legacy multi-pane drawers with a unified vertical stream: top header, right-aligned user bubbles, centered assistant responses, inline activity groups placed between assistant explanations, and a dedicated composer area with reserved space at the bottom. The conversation pane owns its scroll container; **`body` must never double-scroll**, and the composer must never overlap scrolling content.
2. **Subtask Side Pane**: Anchors flush beneath the header (`64px` desktop, `52px` mobile) with a clean flat divider. Starting at `701px`, the side pane, main stream, and composer share width variables so the side pane **never obscures the main composer or send button**. The side pane is strictly read-only (no independent prompt composer).
3. **Standalone Copy & Preview Editor**: Sits below the top header with an approximate **60% / 40%** copy-to-preview split. Focus mode hides the preview pane to expand writing width. Thumbnail strips center at ~`148px`.
4. **True Aspect-Ratio Media**: Hero and generated artworks always render at their full original aspect ratio without stretching or cropping so pixel-level point/box annotation coordinates map accurately to source images.

### 4.2 Responsive & Zero-Overflow Gate
* **Minimum Supported Width**: `320px` (`body { min-width: 320px; }`).
* **Required Breakpoints**: `320px`, `390px`, `768px`, `1024px`, `1280px`, `1440px`, plus short landscape viewports (e.g., `844×390`).
* **Hard Invariant**: Every breakpoint must maintain `document.documentElement.scrollWidth === window.innerWidth` (zero horizontal overflow). On narrow mobile screens (`320px` / `390px`), annotation popovers fall back into document flow, and drawer close buttons plus composer edges stay fully inside the viewport.

---

## 5. Radii, Icons & Motion

* **Border Radii**:
  * Small tags/tooltips: `--radius-sm` (`8px`)
  * Buttons, inputs, selects: `--radius-control` (`12px`)
  * Content cards, artwork preview containers: `--radius-card` (`16px`)
  * Large modals and launch containers: `--radius-lg` (`20px`)
  * Chat message bubbles: keep a `4px` directional corner pointing toward the sender
* **Iconography**:
  * Use `@phosphor-icons/react` exclusively (`button > svg` keeps `flex-shrink: 0`).
  * Never substitute raw ASCII characters, emoji, or hand-drawn placeholders for action icons.
  * Represent AI identity with a purple gradient mark and subtask entry points with a single purple diamond indicator.
* **Motion & Reduced-Motion Support**:
  * Standard curve: `--ease-out` (`cubic-bezier(0.23, 1, 0.32, 1)`), color/border/shadow transitions at `160ms ease`, active press feedback at `140ms var(--ease-out)` (`transform: scale(0.98)`).
  * Active three-dot pulse delays: `0s / 0.2s / 0.4s`.
  * **Mandatory Accessibility Fallback**: Provide `@media (prefers-reduced-motion: reduce)` rules that disable non-essential animations (`animation: none`) and transitions.

---

## 6. Core Component & Interaction Invariants

1. **Button Hierarchy**:
   * Primary / send (`.primary`, `.send`): `--accent` fill with white ink.
   * Active stop button (`.send.stop`): `#0f172a` fill with white ink.
   * Default button: `--surface` with `--control-line` border.
   * Quiet action (`.quiet`): borderless muted text shifting to `--surface-soft` on hover.
   * Icon button (`.icon-button`): fixed `34×34px`, borderless transparent.
   * Disabled state: `opacity: 0.42`, `cursor: not-allowed`.
2. **Modals, Drawers & Focus Restoration**:
   * All dialogs and overlays must close via `Escape`.
   * On close, **restore focus to the triggering control**, remove `inert` from the main region, and preserve conversation scroll position, text selection, and unsent composer drafts.
   * Background SSE updates, side-pane toggles, or run completions must never wipe the user's active composer draft or cursor selection.
3. **Inline Activity Grouping**:
   * Group tool calls and collaboration events **inline between assistant explanations** with transparent backgrounds and zero enclosing card borders; during execution, update only the active group's latest action.
   * Expanded groups render semantic tool actions, context compaction, and real errors with a thin left vertical rule and indented text; expanded state persists across terminal transitions (`completed` / `failed`).
   * If a subtask has only a final message and no collapsible steps, show plain elapsed duration text **without rendering a dead chevron**.
4. **Reference Assets vs. Generated Artworks**:
   * User-uploaded reference photos and normalized copies are **read-only inputs** (preview, cite, download original only). They **must never be labeled `V1`, annotated as deliverables, or mixed into delivery ZIP exports**. Only actual generated outputs enter artwork cards and increment version numbers.
5. **Persistent Error & Status Alerts**:
   * Validation errors, authentication failures (`401`), authorization errors (`403`), and save failures (`role="alert"`) must remain visible until the user initiates a new explicit action (re-submit, close dialog, or navigate). **Never attach transient flags like `submitting` to a `useEffect` that clears `error`.**

---

## 7. Accessibility (A11y)

* **Semantic HTML & ARIA First**: Use native `<button>`, `<a>`, `<dialog>`, `<label>`, `<summary>`, and explicit ARIA roles (`role="alert"`, `role="status"`, `aria-label`) so both assistive tech and Playwright (`getByRole` / `getByLabel`) target controls reliably.
* **Keyboard & Touch**: Uniform `:focus-visible` outline (`2px solid var(--focus)`, `outline-offset: 2px`), `.sr-only` screen-reader helpers, `.skip` skip-to-content link, `min-height: 32px` tap targets, and `touch-action: manipulation`.

---

## 8. Copywriting & Do / Don't Checklist

* **User-Facing Language**: Product copy in Pleiad Canvas is natural, restrained Chinese tailored to e-commerce creative work (e.g., `"创作商品图片与文案"`).
* **Quiet by Default**: Show status messaging only for uploads, connection disruptions, errors, and explicit action receipts. Omit permanent keyboard-shortcut legends, annotation tutorials, and `"connected"` noise badges.

| Do | Don't |
| :--- | :--- |
| Show clear, domain-natural errors (e.g., `"账号或密码不正确"`, `"当前配置只读，无法保存"`) | Expose `SDK`, `SQLite`, `StackTrace`, `Token`, `Revision`, `ASGITransport`, or raw JSON payloads in the UI |
| Render only wired product capabilities and real event-derived durations | Ship fake placeholder buttons (e.g., unwired voice/account triggers) or hardcoded durations |
| Keep completed activity lines calm in `--muted` | Stack green check icons or raw polling/step logs next to every finished activity |
| Separate read-only reference uploads from versioned generated outputs | Count uploaded reference photos as `V1` or mix them into generated delivery exports |
