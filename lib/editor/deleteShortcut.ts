export type DeleteShortcutEvent = Readonly<{
  key: string;
  defaultPrevented: boolean;
  repeat: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  target: EventTarget | null;
}>;

export type DeleteShortcutContext = Readonly<{
  selectedCueId: string | null;
  rangeActive: boolean;
  deletionBlocked: boolean;
  overlayOpen: boolean;
}>;

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName)) return true;
  if (target.isContentEditable) return true;
  for (let element: HTMLElement | null = target; element; element = element.parentElement) {
    const value = element.getAttribute("contenteditable") ?? element.contentEditable;
    if (value === "false") return false;
    if (value === "" || value === "true" || value === "plaintext-only") return true;
  }
  return false;
}

export function shouldHandleSelectedCueDelete(
  event: DeleteShortcutEvent,
  context: DeleteShortcutContext,
): boolean {
  return event.key === "Delete" &&
    !event.defaultPrevented &&
    !event.repeat &&
    !event.ctrlKey &&
    !event.metaKey &&
    !event.altKey &&
    !event.shiftKey &&
    !isEditableTarget(event.target) &&
    context.selectedCueId !== null &&
    !context.rangeActive &&
    !context.deletionBlocked &&
    !context.overlayOpen;
}

export function hasOpenEditorOverlay(root: ParentNode): boolean {
  if (root.querySelector('dialog[open], [role="alertdialog"], [role="listbox"]')) {
    return true;
  }
  if (root.querySelector('[aria-haspopup][aria-expanded="true"]')) return true;
  const menus = Array.from(root.querySelectorAll<HTMLElement>('[role="menu"]'));
  if (menus.some((menu) => {
    const details = menu.closest("details");
    return !details || details.open;
  })) return true;
  return Array.from(root.querySelectorAll<HTMLElement>("[popover]")).some((popup) => {
    try {
      return popup.matches(":popover-open");
    } catch {
      return false;
    }
  });
}
