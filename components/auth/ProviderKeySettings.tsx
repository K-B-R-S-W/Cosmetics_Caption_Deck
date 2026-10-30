"use client";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { ModalDialog } from "../ui/ModalDialog";
import { Button } from "../ui/Button";

type Status = { enabled: true; hasKey: boolean; last4: string | null; status: "active" | "rejected" | null; updatedAt: string | null };
function statusPayload(value: unknown): Status | null {
  if (!value || typeof value !== "object" || !("enabled" in value) || value.enabled !== true || !("hasKey" in value) || typeof value.hasKey !== "boolean" || !("last4" in value) || !("status" in value) || !("updatedAt" in value)) return null;
  if (!(value.last4 === null || typeof value.last4 === "string" && value.last4.length === 4) || !(value.status === null || value.status === "active" || value.status === "rejected") || !(value.updatedAt === null || typeof value.updatedAt === "string")) return null;
  return { enabled: true, hasKey: value.hasKey, last4: value.last4, status: value.status, updatedAt: value.updatedAt };
}
export function ProviderKeySettings({ transport = fetch }: { transport?: typeof fetch }) {
  const [status, setStatus] = useState<Status | null>(null);
  const [open, setOpen] = useState(false), [busy, setBusy] = useState(false), [confirmRemove, setConfirmRemove] = useState(false);
  const [error, setError] = useState("");
  const input = useRef<HTMLInputElement>(null), keep = useRef<HTMLButtonElement>(null);
  const id = useId();
  useEffect(() => {
    let current = true;
    void transport("/api/settings/provider-key", { cache: "no-store" }).then(async response => {
      if (!response.ok) return;
      const next = statusPayload(await response.json()); if (current && next) setStatus(next);
    }).catch(() => undefined);
    return () => { current = false; };
  }, [transport]);
  useEffect(() => { if (confirmRemove) keep.current?.focus(); }, [confirmRemove]);
  const close = useCallback(() => {
    if (busy) return;
    if (input.current) input.current.value = "";
    setOpen(false); setConfirmRemove(false); setError("");
  }, [busy]);
  async function submit(remove = false) {
    if (busy) return;
    let key = remove ? "" : input.current?.value ?? "";
    if (input.current) input.current.value = "";
    setBusy(true); setError("");
    try {
      const response = await transport("/api/settings/provider-key", { method: remove ? "DELETE" : "PUT", cache: "no-store", headers: remove ? {} : { "Content-Type": "application/json" }, ...(remove ? {} : { body: JSON.stringify({ key }) }) });
      key = "";
      const value: unknown = await response.json();
      if (!response.ok) {
        const rejected = value && typeof value === "object" && "errorCode" in value && value.errorCode === "KEY_REJECTED";
        setError(rejected ? "Your key was rejected, please update it." : response.status === 429 ? "Too many key changes. Wait a minute and try again." : "API key settings are unavailable. Try again later.");
        return;
      }
      const next = statusPayload(value);
      if (!next) { setError("API key settings are unavailable. Try again later."); return; }
      setStatus(next); setConfirmRemove(false);
    } catch { setError("API key settings are unavailable. Try again later."); }
    finally { key = ""; if (input.current) input.current.value = ""; setBusy(false); }
  }
  if (!status) return null;
  const copy = status.status === "rejected" ? "Your key was rejected, please update it" : status.hasKey && status.last4 ? `Using your own key ending in ${status.last4}` : "Using the shared key";
  return <>
    <button type="button" role="menuitem" className="cd-btn cd-btn-ghost cd-btn-sm" onClick={() => setOpen(true)}>Settings</button>
    <ModalDialog isOpen={open} onClose={close} title="Settings" initialFocusRef={input} dismissDisabled={busy}>
      <h3>API key</h3>
      <p role="status" aria-live="polite">{copy}</p>
      <p>Usage is billed to your Google project. An own-key job never falls back to the shared key. Your key is stored encrypted on the server.</p>
      <p>Key validation checks the model catalog; it does not confirm billing or model access.</p>
      <form onSubmit={event => { event.preventDefault(); void submit(); }}>
        <label htmlFor={id} className="cd-input-label">Gemini API key</label>
        <input id={id} ref={input} className="cd-input-field" type="password" autoComplete="off" spellCheck={false} required minLength={20} maxLength={200} disabled={busy} />
        {error && <p role="alert">{error}</p>}
        <div className="cd-dialog-actions">
          <Button type="button" onClick={close} disabled={busy}>Close</Button>
          {status.hasKey && <Button type="button" variant="danger" onClick={() => setConfirmRemove(true)} disabled={busy}>Remove</Button>}
          <Button type="submit" variant="primary" disabled={busy}>{busy ? "Saving…" : "Save"}</Button>
        </div>
      </form>
      {confirmRemove && <div role="group" aria-label="Confirm key removal">
        <p>Remove your saved API key? New transcription jobs will use the shared key.</p>
        <div className="cd-dialog-actions"><Button ref={keep} type="button" onClick={() => setConfirmRemove(false)} disabled={busy}>Keep key</Button><Button type="button" variant="danger" onClick={() => { void submit(true); }} disabled={busy}>Remove key</Button></div>
      </div>}
    </ModalDialog>
  </>;
}
