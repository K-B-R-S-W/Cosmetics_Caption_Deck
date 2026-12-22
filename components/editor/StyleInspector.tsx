"use client";

import { METALLIC_FILLS, activeMetallicFill } from "@/lib/captions/metallicFills";
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";

import { Button } from "@/components/ui/Button";
import { ModalDialog } from "@/components/ui/ModalDialog";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { Toast } from "@/components/ui/Toast";
import {
  BUILTIN_CAPTION_TEMPLATES,
  CAPTION_TEMPLATE_SAMPLE,
  DEFAULT_GLOBAL_STYLE,
  canonicalStructuralEqual,
  configurationFromPreset,
  configurationFromTemplate,
  createProjectStylePreset,
  recolorConfiguration,
  resolveCaptionStyle,
  styleWithShadowPreset,
  type BuiltinCaptionTemplate,
  type CaptionCommand,
  type CaptionGlobalStyle,
  type ProjectDocument,
  type ProjectStyleConfiguration,
  type StyleConfigurationOutcome,
  type TemplateColorRoles,
} from "@/lib/captions";
import {
  CAPTION_PRESET_ERROR_MESSAGES,
  type CaptionPresetDto,
} from "@/lib/captions/presetApi";
import {
  CaptionPresetClientError,
  createCaptionPreset,
  deleteCaptionPreset,
  duplicateCaptionPreset,
  listCaptionPresets,
  renameCaptionPreset,
} from "@/lib/captions/presetClient";
import {
  ENGLISH_FONT_INVENTORY,
  LEGACY_FONT_INVENTORY,
  SINHALA_FONT_INVENTORY,
  getFontInventoryEntry,
  isEnglishFontId,
  isLegacyFontId,
  isUnicodeSinhalaFontId,
  resolveLegacyFontId,
  type FontInventoryEntry,
} from "@/lib/fonts/fontInventory";
import { FontImportDialog } from "./FontImportDialog";
import { FontCoverageWarnings } from "./FontCoverageWarnings";
import { isImportedFontId } from "@/lib/userFonts/types";
import type { useImportedFonts } from "@/lib/userFonts/useImportedFonts";
import { hasImportedFont, importedFontEntries } from "@/lib/fonts/fontInventory";
import { loadCaptionFont } from "@/lib/fonts/fontLoader";
import { paintFrame } from "@/lib/renderer/canvasRenderer";

type Scope = "global" | "selected";
type Section = "templates" | "styles" | "fonts" | "presets";
type TemplateApplyScope = "all" | "selected";
/** Lets a parent own the navigation and show one section (and some style groups) at a time. */
export type StyleInspectorView = Readonly<{
  section: Section;
  groups?: readonly string[];
  /** The parent owns the "Apply to" choice; the panes hide their own scope toggles. */
  scope?: Scope;
}>;
type AppliedTemplate = Readonly<{
  id: string;
  scope: TemplateApplyScope;
  cueId?: string;
}>;
export type TemplatePreviewFrame = "bright" | "dark" | "skin-tone" | "product-shelf" | "neutral";

function token(name: string, fallback: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
}

function paintPreviewSource(
  context: CanvasRenderingContext2D,
  width: number,
  height: number,
  frame: TemplatePreviewFrame,
): void {
  const colors = {
    bright: token("--stage-text-primary", "white"),
    dark: token("--stage-black", "black"),
    skin: token("--sand-300", "tan"),
    shelf: token("--surface-2", "gray"),
    product: token("--accent", "brown"),
    label: token("--surface-3", "white"),
    neutral: token("--preview-neutral", "gray"),
  };
  context.fillStyle = frame === "neutral"
    ? colors.neutral
    : frame === "bright"
    ? colors.bright
    : frame === "dark"
      ? colors.dark
      : frame === "skin-tone"
        ? colors.skin
        : colors.shelf;
  context.fillRect(0, 0, width, height);
  if (frame === "product-shelf") {
    for (let index = 0; index < 4; index += 1) {
      const itemWidth = width / 6;
      const x = width * 0.1 + index * width * 0.22;
      const itemHeight = height * (0.32 + index * 0.08);
      context.fillStyle = index % 2 === 0 ? colors.product : colors.label;
      context.fillRect(x, height - itemHeight, itemWidth, itemHeight);
    }
  }
}

export function TemplatePreviewCanvas({
  animateWords = false,
  halfSweepPreview = false,
  configuration,
  frame = "product-shelf",
  fontReadinessKey,
  label,
  sampleText = CAPTION_TEMPLATE_SAMPLE,
  backdrop = null,
}: Readonly<{
  /** A frame of the user's own video, shown behind the caption instead of the drawn backdrop. */
  backdrop?: HTMLImageElement | null;
  animateWords?: boolean;
  halfSweepPreview?: boolean;
  configuration: ProjectStyleConfiguration;
  frame?: TemplatePreviewFrame;
  fontReadinessKey?: string | number;
  label: string;
  sampleText?: string;
}>) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context) return;
    const source = document.createElement("canvas");
    source.width = canvas.width;
    source.height = canvas.height;
    const sourceContext = source.getContext("2d");
    if (!sourceContext) return;
    // The new editor asks for one calm backdrop so the style is the only thing to look at.
    const requested = canvas.closest<HTMLElement>("[data-preview-frame]")?.dataset.previewFrame;
    paintPreviewSource(sourceContext, source.width, source.height, requested === "neutral" && frame === "product-shelf" ? "neutral" : frame);
    if (backdrop && backdrop.naturalWidth > 0 && backdrop.naturalHeight > 0) {
      // Cover: fill the strip and keep the middle of the frame, where captions sit.
      const scale = Math.max(source.width / backdrop.naturalWidth, source.height / backdrop.naturalHeight);
      const drawWidth = backdrop.naturalWidth * scale;
      const drawHeight = backdrop.naturalHeight * scale;
      sourceContext.drawImage(backdrop, (source.width - drawWidth) / 2, (source.height - drawHeight) / 2, drawWidth, drawHeight);
    }
    const cueDurationSeconds = 3;
    const loopPauseMs = 900;
    const words = sampleText.split(/\s+/u);
    const caption = {
      s: 0,
      e: cueDurationSeconds,
      t: sampleText,
      style: {
        ...configuration.style,
        yPosition: configuration.position.y,
        placement: configuration.position,
      },
      highlight: configuration.highlight,
      transition: configuration.transition,
      words: words.map((text, index) => ({
        text,
        start: index * (cueDurationSeconds / words.length),
        end: (index + 1) * (cueDurationSeconds / words.length),
      })),
    };
    const draw = (timeSeconds: number) => paintFrame(
      context,
      source,
      canvas.width,
      canvas.height,
      timeSeconds,
      [caption],
      configuration.style,
      canvas.width,
      canvas.height,
    );
    const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    // Sweep tiles and the gallery share a fixed partial fill, independent of RAF
    // and reduced motion, so both base and swept colors remain reviewable.
    if (halfSweepPreview && configuration.highlight.mode === "sweep") {
      draw(cueDurationSeconds * 0.5);
      return;
    }
    if (!animateWords || reducedMotion) {
      draw(1.1);
      return;
    }

    const loopDurationMs = cueDurationSeconds * 1_000 + loopPauseMs;
    let animationFrame = 0;
    let startedAt: number | null = null;
    const animate = (timestamp: number) => {
      startedAt ??= timestamp;
      const elapsed = (timestamp - startedAt) % loopDurationMs;
      draw(Math.min(elapsed / 1_000, cueDurationSeconds - 0.001));
      animationFrame = window.requestAnimationFrame(animate);
    };
    animationFrame = window.requestAnimationFrame(animate);
    return () => window.cancelAnimationFrame(animationFrame);
  }, [animateWords, backdrop, configuration, fontReadinessKey, frame, halfSweepPreview, sampleText]);
  return <canvas ref={canvasRef} width={560} height={180} className="cd-style-preview" aria-label={label} />;
}

function PresetNotice({ message }: { message: string | null }) {
  return message
    ? <p className="cd-preset-notice" role="status" aria-live="polite">{message}</p>
    : null;
}

function safeClientMessage(error: unknown): string {
  if (error instanceof CaptionPresetClientError) {
    return CAPTION_PRESET_ERROR_MESSAGES[
      error.code as keyof typeof CAPTION_PRESET_ERROR_MESSAGES
    ] ?? "CaptionDeck could not update presets. Try again.";
  }
  return "CaptionDeck could not update presets. Try again.";
}

export function StyleInspector({
  document,
  dispatch,
  styleConfigurationOutcome,
  legacyFontStatus = "idle",
  legacyWarningCharacters = [],
  importedFonts, onFontsOpen, view, previewBackdrop = null,
}: Readonly<{
  /** The new editor's frame of the user's video, drawn behind the template previews. */
  previewBackdrop?: HTMLImageElement | null;
  view?: StyleInspectorView;
  document: ProjectDocument;
  importedFonts?:ReturnType<typeof useImportedFonts>;
  onFontsOpen?:()=>void;
  dispatch: (command: CaptionCommand) => void;
  styleConfigurationOutcome?: StyleConfigurationOutcome | null;
  legacyFontStatus?: "idle" | "loading" | "loaded" | "error";
  legacyWarningCharacters?: readonly string[];
}>) {
  const [ownScope, setScope] = useState<Scope>("global");
  const scope = view?.scope ?? ownScope;
  const [ownSection, setSection] = useState<Section>("templates");
  const section = view?.section ?? ownSection;
  const [ownTemplateApplyScope, setTemplateApplyScope] = useState<TemplateApplyScope>("all");
  const templateApplyScope: TemplateApplyScope = view?.scope
    ? view.scope === "selected" ? "selected" : "all"
    : ownTemplateApplyScope;
  const [clearOverrides, setClearOverrides] = useState(false);
  const [presets, setPresets] = useState<readonly CaptionPresetDto[] | null>(null);
  const [presetState, setPresetState] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const [presetName, setPresetName] = useState("");
  const [presetNotice, setPresetNotice] = useState<string | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<CaptionPresetDto | null>(null);
  const [lastAppliedTemplate, setLastAppliedTemplate] = useState<AppliedTemplate | null>(null);
  const interactionId = useRef<string | undefined>(undefined);
  const applicationSequence = useRef(0);
  const pendingApplications = useRef(new Map<string, {
    source: "template" | "preset";
    templateId?: string;
    templateScope?: TemplateApplyScope;
    cueId?: string;
    notices: readonly { message: string }[];
  }>());
  const selectedCue = document.cues.find((cue) => cue.id === document.selectedCueId);
  const effectiveTemplateApplyScope = templateApplyScope === "selected" && !selectedCue
    ? "all"
    : templateApplyScope;
  const previewSample = document.cues.find(
    (cue) => /[\u0D80-\u0DFF]/u.test(cue.text) && /[A-Za-z]/u.test(cue.text),
  )?.text ?? selectedCue?.text ?? document.cues[0]?.text ?? CAPTION_TEMPLATE_SAMPLE;
  const effectiveScope = scope === "selected" && !selectedCue ? "global" : scope;
  const style = useMemo(
    () => selectedCue && effectiveScope === "selected"
      ? resolveCaptionStyle(document, selectedCue)
      : document.globalStyle,
    [document, effectiveScope, selectedCue],
  );
  const currentConfiguration = useMemo<ProjectStyleConfiguration>(() => ({
    style: document.globalStyle,
    highlight: document.highlight,
    position: document.position,
    grouping: document.wordGrouping ?? "auto",
    transition: document.transition,
  }), [document]);

  useEffect(() => {
    if (!styleConfigurationOutcome) return;
    const pending = pendingApplications.current.get(styleConfigurationOutcome.requestId);
    if (!pending) return;
    pendingApplications.current.delete(styleConfigurationOutcome.requestId);
    if (styleConfigurationOutcome.committed) {
      setLastAppliedTemplate(pending.source === "template" && pending.templateId
        ? {
          id: pending.templateId,
          scope: pending.templateScope ?? "all",
          cueId: pending.cueId,
        }
        : null);
    }
    const outcomeMessage = styleConfigurationOutcome.notice?.message ?? (
      styleConfigurationOutcome.committed
        ? `${pending.source === "template" ? "Template" : "Preset"} applied as one undoable edit.`
        : `${pending.source === "template" ? "Template" : "Preset"} was not applied.`
    );
    setPresetNotice(
      styleConfigurationOutcome.committed && pending.notices.length > 0
        ? `${outcomeMessage} ${pending.notices.map((notice) => notice.message).join(" ")}`
        : outcomeMessage,
    );
  }, [styleConfigurationOutcome]);

  const loadPresets = useCallback(async () => {
    setPresetState("loading");
    setPresetNotice(null);
    try {
      setPresets(await listCaptionPresets());
      setPresetState("ready");
    } catch (error) {
      setPresetState("error");
      setPresetNotice(safeClientMessage(error));
    }
  }, []);

  const controlledSection = view?.section;
  useEffect(() => {
    if (controlledSection === "fonts") onFontsOpen?.();
  }, [controlledSection, onFontsOpen]);
  useEffect(() => {
    if (controlledSection !== "presets" || presetState !== "idle") return;
    const timer = setTimeout(() => void loadPresets(), 0);
    return () => clearTimeout(timer);
  }, [controlledSection, presetState, loadPresets]);

  const setProperty = <K extends keyof CaptionGlobalStyle>(
    property: K,
    value: CaptionGlobalStyle[K],
    interaction?: string,
  ) => {
    dispatch(effectiveScope === "selected" && selectedCue
      ? { type: "setCueStyleProperty", cueId: selectedCue.id, property, value, interactionId: interaction }
      : { type: "setGlobalStyleProperty", property, value, interactionId: interaction });
  };
  const slider = (property: keyof CaptionGlobalStyle, value: number) => {
    setProperty(property, value, interactionId.current);
  };
  const resetScriptSizeProperty = (property: "sinhalaSizeScale" | "latinSizeScale") => {
    if (effectiveScope === "selected" && selectedCue) {
      dispatch({ type: "resetCueStyleProperty", cueId: selectedCue.id, property });
    } else {
      dispatch({ type: "setGlobalStyleProperty", property, value: 1 });
    }
  };
  const setStylePatch = (
    patch: Partial<CaptionGlobalStyle>,
    property?: keyof CaptionGlobalStyle,
    interaction?: string,
  ) => {
    dispatch(effectiveScope === "selected" && selectedCue
      ? { type: "setCueStylePatch", cueId: selectedCue.id, patch, property, interactionId: interaction }
      : { type: "setGlobalStylePatch", patch, property, interactionId: interaction });
  };
  const sliderEvents = {
    onPointerDown: () => {
      interactionId.current = `style-${Date.now()}-${Math.random()}`;
    },
    onPointerUp: () => {
      interactionId.current = undefined;
    },
  };

  const applyConfiguration = (
    configuration: ProjectStyleConfiguration,
    source: "template" | "preset",
    notices: readonly { message: string }[] = [],
    templateId?: string,
    templateScope: TemplateApplyScope = "all",
  ) => {
    applicationSequence.current += 1;
    const requestId = `style-application-${applicationSequence.current}`;
    const cueId = templateScope === "selected" ? selectedCue?.id : undefined;
    pendingApplications.current.set(requestId, {
      source,
      templateId,
      templateScope,
      cueId,
      notices,
    });
    dispatch(templateScope === "selected" && cueId
      ? {
        type: "applyCueStyleConfiguration",
        cueId,
        configuration,
        requestId,
        source,
      }
      : {
        type: "applyStyleConfiguration",
        configuration,
        clearPerCueOverrides: clearOverrides,
        requestId,
        source,
      });
  };

  const savePreset = async () => {
    const created = createProjectStylePreset(presetName, document);
    if (!created.ok) {
      setPresetNotice(created.error.message);
      return;
    }
    try {
      const saved = await createCaptionPreset(created.preset);
      setPresets((current) => [saved, ...(current ?? [])]);
      setPresetName("");
      setPresetState("ready");
      setPresetNotice("Preset saved.");
    } catch (error) {
      setPresetNotice(safeClientMessage(error));
    }
  };

  const duplicatePreset = async (preset: CaptionPresetDto) => {
    try {
      const copy = await duplicateCaptionPreset(preset.id);
      setPresets((current) => [copy, ...(current ?? [])]);
      setPresetNotice(`Saved ${copy.preset.name}.`);
    } catch (error) {
      setPresetNotice(safeClientMessage(error));
    }
  };

  const finishRename = async (preset: CaptionPresetDto) => {
    try {
      const renamed = await renameCaptionPreset(preset.id, renameValue);
      setPresets((current) => current?.map((item) => item.id === preset.id ? renamed : item) ?? []);
      setRenamingId(null);
      setPresetNotice("Preset renamed.");
    } catch (error) {
      setPresetNotice(safeClientMessage(error));
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      await deleteCaptionPreset(deleteTarget.id);
      setPresets((current) => current?.filter((item) => item.id !== deleteTarget.id) ?? []);
      setDeleteTarget(null);
      setPresetNotice("Preset deleted.");
    } catch (error) {
      setPresetNotice(safeClientMessage(error));
    }
  };

  return (
    <div className="cd-panel-section">
      {!view && <SegmentedControl
        options={[
          { value: "templates", label: "Templates" },
          { value: "styles", label: "Styles" },
          { value: "fonts", label: "Fonts" },
          { value: "presets", label: "Presets" },
        ]}
        value={section}
        onChange={(nextSection) => {
          setSection(nextSection);
          if(nextSection==="fonts")onFontsOpen?.();
          if (nextSection === "presets" && presetState === "idle") void loadPresets();
        }}
        name="caption-style-section"
        size="sm"
        ariaLabel="Caption style section"
      />}

      {section === "templates" && (
        <TemplatesPane
          backdrop={previewBackdrop}
          current={currentConfiguration}
          embedded={Boolean(view)}
          selectedCue={selectedCue}
          sampleText={previewSample}
          clearOverrides={clearOverrides}
          applyScope={effectiveTemplateApplyScope}
          lastAppliedTemplate={lastAppliedTemplate}
          onApplyScopeChange={setTemplateApplyScope}
          onClearOverridesChange={setClearOverrides}
          onApply={(template) => applyConfiguration(
            configurationFromTemplate(template),
            "template",
            [],
            template.id,
            effectiveTemplateApplyScope,
          )}
          onApplyColors={(style, highlight) => dispatch({
            type: "applyTemplateColors",
            style,
            highlight,
          })}
        />
      )}

      {(section === "styles" || section === "fonts") && (
        <>
          {!view?.scope && <SegmentedControl
            options={[{ value: "global", label: "Global" }, { value: "selected", label: "Selected cue" }]}
            value={effectiveScope}
            onChange={setScope}
            name="caption-style-scope"
            size="sm"
            ariaLabel="Caption style scope"
          />}
          {!selectedCue && scope === "selected" && (
            <p className="cd-panel-desc" role="status">Select a caption to edit its override.</p>
          )}
          {style.sinhalaRendering === "fm-abhaya" && legacyFontStatus === "loading"
            ? <p className="cd-panel-desc" role="status">Caption preview waits for FM Abhaya to load.</p>
            : (
              <TemplatePreviewCanvas
                configuration={{
                  ...currentConfiguration,
                  style: legacyFontStatus === "error"
                    ? { ...style, sinhalaRendering: "unicode" }
                    : style,
                }}
                fontReadinessKey={legacyFontStatus}
                label="Caption style preview"
              />
            )}

          {section === "fonts" ? (
            <>
            {importedFonts?.enabled&&<FontImportDialog fonts={importedFonts.fonts} refresh={importedFonts.refresh}/>}
            {importedFonts?.notice&&<p role="status" className="cd-font-hint">{importedFonts.notice}</p>}
            {[style.fontFamily,style.sinhalaFontFamily].some(id=>isImportedFontId(id)&&!hasImportedFont(id))&&<p role="status">An imported font is missing or unavailable. Bundled fallback fonts are shown; the saved font choices are preserved.</p>}
            {importedFonts?.fonts.filter(font=>[style.fontFamily,style.sinhalaFontFamily].includes("user-font:"+font.sha256)).map(font=><FontCoverageWarnings key={font.sha256} font={font} fontName={font.displayName}/>)}
            <FontsPane
              embedded={Boolean(view)}
              captionStyle={style}
              setProperty={setProperty}
              setStylePatch={setStylePatch}
              legacyFontStatus={legacyFontStatus}
              legacyWarningCharacters={legacyWarningCharacters}
            />
            </>
          ) : (
            <StylesPane
              groups={view?.groups}
              captionStyle={style}
              setProperty={setProperty}
              slider={slider}
              nestedSlider={(property, value) => setProperty(property, value, interactionId.current)}
              setBackground={(background) => setProperty("background", background, interactionId.current)}
              sliderEvents={sliderEvents}
              setStylePatch={setStylePatch}
              patchSlider={(patch, property) => setStylePatch(patch, property, interactionId.current)}
              scriptSizeScope={effectiveScope}
              sinhalaSizeOverridden={selectedCue?.styleOverride?.sinhalaSizeScale !== undefined}
              latinSizeOverridden={selectedCue?.styleOverride?.latinSizeScale !== undefined}
              onResetScriptSize={resetScriptSizeProperty}
            />
          )}
          {effectiveScope === "selected" && selectedCue && (
            <Button size="sm" variant="secondary" onClick={() => dispatch({ type: "resetCueStyle", cueId: selectedCue.id })}>
              {view?.scope ? "Reset to the style of all captions" : "Reset selected cue to Global"}
            </Button>
          )}
        </>
      )}

      {section === "presets" && (
        <PresetsPane
          embedded={Boolean(view)}
          presets={presets}
          state={presetState}
          name={presetName}
          clearOverrides={clearOverrides}
          renamingId={renamingId}
          renameValue={renameValue}
          onNameChange={setPresetName}
          onSave={() => void savePreset()}
          onRetry={() => void loadPresets()}
          onApply={(preset) => applyConfiguration(
            configurationFromPreset(preset.preset),
            "preset",
            preset.notices,
          )}
          onDuplicate={(preset) => void duplicatePreset(preset)}
          onStartRename={(preset) => {
            setRenamingId(preset.id);
            setRenameValue(preset.preset.name);
          }}
          onRenameValueChange={setRenameValue}
          onRename={(preset) => void finishRename(preset)}
          onCancelRename={() => setRenamingId(null)}
          onDelete={setDeleteTarget}
          onClearOverridesChange={setClearOverrides}
        />
      )}

      {view
        ? presetNotice && presetState !== "error" && (
          <Toast key={presetNotice} tone="info" message={presetNotice} onDismiss={() => setPresetNotice(null)} />
        )
        : <PresetNotice message={presetNotice} />}
      <ModalDialog
        isOpen={deleteTarget !== null}
        onClose={() => setDeleteTarget(null)}
        title="Delete preset?"
      >
        <p>This deletes {deleteTarget?.preset.name ?? "this preset"}. Built-in templates are not affected.</p>
        <div className="cd-dialog-actions">
          <Button variant="secondary" onClick={() => setDeleteTarget(null)}>Cancel</Button>
          <Button variant="danger" onClick={() => void confirmDelete()}>Delete preset</Button>
        </div>
      </ModalDialog>
    </div>
  );
}

function ClearOverrides({ checked, onChange }: Readonly<{
  checked: boolean;
  onChange: (checked: boolean) => void;
}>) {
  return <label className="cd-checkbox-label"><input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} /><span>Also clear per-cue style, highlight, transition, and position overrides</span></label>;
}

function TemplatesPane({
  backdrop = null,
  embedded = false,
  current,
  selectedCue,
  sampleText,
  clearOverrides,
  applyScope,
  lastAppliedTemplate,
  onApplyScopeChange,
  onClearOverridesChange,
  onApply,
  onApplyColors,
}: Readonly<{
  backdrop?: HTMLImageElement | null;
  embedded?: boolean;
  current: ProjectStyleConfiguration;
  selectedCue?: ProjectDocument["cues"][number];
  sampleText: string;
  clearOverrides: boolean;
  applyScope: TemplateApplyScope;
  lastAppliedTemplate: AppliedTemplate | null;
  onApplyScopeChange: (scope: TemplateApplyScope) => void;
  onClearOverridesChange: (checked: boolean) => void;
  onApply: (template: BuiltinCaptionTemplate) => void;
  onApplyColors: (style: CaptionGlobalStyle, highlight: ProjectStyleConfiguration["highlight"]) => void;
}>) {
  const [colorTemplateId, setColorTemplateId] = useState(BUILTIN_CAPTION_TEMPLATES[0].id);
  const colorTemplate = BUILTIN_CAPTION_TEMPLATES.find((item) => item.id === colorTemplateId) ?? BUILTIN_CAPTION_TEMPLATES[0];
  const [colorRoles, setColorRoles] = useState<TemplateColorRoles>(colorTemplate.colorRoles);
  const applyRoles = (roles: TemplateColorRoles) => {
    setColorRoles(roles);
    const recolored = recolorConfiguration(current, roles);
    onApplyColors(recolored.style, recolored.highlight);
  };
  return <section className="cd-template-section" aria-labelledby="caption-templates-heading">
    <div className={embedded ? "cd-visually-hidden" : undefined}>
      <h3 id="caption-templates-heading" className="cd-panel-heading">{embedded ? "Templates" : "CaptionDeck templates"}</h3>
      {!embedded && <p className="cd-panel-desc">Proposed footage colors. Applying a template is one undoable edit.</p>}
    </div>
    {!embedded && <SegmentedControl
      options={[
        { value: "all", label: "All captions" },
        { value: "selected", label: "Selected caption", disabled: !selectedCue },
      ]}
      value={applyScope}
      onChange={onApplyScopeChange}
      name="template-apply-scope"
      size="sm"
      ariaLabel="Apply template to"
    />}
    {applyScope === "selected"
      ? embedded ? null : <p className="cd-panel-desc">Selected-caption apply changes only this caption&apos;s style, highlight, and transition.</p>
      : <ClearOverrides checked={clearOverrides} onChange={onClearOverridesChange} />}
    <div className="cd-template-grid">
      {BUILTIN_CAPTION_TEMPLATES.map((template) => {
        const matches = lastAppliedTemplate?.scope === "selected"
          ? Boolean(selectedCue) && canonicalStructuralEqual(
            {
              style: selectedCue?.styleOverride,
              highlight: selectedCue?.highlightOverride,
              transition: selectedCue?.transitionOverride,
            },
            { style: template.style, highlight: template.highlight, transition: template.transition },
          )
          : canonicalStructuralEqual(current, {
            style: template.style,
            highlight: template.highlight,
            position: template.position,
            grouping: template.grouping,
            transition: template.transition,
          });
        const selected = lastAppliedTemplate?.id === template.id
          && (lastAppliedTemplate.scope === "all"
            || lastAppliedTemplate.cueId === selectedCue?.id);
        const appliedState = selected
          ? matches ? "Applied" : "Applied, customized"
          : null;
        return <article key={template.id} className="cd-template-card">
          <button
          type="button"
          className="cd-template-apply"
          aria-pressed={selected}
          aria-label={`Apply ${template.name} template`}
          onClick={() => {
            setColorTemplateId(template.id);
            setColorRoles(template.colorRoles);
            onApply(template);
          }}
        >
          <span className="cd-template-card-header"><strong>{template.name}</strong><span aria-hidden="true">{selected ? "✓" : ""}</span></span>
          <TemplatePreviewCanvas animateWords halfSweepPreview={template.highlight.mode === "sweep"} backdrop={backdrop} configuration={template} sampleText={sampleText} label={`${template.name} preview: ${sampleText}`} />
          <span className="cd-template-description">{template.description}</span>
          {!embedded && <span className="cd-template-proposed">Proposed colors</span>}
          {appliedState && <span className="cd-template-proposed">{appliedState}</span>}
          </button>
          <div className="cd-template-variants" role="group" aria-label={`${template.name} color variants`}>
            {template.colorVariants.map((variant) => <button
              key={variant.id}
              type="button"
              className="cd-template-variant"
              aria-label={`Apply ${variant.name} colors to ${template.name}`}
              title={variant.name}
              onClick={() => {
                setColorTemplateId(template.id);
                applyRoles(variant.roles);
              }}
            ><input className="cd-template-swatch" type="color" value={template.highlight.mode === "sweep" ? variant.roles.highlight : variant.roles.accent} aria-hidden="true" tabIndex={-1} readOnly /></button>)}
          </div>
        </article>;
      })}
    </div>
    {!(embedded && applyScope === "selected") && <fieldset className="cd-template-color-editor">
      <legend>Template colors: {colorTemplate.name}</legend>
      <p className="cd-panel-desc">Recolor the current project without changing timing, layout, grouping, or transitions.</p>
      {(Object.keys(colorRoles) as Array<keyof TemplateColorRoles>).map((role) => <Color
        key={role}
        label={role === "textSecond" ? "Text second color" : role}
        value={colorRoles[role]}
        onChange={(value) => applyRoles({ ...colorRoles, [role]: value })}
      />)}
      <Button size="sm" variant="secondary" onClick={() => applyRoles(colorTemplate.colorRoles)}>Reset template colors</Button>
    </fieldset>}
  </section>;
}

function PresetsPane(props: Readonly<{
  embedded?: boolean;
  presets: readonly CaptionPresetDto[] | null;
  state: "idle" | "loading" | "ready" | "error";
  name: string;
  clearOverrides: boolean;
  renamingId: string | null;
  renameValue: string;
  onNameChange: (name: string) => void;
  onSave: () => void;
  onRetry: () => void;
  onApply: (preset: CaptionPresetDto) => void;
  onDuplicate: (preset: CaptionPresetDto) => void;
  onStartRename: (preset: CaptionPresetDto) => void;
  onRenameValueChange: (name: string) => void;
  onRename: (preset: CaptionPresetDto) => void;
  onCancelRename: () => void;
  onDelete: (preset: CaptionPresetDto) => void;
  onClearOverridesChange: (checked: boolean) => void;
}>) {
  return <section className="cd-preset-section" aria-labelledby="caption-presets-heading">
    <div>
      <h3 id="caption-presets-heading" className={props.embedded ? "cd-visually-hidden" : "cd-panel-heading"}>Your presets</h3>
      <p className="cd-panel-desc">Save the current global style, display, position, grouping and transition settings.</p>
    </div>
    <div className="cd-preset-save-row">
      <label className="cd-control-group"><span className="cd-control-label">Preset name</span><input className="cd-control-input" value={props.name} maxLength={60} onChange={(event) => props.onNameChange(event.target.value)} /></label>
      <Button size="sm" onClick={props.onSave}>Save current</Button>
    </div>
    <ClearOverrides checked={props.clearOverrides} onChange={props.onClearOverridesChange} />
    {props.state === "loading" && <p className="cd-preset-state" role="status">Loading presets…</p>}
    {props.state === "error" && <div className="cd-preset-state" role="alert"><span>Presets could not be loaded.</span><Button size="sm" variant="secondary" onClick={props.onRetry}>Try again</Button></div>}
    {props.state === "ready" && props.presets?.length === 0 && <p className="cd-preset-state">No saved presets yet.</p>}
    {props.state === "ready" && props.presets && props.presets.length > 0 && (
      <ul className="cd-preset-list">
        {props.presets.map((preset) => <li key={preset.id} className="cd-preset-card">
          {props.renamingId === preset.id ? (
            <div className="cd-preset-rename">
              <label className="cd-control-group"><span className="cd-control-label">New name</span><input className="cd-control-input" autoFocus value={props.renameValue} maxLength={60} onChange={(event) => props.onRenameValueChange(event.target.value)} /></label>
              <Button size="sm" onClick={() => props.onRename(preset)}>Save name</Button>
              <Button size="sm" variant="secondary" onClick={props.onCancelRename}>Cancel</Button>
            </div>
          ) : (
            <>
              <strong>{preset.preset.name}</strong>
              {preset.notices.length > 0 && <span className="cd-preset-fallback">Fallback required when applied</span>}
              <div className="cd-preset-actions">
                <Button size="sm" onClick={() => props.onApply(preset)}>Apply</Button>
                <Button size="sm" variant="secondary" onClick={() => props.onDuplicate(preset)}>Duplicate</Button>
                <Button size="sm" variant="secondary" onClick={() => props.onStartRename(preset)}>Rename</Button>
                <Button size="sm" variant="danger" onClick={() => props.onDelete(preset)}>Delete</Button>
              </div>
            </>
          )}
        </li>)}
      </ul>
    )}
  </section>;
}

function FontsPane({
  embedded = false,
  captionStyle,
  setProperty,
  setStylePatch,
  legacyFontStatus,
  legacyWarningCharacters,
}: Readonly<{
  embedded?: boolean;
  captionStyle: CaptionGlobalStyle;
  setProperty: <K extends keyof CaptionGlobalStyle>(property: K, value: CaptionGlobalStyle[K]) => void;
  setStylePatch: (patch: Partial<CaptionGlobalStyle>) => void;
  legacyFontStatus: "idle" | "loading" | "loaded" | "error";
  legacyWarningCharacters: readonly string[];
}>) {
  const usesLegacySinhala = captionStyle.sinhalaRendering === "fm-abhaya";
  const englishFontId = isEnglishFontId(captionStyle.fontFamily)
    ? captionStyle.fontFamily
    : "inter";
  const englishFont = getFontInventoryEntry(englishFontId);
  const selectedSinhalaFontId = usesLegacySinhala
    ? resolveLegacyFontId(captionStyle.sinhalaFontFamily)
    : isUnicodeSinhalaFontId(captionStyle.sinhalaFontFamily)
      ? captionStyle.sinhalaFontFamily
      : "noto-sans-sinhala";
  const sinhalaFont = getFontInventoryEntry(selectedSinhalaFontId);
  const fallbackSinhalaFont = getFontInventoryEntry("noto-sans-sinhala");
  const fontSelectionWarning = usesLegacySinhala
    ? !isLegacyFontId(captionStyle.sinhalaFontFamily) && captionStyle.sinhalaFontFamily !== "noto-sans-sinhala"
      ? "The saved legacy font is hidden or unavailable. CaptionDeck is using FM Abhaya until you choose another font."
      : null
    : !isUnicodeSinhalaFontId(captionStyle.sinhalaFontFamily)
      ? "The saved Sinhala font is hidden or unavailable. CaptionDeck is using Noto Sans Sinhala until you choose another font."
      : null;
  const availableWeights = englishFont.weights
    .filter((weight) => (usesLegacySinhala ? fallbackSinhalaFont : sinhalaFont).weights.includes(weight))
    .sort();
  return <>
    <label className="cd-control-group"><span className="cd-control-label">Sinhala rendering</span><select className="cd-control-select" value={captionStyle.sinhalaRendering} onChange={(event) => setProperty("sinhalaRendering", event.target.value as CaptionGlobalStyle["sinhalaRendering"])}><option value="unicode">Unicode fonts</option><option value="fm-abhaya">Legacy FM-key fonts</option></select></label>
    <p className="cd-panel-desc cd-font-hint">Legacy fonts are for matching FM-key layouts. Caption text remains Unicode.</p>
    {fontSelectionWarning && <p className="cd-preset-notice" role="alert">{fontSelectionWarning}</p>}
    {captionStyle.sinhalaRendering === "fm-abhaya" && (
      <p className={`cd-panel-desc${legacyFontStatus === "loaded" ? " cd-font-hint" : ""}`} role="status" aria-live="polite">
        {legacyFontStatus === "loading" && `Loading ${sinhalaFont.name}…`}
        {legacyFontStatus === "loaded" && `${sinhalaFont.name} loaded from its bundled local file.`}
        {legacyFontStatus === "error" && `${sinhalaFont.name} could not load. This project is using Unicode Noto Sans Sinhala instead.`}
      </p>
    )}
    {!usesLegacySinhala && legacyFontStatus === "loading" && (
      <p className="cd-panel-desc" role="status">Loading the selected bundled fonts…</p>
    )}
    {!usesLegacySinhala && legacyFontStatus === "error" && (
      <p className="cd-preset-notice" role="alert">
        A selected font could not load. CaptionDeck is showing a browser fallback; choose another bundled font before export.
      </p>
    )}
    {legacyWarningCharacters.length > 0 && (
      <p className="cd-preset-notice" role="alert">
        {legacyWarningCharacters.length} characters cannot be drawn in {sinhalaFont.name}: {legacyWarningCharacters.join(" ")}. They use Unicode Noto Sans Sinhala.
      </p>
    )}
    {usesLegacySinhala ? (
      <div className="cd-control-group cd-font-hint" role="group" aria-label="Effective font families">
        <span className="cd-control-label">Effective fonts</span>
        <p className="cd-panel-desc">
          Sinhala: {sinhalaFont.name} (legacy keys), Latin and digits: {englishFont.name}, fallback: {fallbackSinhalaFont.name} for characters {sinhalaFont.name} cannot draw
        </p>
      </div>
    ) : embedded ? null : (
      <p className="cd-panel-desc">Choose separate bundled fonts for English and Unicode Sinhala text.</p>
    )}
    <div className="cd-font-picker-grid">
      <FontPicker
        label="English font"
        embedded={embedded}
        fonts={[...ENGLISH_FONT_INVENTORY,...importedFontEntries("english")]}
        value={englishFontId}
        onChange={(font) => setStylePatch({
          fontFamily: font.id,
          ...(!font.weights.includes(captionStyle.fontWeight)
            ? { fontWeight: font.weights[0] }
            : {}),
        })}
      />
      <FontPicker
        label="Sinhala font"
        embedded={embedded}
        fonts={[...SINHALA_FONT_INVENTORY, ...LEGACY_FONT_INVENTORY,...importedFontEntries("sinhala")]}
        value={selectedSinhalaFontId}
        onChange={(font) => isLegacyFontId(font.id)
          ? setStylePatch({ sinhalaRendering: "fm-abhaya", sinhalaFontFamily: font.id })
          : setStylePatch({
            sinhalaRendering: "unicode",
            sinhalaFontFamily: font.id,
            ...(!font.weights.includes(captionStyle.fontWeight)
              ? { fontWeight: font.weights[0] }
              : {}),
          })}
      />
    </div>
    <label className="cd-control-group"><span className="cd-control-label">{usesLegacySinhala ? "Latin and fallback weight" : "Verified weight"}</span><select className="cd-control-select" value={availableWeights.includes(captionStyle.fontWeight) ? captionStyle.fontWeight : availableWeights[0]} onChange={(event) => setProperty("fontWeight", Number(event.target.value) as 400 | 700)}>{availableWeights.map((weight) => <option key={weight} value={weight}>{weight === 400 ? "Regular 400" : "Bold 700"}</option>)}</select></label>
    {!embedded && !usesLegacySinhala && (
      <p className="cd-panel-desc">
        {englishFont.name}: {englishFont.weights.join(" / ")}. {sinhalaFont.name}: {sinhalaFont.weights.join(" / ")}. The renderer uses the closest verified weight per script and never synthesizes a missing weight.
      </p>
    )}
    {usesLegacySinhala && (
      <p className="cd-panel-desc">
        {sinhalaFont.name} is available only at Regular 400. The selected weight applies to {englishFont.name} and the Noto Sans Sinhala fallback.
      </p>
    )}
    <label className="cd-checkbox-label cd-font-hint"><input type="checkbox" checked={false} disabled /><span>{usesLegacySinhala ? `Italic unavailable for ${sinhalaFont.name}, ${englishFont.name}, and Noto Sans Sinhala bundled files` : "Italic unavailable in the bundled files"}</span></label>
    {!embedded && <p className="cd-panel-desc">All fonts are bundled locally. Remote fonts are not supported.</p>}
  </>;
}

function FontPicker({
  embedded,
  fonts,
  label,
  onChange,
  value,
}: Readonly<{
  embedded?: boolean;
  fonts: readonly FontInventoryEntry[];
  label: string;
  onChange: (font: FontInventoryEntry) => void;
  value: string;
}>) {
  const [query, setQuery] = useState("");
  const groupId = useId();
  const normalizedQuery = query.trim().toLocaleLowerCase();
  const filtered = fonts.filter((font) =>
    font.verificationStatus !== "hidden-known-defect" &&
    [font.name, font.sourceFileName, ...(font.aliases ?? [])]
      .filter((value): value is string => Boolean(value))
      .some((value) => value.toLocaleLowerCase().includes(normalizedQuery)));
  const categories = [...new Set(filtered.map((font) => font.category))];
  return <fieldset className="cd-font-picker">
    <legend>{label}</legend>
    <label className="cd-control-group">
      <span className={embedded ? "cd-visually-hidden" : "cd-control-label"}>Search {label.toLocaleLowerCase()}</span>
      <span className="cd-font-search-wrap">
        <svg className="cd-font-search-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
        <input
          className="cd-control-input"
          type="search"
          aria-label={`Search ${label.toLocaleLowerCase()}`}
          placeholder={embedded ? "Search fonts" : undefined}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      </span>
    </label>
    <div
      className="cd-font-picker-options"
      role="radiogroup"
      aria-label={label}
      onKeyDown={(event) => {
        if (!["ArrowDown", "ArrowUp", "ArrowLeft", "ArrowRight"].includes(event.key)) return;
        const radios = [...event.currentTarget.querySelectorAll<HTMLInputElement>('input[type="radio"]:not(:disabled)')];
        const current = radios.indexOf(document.activeElement as HTMLInputElement);
        if (current < 0 || radios.length === 0) return;
        event.preventDefault();
        const delta = event.key === "ArrowDown" || event.key === "ArrowRight" ? 1 : -1;
        const next = radios[(current + delta + radios.length) % radios.length];
        next.focus();
        next.click();
      }}
    >
      {categories.map((category) => <section key={category} aria-labelledby={`${groupId}-${category}`}>
        <h4 id={`${groupId}-${category}`}>{fontCategoryLabel(category)}</h4>
        {filtered.filter((font) => font.category === category).map((font) => <FontChoice
          key={font.id}
          font={font}
          checked={value === font.id}
          name={groupId}
          onChange={() => onChange(font)}
        />)}
      </section>)}
      {filtered.length === 0 && <p className="cd-panel-desc">No bundled fonts match this search.</p>}
    </div>
  </fieldset>;
}

function FontChoice({ checked, font, name, onChange }: Readonly<{
  checked: boolean;
  font: FontInventoryEntry;
  name: string;
  onChange: () => void;
}>) {
  const labelRef = useRef<HTMLSpanElement>(null);
  const load = useCallback(() => {
    void loadCaptionFont(font.id).then(() => {
      // A legacy FM font maps Latin letters to Sinhala glyphs, so its own name would render as gibberish.
      if (font.encoding !== "fm" && labelRef.current) labelRef.current.style.fontFamily = `"${font.family}"`;
    }).catch(() => undefined);
  }, [font]);
  useEffect(() => {
    if (font.encoding === "fm" && !checked) return;
    const element = labelRef.current;
    if (!element || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        load();
        observer.disconnect();
      }
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [checked, font.encoding, load]);
  const hasMetadata = Boolean(font.decorative || font.knownIssue);
  return <label
    className={`cd-font-choice${hasMetadata ? "" : " cd-font-choice--without-meta"}`}
    title={font.encoding === "fm" ? font.sourceFileName : undefined}
    onMouseEnter={font.encoding === "fm" ? undefined : load}
  >
    <input type="radio" name={name} value={font.id} checked={checked} onChange={onChange} onFocus={load} />
    <span ref={labelRef} className="cd-font-choice-name">{font.name}</span>
    {hasMetadata && <span className="cd-font-choice-meta">
      {font.decorative && <small className="cd-font-tag">Decorative</small>}
      {font.knownIssue && <small className="cd-font-tag">Known issue</small>}
    </span>}
  </label>;
}

function fontCategoryLabel(category: string): string {
  return ({
    "clean-sans": "Clean sans",
    display: "Bold and condensed display",
    script: "Script and handwriting",
    serif: "Serif",
    "fun-pop": "Fun and pop",
    "unicode-sinhala": "Unicode Sinhala",
    "legacy-sinhala": "Legacy fonts – reviewed",
    "legacy-fm": "Legacy fonts – FM fonts",
    "legacy-4u": "Legacy fonts – 4u fonts",
    "legacy-other": "Legacy fonts – Other legacy",
  } as Record<string, string>)[category] ?? category;
}

function StylesPane({ groups, captionStyle, setProperty, slider, nestedSlider, setBackground, sliderEvents, setStylePatch, patchSlider, scriptSizeScope, sinhalaSizeOverridden, latinSizeOverridden, onResetScriptSize }: Readonly<{
  groups?: readonly string[];
  captionStyle: CaptionGlobalStyle;
  setProperty: <K extends keyof CaptionGlobalStyle>(property: K, value: CaptionGlobalStyle[K], interaction?: string) => void;
  slider: (property: keyof CaptionGlobalStyle, value: number) => void;
  nestedSlider: <K extends "textFill" | "glow">(property: K, value: CaptionGlobalStyle[K]) => void;
  setBackground: (background: CaptionGlobalStyle["background"]) => void;
  sliderEvents: { onPointerDown: () => void; onPointerUp: () => void };
  setStylePatch: (patch: Partial<CaptionGlobalStyle>) => void;
  patchSlider: (patch: Partial<CaptionGlobalStyle>, property: keyof CaptionGlobalStyle) => void;
  scriptSizeScope: Scope;
  sinhalaSizeOverridden: boolean;
  latinSizeOverridden: boolean;
  onResetScriptSize: (property: "sinhalaSizeScale" | "latinSizeScale") => void;
}>) {
  const metalId = useId();
  const outlineCustomized = captionStyle.outlineColor !== DEFAULT_GLOBAL_STYLE.outlineColor ||
    captionStyle.outlineWidthEm !== DEFAULT_GLOBAL_STYLE.outlineWidthEm;
  const shadowCustomized = captionStyle.shadowPreset !== DEFAULT_GLOBAL_STYLE.shadowPreset ||
    captionStyle.shadowColor !== DEFAULT_GLOBAL_STYLE.shadowColor ||
    captionStyle.shadowBlurEm !== DEFAULT_GLOBAL_STYLE.shadowBlurEm ||
    captionStyle.shadowOffsetXEm !== DEFAULT_GLOBAL_STYLE.shadowOffsetXEm ||
    captionStyle.shadowOffsetYEm !== DEFAULT_GLOBAL_STYLE.shadowOffsetYEm;
  const glowCustomized = captionStyle.glow.color !== DEFAULT_GLOBAL_STYLE.glow.color ||
    captionStyle.glow.blurEm !== DEFAULT_GLOBAL_STYLE.glow.blurEm ||
    captionStyle.glow.strength !== DEFAULT_GLOBAL_STYLE.glow.strength;
  const backgroundCustomized = captionStyle.background.mode !== DEFAULT_GLOBAL_STYLE.background.mode ||
    captionStyle.background.color !== DEFAULT_GLOBAL_STYLE.background.color ||
    captionStyle.background.opacity !== DEFAULT_GLOBAL_STYLE.background.opacity ||
    captionStyle.background.paddingEm !== DEFAULT_GLOBAL_STYLE.background.paddingEm ||
    captionStyle.background.radiusEm !== DEFAULT_GLOBAL_STYLE.background.radiusEm;
  const shows = (title: string) => !groups || groups.includes(title);
  const bare = groups?.length === 1;
  // Inside a titled group, "Shadow blur" only needs to read "Blur".
  const short = (text: string) => (groups ? text : undefined);
  return <>
    {shows("Text") && <StyleControlSection bare={bare} title="Text" defaultOpen>
      <Range label="Size" value={captionStyle.fontSize} min={0.025} max={0.12} step={0.005} onChange={(v) => slider("fontSize", v)} events={sliderEvents} />
      <ScriptSizeRange
        label="Sinhala size"
        property="sinhalaSizeScale"
        value={captionStyle.sinhalaSizeScale}
        scope={scriptSizeScope}
        overridden={sinhalaSizeOverridden}
        onChange={(v) => slider("sinhalaSizeScale", v)}
        onReset={onResetScriptSize}
        events={sliderEvents}
      />
      <ScriptSizeRange
        label="English size"
        property="latinSizeScale"
        value={captionStyle.latinSizeScale}
        scope={scriptSizeScope}
        overridden={latinSizeOverridden}
        onChange={(v) => slider("latinSizeScale", v)}
        onReset={onResetScriptSize}
        events={sliderEvents}
      />
      <Range label="Letter spacing" value={captionStyle.letterSpacingEm} min={-0.05} max={0.2} step={0.01} onChange={(v) => slider("letterSpacingEm", v)} events={sliderEvents} />
      <Range label="Line height" value={captionStyle.lineHeight} min={0.9} max={2} step={0.05} onChange={(v) => slider("lineHeight", v)} events={sliderEvents} />
      <Range label="Maximum line width" value={captionStyle.maxLineWidth} min={0.4} max={0.95} step={0.05} onChange={(v) => slider("maxLineWidth", v)} events={sliderEvents} />
      <Select label="Alignment" value={captionStyle.alignment} values={["left", "center", "right"]} onChange={(v) => setProperty("alignment", v as CaptionGlobalStyle["alignment"])} />
      <Range label="Rotation" value={captionStyle.rotationDeg ?? 0} min={-90} max={90} step={1} onChange={(v) => slider("rotationDeg", v)} events={sliderEvents} />
      <Range label="Opacity" value={captionStyle.opacity ?? 1} min={0.1} max={1} step={0.05} onChange={(v) => slider("opacity", v)} events={sliderEvents} />
    </StyleControlSection>}
    {shows("Fill and color") && <StyleControlSection bare={bare} title="Fill and color" defaultOpen>
      <div className="cd-metal-fills" role="group" aria-label="Metallic fills">
        {METALLIC_FILLS.map((preset) => (
          <button key={preset.id} type="button" className="cd-metal-fill" aria-pressed={activeMetallicFill(captionStyle.textFill) === preset.id}
            onClick={() => setStylePatch({ fillColor: preset.fill.stops[0], fc: preset.fill.stops[0], textFill: { ...preset.fill, stops: [...preset.fill.stops] as CaptionGlobalStyle["textFill"]["stops"] } })}>
            <svg className="cd-metal-swatch" viewBox="0 0 22 22" aria-hidden="true">
              <defs>
                <linearGradient id={`${metalId}-${preset.id}`} x1="0" y1="0" x2="0" y2="1" gradientTransform={`rotate(${preset.fill.angleDeg - 90} 0.5 0.5)`}>
                  {preset.fill.stops.map((stop, index) => <stop key={stop} offset={index / (preset.fill.stops.length - 1)} stopColor={stop} />)}
                </linearGradient>
              </defs>
              <circle cx="11" cy="11" r="10.5" fill={`url(#${metalId}-${preset.id})`} />
            </svg>
            {preset.label}
          </button>
        ))}
      </div>
      <Select label="Fill mode" value={captionStyle.textFill.mode} values={["solid", "linear-gradient"]} onChange={(mode) => setProperty("textFill", { ...captionStyle.textFill, mode: mode as CaptionGlobalStyle["textFill"]["mode"] })} />
      <Color label="Fill" value={captionStyle.fillColor} onChange={(v) => {
        setStylePatch({ fillColor: v, fc: v, textFill: { ...captionStyle.textFill, stops: captionStyle.textFill.stops.length === 3 ? [v, captionStyle.textFill.stops[1], captionStyle.textFill.stops[2]] : [v, captionStyle.textFill.stops[1]] } });
      }} />
      {captionStyle.textFill.mode === "linear-gradient" && <>
        <Color label="Gradient second color" value={captionStyle.textFill.stops[1]} onChange={(v) => setProperty("textFill", { ...captionStyle.textFill, stops: captionStyle.textFill.stops.length === 3 ? [captionStyle.textFill.stops[0], v, captionStyle.textFill.stops[2]] : [captionStyle.textFill.stops[0], v] })} />
        <label className="cd-checkbox-label"><input type="checkbox" checked={captionStyle.textFill.stops.length === 3} onChange={(event) => setProperty("textFill", { ...captionStyle.textFill, stops: event.target.checked ? [captionStyle.textFill.stops[0], captionStyle.textFill.stops[1], captionStyle.textFill.stops.at(-1) ?? captionStyle.fillColor] : [captionStyle.textFill.stops[0], captionStyle.textFill.stops.at(-1) ?? captionStyle.fillColor] })} /><span>Use a third gradient color</span></label>
        {captionStyle.textFill.stops.length === 3 && <Color label="Gradient third color" value={captionStyle.textFill.stops[2]} onChange={(v) => setProperty("textFill", { ...captionStyle.textFill, stops: [captionStyle.textFill.stops[0], captionStyle.textFill.stops[1], v] })} />}
        <Range label="Gradient angle" value={captionStyle.textFill.angleDeg} min={0} max={360} step={1} onChange={(angleDeg) => nestedSlider("textFill", { ...captionStyle.textFill, angleDeg })} events={sliderEvents} />
      </>}
      <OptionalColor label="Separate Sinhala color" value={captionStyle.sinhalaFillColor} fallback={captionStyle.fillColor} onChange={(v) => setProperty("sinhalaFillColor", v)} />
      <OptionalColor label="Separate English color" value={captionStyle.englishFillColor} fallback={captionStyle.fillColor} onChange={(v) => setProperty("englishFillColor", v)} />
      <OptionalColor label="First-word accent" value={captionStyle.firstWordAccentColor} fallback={captionStyle.fillColor} onChange={(v) => setProperty("firstWordAccentColor", v)} />
    </StyleControlSection>}
    {shows("Outline") && <StyleControlSection title="Outline" defaultOpen={Boolean(groups) || outlineCustomized}>
      <Color label="Outline" display={short("Color")} value={captionStyle.outlineColor} onChange={(v) => setProperty("outlineColor", v)} />
      <Range label="Outline width" display={short("Width")} value={captionStyle.outlineWidthEm} min={0} max={0.3} step={0.01} onChange={(v) => slider("outlineWidthEm", v)} events={sliderEvents} />
    </StyleControlSection>}
    {shows("Shadow") && <StyleControlSection title="Shadow" defaultOpen={Boolean(groups) || shadowCustomized}>
      <Select label="Shadow preset" display={short("Preset")} value={captionStyle.shadowPreset} values={["none", "soft", "default", "strong", "darker", "wide-blur", "custom"]} onChange={(preset) => setStylePatch(preset === "custom" ? { shadowPreset: "custom" } : styleWithShadowPreset(captionStyle, preset as Exclude<CaptionGlobalStyle["shadowPreset"], "custom">))} />
      <Color label="Shadow" display={short("Color")} value={captionStyle.shadowColor} onChange={(v) => setStylePatch({ shadowColor: v, shadowPreset: "custom" })} />
      <Range label="Shadow blur" display={short("Blur")} value={captionStyle.shadowBlurEm} min={0} max={0.5} step={0.01} onChange={(shadowBlurEm) => patchSlider({ shadowBlurEm, shadowPreset: "custom" }, "shadowBlurEm")} events={sliderEvents} />
      <Range label="Shadow X offset" display={short("X offset")} value={captionStyle.shadowOffsetXEm} min={-0.5} max={0.5} step={0.01} onChange={(shadowOffsetXEm) => patchSlider({ shadowOffsetXEm, shadowPreset: "custom" }, "shadowOffsetXEm")} events={sliderEvents} />
      <Range label="Shadow Y offset" display={short("Y offset")} value={captionStyle.shadowOffsetYEm} min={-0.5} max={0.5} step={0.01} onChange={(shadowOffsetYEm) => patchSlider({ shadowOffsetYEm, shadowPreset: "custom" }, "shadowOffsetYEm")} events={sliderEvents} />
    </StyleControlSection>}
    {shows("Glow") && <StyleControlSection title="Glow" defaultOpen={Boolean(groups) || glowCustomized}>
      <Color label="Glow" display={short("Color")} value={captionStyle.glow.color} onChange={(color) => setProperty("glow", { ...captionStyle.glow, color })} />
      <Range label="Glow blur" display={short("Blur")} value={captionStyle.glow.blurEm} min={0} max={1} step={0.01} onChange={(blurEm) => nestedSlider("glow", { ...captionStyle.glow, blurEm })} events={sliderEvents} />
      <Range label="Glow strength" display={short("Strength")} value={captionStyle.glow.strength} min={0} max={1} step={0.05} onChange={(strength) => nestedSlider("glow", { ...captionStyle.glow, strength })} events={sliderEvents} />
    </StyleControlSection>}
    {shows("Background") && <StyleControlSection bare={bare} title="Background" defaultOpen={Boolean(groups) || backgroundCustomized}>
      <Select label="Background" display={short("Shape")} value={captionStyle.background.mode} values={["none", "box", "pill"]} onChange={(mode) => setProperty("background", { ...captionStyle.background, mode: mode as "none" | "box" | "pill" })} />
      {!groups && captionStyle.background.mode === "none" && <p className="cd-style-section-helper">Choose Box or Pill to edit background color and spacing.</p>}
      {!(groups && captionStyle.background.mode === "none") && <>
      <Color disabled={captionStyle.background.mode === "none"} label="Background color" display={short("Color")} value={captionStyle.background.color} onChange={(color) => setProperty("background", { ...captionStyle.background, color })} />
      <Range disabled={captionStyle.background.mode === "none"} label="Background opacity" display={short("Opacity")} value={captionStyle.background.opacity} min={0} max={1} step={0.05} onChange={(opacity) => setBackground({ ...captionStyle.background, opacity })} events={sliderEvents} />
      <Range disabled={captionStyle.background.mode === "none"} label="Background padding" display={short("Padding")} value={captionStyle.background.paddingEm} min={0} max={1} step={0.05} onChange={(paddingEm) => setBackground({ ...captionStyle.background, paddingEm })} events={sliderEvents} />
      <Range disabled={captionStyle.background.mode === "none"} label="Background radius" display={short("Corner radius")} value={captionStyle.background.radiusEm} min={0} max={1} step={0.05} onChange={(radiusEm) => setBackground({ ...captionStyle.background, radiusEm })} events={sliderEvents} />
      </>}
    </StyleControlSection>}
  </>;
}

function StyleControlSection({ title, defaultOpen, bare = false, children }: Readonly<{
  /** Drop the collapsible heading when this is the only group on screen. */
  bare?: boolean;
  title: string;
  defaultOpen: boolean;
  children: React.ReactNode;
}>) {
  const [open, setOpen] = useState(defaultOpen);
  const contentId = useId();
  if (bare) return <section className="cd-style-control-section" aria-label={title}>
    <div className="cd-style-control-section-content">{children}</div>
  </section>;
  return <section className="cd-style-control-section" aria-labelledby={`${contentId}-heading`}>
    <h3 className="cd-style-control-section-heading" id={`${contentId}-heading`}>
      <button
        type="button"
        className="cd-style-control-section-toggle"
        aria-expanded={open}
        aria-controls={contentId}
        onClick={() => setOpen((current) => !current)}
      >
        <span>{title}</span>
        <span aria-hidden="true">{open ? "−" : "+"}</span>
      </button>
    </h3>
    <div id={contentId} className="cd-style-control-section-content" hidden={!open}>
      {children}
    </div>
  </section>;
}

function OptionalColor({ label, value, fallback, onChange }: Readonly<{
  label: string;
  value: string | null;
  fallback: string;
  onChange: (value: string | null) => void;
}>) {
  return <div className="cd-control-group"><label className="cd-checkbox-label"><input type="checkbox" checked={value !== null} onChange={(event) => onChange(event.target.checked ? fallback : null)} /><span>{label}</span></label>{value !== null && <Color label={`${label} value`} value={value} onChange={onChange} />}</div>;
}

function Range({ label, display, value, min, max, step, onChange, events, disabled = false, format }: Readonly<{ label: string; display?: string; value: number; min: number; max: number; step: number; onChange: (value: number) => void; events: { onPointerDown: () => void; onPointerUp: () => void }; disabled?: boolean; format?: (value: number) => string }>) {
  return <label className="cd-control-group"><span className="cd-control-label">{display ?? label}<span className="cd-range-colon">: </span><span className="cd-range-value">{format ? format(value) : value}</span></span><input className="cd-panel-range" type="range" aria-label={display ? label : undefined} value={value} min={min} max={max} step={step} disabled={disabled} onChange={(event) => onChange(Number(event.target.value))} {...events} /></label>;
}

function ScriptSizeRange({ label, property, value, scope, overridden, onChange, onReset, events }: Readonly<{
  label: string;
  property: "sinhalaSizeScale" | "latinSizeScale";
  value: number | undefined;
  scope: Scope;
  overridden: boolean;
  onChange: (value: number) => void;
  onReset: (property: "sinhalaSizeScale" | "latinSizeScale") => void;
  events: { onPointerDown: () => void; onPointerUp: () => void };
}>) {
  const scale = Math.round((value ?? 1) * 100) / 100;
  const resetDisabled = scope === "selected" ? !overridden : scale === 1;
  return <div className="cd-script-size-control">
    <Range
      label={label}
      value={scale}
      min={0.6}
      max={1.6}
      step={0.05}
      onChange={onChange}
      events={events}
      format={(next) => `${Math.round(next * 100)}%`}
    />
    <div className="cd-script-size-meta">
      {scope === "selected" && <span className="cd-script-size-state">{overridden ? "Override" : "Inherited from Global"}</span>}
      <Button
        type="button"
        size="sm"
        variant="ghost"
        className="cd-script-size-reset"
        disabled={resetDisabled}
        onClick={() => onReset(property)}
        aria-label={`Reset ${label}`}
      >
        Reset
      </Button>
    </div>
  </div>;
}

function Color({ label, display, value, onChange, disabled = false }: Readonly<{ label: string; display?: string; value: string; onChange: (value: string) => void; disabled?: boolean }>) {
  const safeValue = /^#[0-9a-f]{6}$/iu.test(value) ? value : ["#", "000000"].join("");
  return <label className="cd-control-group"><span className="cd-control-label">{display ?? label}</span><input className="cd-style-color" type="color" aria-label={display ? label : undefined} value={safeValue} disabled={disabled} onChange={(event) => onChange(event.target.value)} /></label>;
}

function Select({ label, display, value, values, onChange }: Readonly<{ label: string; display?: string; value: string; values: readonly string[]; onChange: (value: string) => void }>) {
  return <label className="cd-control-group"><span className="cd-control-label">{display ?? label}</span><select className="cd-control-select" aria-label={display ? label : undefined} value={value} onChange={(event) => onChange(event.target.value)}>{values.map((item) => <option key={item} value={item}>{item}</option>)}</select></label>;
}
