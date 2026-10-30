"use client";
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { ModalDialog } from "../ui/ModalDialog";
import { Button } from "../ui/Button";
import styles from "./ProviderKeySettings.module.css";

type Status = { enabled: true; hasKey: boolean; last4: string | null; status: "active" | "rejected" | null; updatedAt: string | null };
function statusPayload(value: unknown): Status | null {
  if (!value || typeof value !== "object" || !("enabled" in value) || value.enabled !== true || !("hasKey" in value) || typeof value.hasKey !== "boolean" || !("last4" in value) || !("status" in value) || !("updatedAt" in value)) return null;
  if (!(value.last4 === null || typeof value.last4 === "string" && value.last4.length === 4) || !(value.status === null || value.status === "active" || value.status === "rejected") || !(value.updatedAt === null || typeof value.updatedAt === "string")) return null;
  return { enabled: true, hasKey: value.hasKey, last4: value.last4, status: value.status, updatedAt: value.updatedAt };
}
export function ProviderKeySettings({ transport = fetch, menuHeader, fallbackHeader = null }: { transport?: typeof fetch; menuHeader?: ReactNode; fallbackHeader?: ReactNode }) {
  const [status, setStatus] = useState<Status | null>(null);
  const [open, setOpen] = useState(false), [busy, setBusy] = useState(false), [confirmRemove, setConfirmRemove] = useState(false);
  const [error, setError] = useState("");
  const [visible, setVisible] = useState(false);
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
    setOpen(false); setConfirmRemove(false); setError(""); setVisible(false);
  }, [busy]);
  async function submit(remove = false) {
    if (busy) return;
    let key = remove ? "" : input.current?.value ?? "";
    if (input.current) input.current.value = "";
    setVisible(false);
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
  if (!status) return fallbackHeader;
  const copy = status.status === "rejected" ? "Your key was rejected, please update it" : status.hasKey && status.last4 ? `Using your own key ending in ${status.last4}` : "Using the shared key";
  const chip = status.status === "rejected" ? "Key rejected" : status.hasKey && status.last4 ? `Your key ••••${status.last4}` : "Shared key";
  const tone = status.status === "rejected" ? styles.rejected : status.hasKey ? styles.active : "";
  const StatusChip = <span className={`${styles.chip} ${tone}`}><span className={styles.dot} aria-hidden="true" />{chip}</span>;
  return <>
    {menuHeader}
    <button type="button" role="menuitem" className={styles.menuRow} onClick={() => setOpen(true)}>
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><circle cx="8" cy="8" r="4" /><path d="m11 11 9 9m-3-3 3-3m-6 0 3-3" /></svg>
      <span className={styles.menuLabel}>Gemini API key</span>{StatusChip}
    </button>
    <ModalDialog isOpen={open} onClose={close} title="Gemini API key" ariaDescribedBy={`${id}-subtitle`} className={styles.dialog} initialFocusRef={input} dismissDisabled={busy}>
      <div className={styles.shell}>
      <p id={`${id}-subtitle`} className={styles.subtitle}>Choose which key powers your transcriptions.</p>
      <section className={styles.section} aria-labelledby={`${id}-section`}>
      <h3 id={`${id}-section`} className={styles.eyebrow}>API key</h3>
      <div className={`${styles.statusCard} ${tone}`}>{StatusChip}<p role="status" aria-live="polite">{copy}</p></div>
      <div className={styles.guide}>
        <h4>How to get a key</h4>
        <ol><li>Open <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener noreferrer">Google AI Studio<span aria-hidden="true"> ↗</span></a>.</li><li>Create a key in your Google project.</li><li>Paste it below and select Save key.</li></ol>
      </div>
      <form onSubmit={event => { event.preventDefault(); void submit(); }}>
        <div className={styles.keyField}>
        <label htmlFor={id} className="cd-input-label">Gemini API key</label>
        <div className={styles.inputWrap}>
        <input id={id} ref={input} className="cd-input-field" type={visible ? "text" : "password"} autoComplete="off" spellCheck={false} required minLength={20} maxLength={200} disabled={busy} />
        <Button type="button" variant="ghost" className={styles.toggle} aria-label={visible ? "Hide API key" : "Show API key"} aria-pressed={visible} aria-controls={id} disabled={busy} onClick={() => setVisible(value => !value)}>{visible ? "Hide" : "Show"}</Button>
        </div></div>
        <p className={styles.policy}>Usage is billed to your Google project. An own-key job never falls back to the shared key. Your key is stored encrypted on the server.</p>
        <p className={styles.policy}>Validation checks the model catalog and does not confirm billing or model access.</p>
        {error && <p role="alert" className={styles.error}>{error}</p>}
        <div className={styles.actions}>
          <Button type="button" onClick={close} disabled={busy}>Close</Button>
          {status.hasKey && <Button type="button" variant="danger" onClick={() => setConfirmRemove(true)} disabled={busy}>Remove key</Button>}
          <Button type="submit" variant="primary" disabled={busy}>{busy ? "Saving…" : status.hasKey ? "Replace key" : "Save key"}</Button>
        </div>
      </form>
      {confirmRemove && <div className={styles.confirmation} role="group" aria-label="Confirm key removal">
        <p>Remove your saved API key? New transcription jobs will use the shared key.</p>
        <div className={styles.actions}><Button ref={keep} type="button" onClick={() => setConfirmRemove(false)} disabled={busy}>Keep key</Button><Button type="button" variant="danger" onClick={() => { void submit(true); }} disabled={busy}>Remove key</Button></div>
      </div>}
      </section></div>
    </ModalDialog>
  </>;
}
