"use client";

import React, { useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/Button";
import { ModalDialog } from "@/components/ui/ModalDialog";
import { applySinglishTyping, convertTrailingSinglish } from "@/lib/captions/singlish";
import { validateCaptionTextLimit } from "@/lib/captions/textLimits";
import {
  LEGACY_INPUT_LAYOUT,
  appendLegacyComposition,
  backspaceLegacyComposition,
  createLegacyPasteProposal,
  insertCommittedLegacyText,
  isLegacyCommitDelimiter,
  renderLegacyPasteProposal,
  togglePasteToken,
  updateLegacyComposition,
  type LegacyPasteProposal,
} from "@/lib/legacyFonts/input";

type LegacyCaptionInputProps = Readonly<{
  value: string;
  legacyMode: boolean;
  ariaLabel: string;
  onFocus?: () => void;
  onCommit: (text: string) => void;
  onTypingChange?: (active: boolean) => void;
  /** Wrap long text over several lines. Line breaks are still not allowed in a caption. */
  multiline?: boolean;
  /** Type Sinhala with English letters; a finished word is converted. */
  singlish?: boolean;
}>;

const EMPTY_COMPOSITION = updateLegacyComposition("");

export function LegacyCaptionInput({
  value,
  legacyMode,
  ariaLabel,
  onFocus,
  onCommit,
  onTypingChange,
  multiline = false,
  singlish = false,
}: LegacyCaptionInputProps) {
  const inputRef = useRef<HTMLInputElement & HTMLTextAreaElement>(null);
  const Field = multiline ? "textarea" : "input";
  const insertionRef = useRef({ start: 0, end: 0 });
  const previousModeRef = useRef(legacyMode);
  const typingRef = useRef(false);
  const typingCallback = useRef(onTypingChange);
  useEffect(() => { typingCallback.current = onTypingChange; }, [onTypingChange]);
  function reportTyping(active: boolean) {
    if (typingRef.current === active) return;
    typingRef.current = active;
    typingCallback.current?.(active);
  }
  useEffect(() => () => {
    if (typingRef.current) typingCallback.current?.(false);
  }, []);
  const [composition, setComposition] = useState(EMPTY_COMPOSITION);
  const [pasteProposal, setPasteProposal] = useState<LegacyPasteProposal | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const renderedPaste = pasteProposal ? renderLegacyPasteProposal(pasteProposal) : null;

  function commitComposition(delimiter = ""): boolean {
    if (!composition.buffer) return true;
    const result = insertCommittedLegacyText(
      value,
      insertionRef.current.start,
      insertionRef.current.end,
      composition,
      delimiter,
    );
    if (!result.ok) {
      setMessage("This FM sequence is not recognized. Correct it, or switch to Unicode / English to enter it literally.");
      return false;
    }
    const limit = validateCaptionTextLimit(result.text);
    if (!limit.valid) {
      setMessage(`This edit would exceed the caption limit (${limit.measurement.codePoints} code points, ${limit.measurement.graphemeClusters} grapheme clusters). Shorten or split the caption first.`);
      return false;
    }
    onCommit(result.text);
    reportTyping(false);
    setComposition(EMPTY_COMPOSITION);
    setMessage(null);
    queueMicrotask(() => inputRef.current?.setSelectionRange(result.caret, result.caret));
    return true;
  }

  useEffect(() => {
    if (previousModeRef.current && !legacyMode) commitComposition();
    previousModeRef.current = legacyMode;
    // A mode switch is the explicit commit boundary; current value is intentionally used.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [legacyMode]);

  return (
    <div className="cd-legacy-caption-input">
      <Field
        ref={inputRef}
        {...(multiline ? { rows: 1 } : { type: "text" })}
        className="cd-caption-input"
        aria-label={ariaLabel}
        value={value}
        onFocus={onFocus}
        onCompositionStart={() => reportTyping(true)}
        onCompositionEnd={() => reportTyping(false)}
        onChange={(event) => {
          if (legacyMode) return;
          const typed = multiline ? event.target.value.replace(/[\r\n]+/gu, " ") : event.target.value;
          const converted = singlish
            ? applySinglishTyping(value, typed, event.target.selectionStart ?? typed.length)
            : null;
          if (!converted) { onCommit(typed); return; }
          onCommit(converted.text);
          queueMicrotask(() => inputRef.current?.setSelectionRange(converted.caret, converted.caret));
        }}
        onBlur={() => {
          if (legacyMode) commitComposition();
          else if (singlish) {
            const text = convertTrailingSinglish(value);
            if (text !== value) onCommit(text);
          }
        }}
        onKeyDown={(event) => {
          if (multiline && event.key === "Enter" && !event.nativeEvent.isComposing) {
            event.preventDefault();
            if (!legacyMode) return;
          }
          if (!legacyMode || event.ctrlKey || event.metaKey || event.altKey) return;
          if (event.key === "Backspace" && composition.buffer) {
            event.preventDefault();
            const next = backspaceLegacyComposition(composition);
            setComposition(next);
            if (!next.buffer) reportTyping(false);
            setMessage(null);
            return;
          }
          if (isLegacyCommitDelimiter(event.key)) {
            if (!composition.buffer) return;
            event.preventDefault();
            commitComposition(" ");
            return;
          }
          if (event.key.length !== 1) return;
          reportTyping(true);
          event.preventDefault();
          if (!composition.buffer) {
            insertionRef.current = {
              start: event.currentTarget.selectionStart ?? value.length,
              end: event.currentTarget.selectionEnd ?? value.length,
            };
          }
          setComposition(appendLegacyComposition(composition, event.key));
          setMessage(null);
        }}
        onPaste={(event) => {
          event.preventDefault();
          setPasteProposal(createLegacyPasteProposal(
            event.clipboardData.getData("text/plain"),
            event.clipboardData.getData("text/html"),
          ));
        }}
      />
      {legacyMode && (
        <div className="cd-legacy-composition" aria-live="polite">
          <span>Source layout: {LEGACY_INPUT_LAYOUT.label}</span>
          {composition.buffer && (
            <>
              <code>{composition.buffer}</code>
              <span aria-label="Unicode preview">Preview: {composition.unicodePreview}</span>
              <Button size="sm" variant="secondary" onMouseDown={(event) => event.preventDefault()} onClick={() => commitComposition()}>
                Commit Unicode
              </Button>
            </>
          )}
        </div>
      )}
      {message && <p className="cd-caption-limit-warning" role="alert">{message}</p>}
      <ModalDialog
        isOpen={pasteProposal !== null}
        onClose={() => setPasteProposal(null)}
        title="Preview pasted text"
      >
        {pasteProposal && renderedPaste && (
          <div className="cd-legacy-paste-preview">
            <p className="cd-panel-desc">
              Plain ASCII is never converted automatically. Check each word, then confirm the Unicode result.
            </p>
            <div className="cd-legacy-paste-tokens" aria-label="Pasted word classifications">
              {pasteProposal.tokens.map((token) => token.whitespace
                ? <span key={token.id}> </span>
                : (
                  <button
                    type="button"
                    key={token.id}
                    className="cd-legacy-paste-token"
                    aria-pressed={token.classification === "fm"}
                    aria-label={`${token.text}: ${token.classification === "fm" ? "FM" : "English"}`}
                    onClick={() => setPasteProposal(togglePasteToken(pasteProposal, token.id))}
                  >
                    {token.text} · {token.classification === "fm" ? "FM" : "English"}
                  </button>
                ))}
            </div>
            <p className="cd-legacy-paste-result"><strong>Unicode preview:</strong> {renderedPaste.unicodeText}</p>
            {renderedPaste.warnings.length > 0 && (
              <p className="cd-caption-limit-warning" role="alert">
                One or more FM sequences are unknown. Toggle those words to English or cancel the paste.
              </p>
            )}
            <div className="cd-dialog-actions">
              <Button variant="secondary" onClick={() => setPasteProposal(null)}>Cancel</Button>
              <Button
                variant="primary"
                disabled={renderedPaste.warnings.length > 0}
                onClick={() => {
                  const input = inputRef.current;
                  const start = input?.selectionStart ?? value.length;
                  const end = input?.selectionEnd ?? value.length;
                  const next = value.slice(0, start) + renderedPaste.unicodeText + value.slice(end);
                  const limit = validateCaptionTextLimit(next);
                  if (!limit.valid) {
                    setMessage("The pasted text is over the caption limit. Shorten it or split the caption before pasting.");
                    setPasteProposal(null);
                    return;
                  }
                  onCommit(next);
                  setPasteProposal(null);
                }}
              >
                Insert Unicode text
              </Button>
            </div>
          </div>
        )}
      </ModalDialog>
    </div>
  );
}
