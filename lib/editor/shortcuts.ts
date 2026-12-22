export type ShortcutAction =
  | "playPause"
  | "undo"
  | "redo"
  | "copyCaptions"
  | "pasteCaptions"
  | "toggleLegacyTyping"
  | "toggleSinglish"
  | "openShortcuts";

export type ShortcutDefinition = Readonly<{ action: ShortcutAction; label: string; group: string; combo: string }>;

/** "Mod" is Ctrl on Windows and Linux, Cmd on Mac. */
export const SHORTCUTS: readonly ShortcutDefinition[] = [
  { action: "playPause", label: "Play or pause", group: "Playback", combo: "Space" },
  { action: "undo", label: "Undo", group: "Editing", combo: "Mod+Z" },
  { action: "redo", label: "Redo", group: "Editing", combo: "Mod+Shift+Z" },
  { action: "copyCaptions", label: "Copy selected captions", group: "Editing", combo: "Mod+C" },
  { action: "pasteCaptions", label: "Paste captions at the playhead", group: "Editing", combo: "Mod+V" },
  { action: "toggleLegacyTyping", label: "Type with the legacy FM layout", group: "Typing", combo: "Alt+Shift+F" },
  { action: "toggleSinglish", label: "Type Sinhala with English letters (Singlish)", group: "Typing", combo: "Alt+Shift+S" },
  { action: "openShortcuts", label: "Show keyboard shortcuts", group: "Help", combo: "Shift+?" },
];

/** Keys that work only in a place and cannot be changed. Shown on the page so everything is in one list. */
export const FIXED_SHORTCUTS: ReadonlyArray<Readonly<{ combo: string; label: string; group: string; alsoFor?: ShortcutAction }>> = [
  // Shown in the Redo row, as a second key for the same thing.
  { combo: "Mod+Y", label: "Redo", group: "Editing", alsoFor: "redo" },
  { combo: "Delete", label: "Delete the selected caption", group: "Editing" },
  { combo: "Escape", label: "Clear a range selection", group: "Editing" },
  { combo: "ArrowLeft / ArrowRight", label: "On a timeline caption: go to the previous or next caption", group: "Timeline" },
  { combo: "Alt+ArrowLeft / ArrowRight", label: "On a timeline caption: nudge by 30 ms (hold Shift for 300 ms)", group: "Timeline" },
  { combo: "Shift+ArrowLeft / ArrowRight", label: "On a timeline caption: extend the range", group: "Timeline" },
  { combo: "S", label: "On a timeline caption: split at the playhead", group: "Timeline" },
  { combo: "M", label: "On a timeline caption: merge with the next", group: "Timeline" },
  { combo: "D", label: "On a timeline caption: duplicate", group: "Timeline" },
];

export type Bindings = Readonly<Record<ShortcutAction, string>>;
export type Overrides = Readonly<Partial<Record<ShortcutAction, string>>>;

export const DEFAULT_BINDINGS: Bindings = Object.fromEntries(
  SHORTCUTS.map((shortcut) => [shortcut.action, shortcut.combo]),
) as Bindings;

type KeyLike = Pick<KeyboardEvent, "key" | "code" | "ctrlKey" | "metaKey" | "altKey" | "shiftKey">;

const MODIFIER_KEYS = new Set(["Control", "Meta", "Alt", "Shift", "AltGraph", "OS"]);

/** The key part only, so the same physical key matches on any keyboard layout. */
function keyName(event: Pick<KeyboardEvent, "key" | "code">): string | null {
  if (MODIFIER_KEYS.has(event.key)) return null;
  if (event.code.startsWith("Key")) return event.code.slice(3);
  if (event.code.startsWith("Digit")) return event.code.slice(5);
  if (event.code === "Space" || event.key === " ") return "Space";
  return event.key.length === 1 ? event.key.toUpperCase() : event.key;
}

/** Turns a key press into the text form used everywhere, such as "Mod+Shift+Z". Null while only a modifier is held. */
export function comboFromEvent(event: KeyLike): string | null {
  const key = keyName(event);
  if (!key) return null;
  const parts: string[] = [];
  if (event.ctrlKey || event.metaKey) parts.push("Mod");
  if (event.altKey) parts.push("Alt");
  // "?" already needs Shift to type, and is written as Shift+? so it reads the same everywhere.
  if (event.shiftKey) parts.push("Shift");
  parts.push(key);
  return parts.join("+");
}

export function matchShortcut(bindings: Bindings, event: KeyLike): ShortcutAction | null {
  const combo = comboFromEvent(event);
  if (!combo) return null;
  return (Object.keys(bindings) as ShortcutAction[]).find((action) => bindings[action] === combo) ?? null;
}

const RESERVED = new Set(["Mod+Y", "Delete", "Escape", "Tab", "Enter", "Backspace"]);

export type BindingCheck = Readonly<{ ok: true } | { ok: false; reason: string }>;

/** Whether `combo` can be given to `action`. */
export function checkBinding(bindings: Bindings, action: ShortcutAction, combo: string): BindingCheck {
  if (RESERVED.has(combo)) return { ok: false, reason: `${prettyCombo(combo)} is used by the editor and cannot be changed.` };
  const parts = combo.split("+");
  const key = parts[parts.length - 1];
  const hasModifier = parts.length > 1 && parts.slice(0, -1).some((part) => part === "Mod" || part === "Alt");
  // A bare letter, digit or shift+letter would collide with typing a caption.
  if (!hasModifier && /^[A-Z0-9]$/u.test(key)) {
    return { ok: false, reason: "Add Ctrl, Cmd or Alt, so it does not clash with typing." };
  }
  const clash = (Object.keys(bindings) as ShortcutAction[]).find((other) => other !== action && bindings[other] === combo);
  if (clash) {
    const label = SHORTCUTS.find((shortcut) => shortcut.action === clash)?.label ?? clash;
    return { ok: false, reason: `Already used for "${label}".` };
  }
  return { ok: true };
}

export function resolveBindings(overrides: Overrides): Bindings {
  const bindings = { ...DEFAULT_BINDINGS };
  for (const action of Object.keys(overrides) as ShortcutAction[]) {
    const combo = overrides[action];
    if (typeof combo === "string" && action in bindings) bindings[action] = combo;
  }
  return bindings;
}

/** Keeps only overrides that are still valid and do not clash, so a damaged or old stored value cannot break the editor. */
export function sanitizeOverrides(value: unknown): Overrides {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return {};
  const clean: Partial<Record<ShortcutAction, string>> = {};
  let bindings: Bindings = DEFAULT_BINDINGS;
  for (const action of Object.keys(DEFAULT_BINDINGS) as ShortcutAction[]) {
    const combo = (value as Record<string, unknown>)[action];
    if (typeof combo !== "string" || combo === DEFAULT_BINDINGS[action] || combo.length > 40) continue;
    if (!checkBinding(bindings, action, combo).ok) continue;
    clean[action] = combo;
    bindings = { ...bindings, [action]: combo };
  }
  return clean;
}

export function prettyCombo(combo: string, mac = false): string {
  return combo
    .split("+")
    .map((part) => {
      if (part === "Mod") return mac ? "Cmd" : "Ctrl";
      if (part === "Alt" && mac) return "Option";
      // Also inside "ArrowLeft / ArrowRight", which is one part.
      return part.replace(/ArrowLeft/gu, "←").replace(/ArrowRight/gu, "→");
    })
    .join("+");
}

export const SHORTCUT_STORAGE_KEY = "captiondeck:shortcuts";

export function loadOverrides(storage: Pick<Storage, "getItem"> | null): Overrides {
  try {
    const raw = storage?.getItem(SHORTCUT_STORAGE_KEY);
    return raw ? sanitizeOverrides(JSON.parse(raw)) : {};
  } catch {
    return {};
  }
}
