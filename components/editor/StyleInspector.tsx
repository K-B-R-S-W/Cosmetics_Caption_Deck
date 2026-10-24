"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import { Button } from "@/components/ui/Button";
import { ModalDialog } from "@/components/ui/ModalDialog";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import {
  BUILTIN_CAPTION_TEMPLATES,
  CAPTION_TEMPLATE_SAMPLE,
  canonicalStructuralEqual,
  configurationFromPreset,
  configurationFromTemplate,
  createProjectStylePreset,
  resolveCaptionStyle,
  type BuiltinCaptionTemplate,
  type CaptionCommand,
  type CaptionGlobalStyle,
  type ProjectDocument,
  type ProjectStyleConfiguration,
  type StyleConfigurationOutcome,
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
import { FONT_INVENTORY } from "@/lib/fonts/fontInventory";
import { paintFrame } from "@/lib/renderer/canvasRenderer";

type Scope = "global" | "selected";
type Section = "templates" | "styles" | "fonts" | "presets";
type TemplateApplyScope = "all" | "selected";
type AppliedTemplate = Readonly<{
  id: string;
  scope: TemplateApplyScope;
  cueId?: string;
}>;
export type TemplatePreviewFrame = "bright" | "dark" | "skin-tone" | "product-shelf";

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
  };
  context.fillStyle = frame === "bright"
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
  configuration,
  frame = "product-shelf",
  fontReadinessKey,
  label,
  sampleText = CAPTION_TEMPLATE_SAMPLE,
}: Readonly<{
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
    paintPreviewSource(sourceContext, source.width, source.height, frame);
    const words = sampleText.split(/\s+/u);
    paintFrame(context, source, canvas.width, canvas.height, 1.1, [{
      s: 0,
      e: 3,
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
        start: index * (3 / words.length),
        end: (index + 1) * (3 / words.length),
      })),
    }], configuration.style, canvas.width, canvas.height);
  }, [configuration, fontReadinessKey, frame, sampleText]);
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
}: Readonly<{
  document: ProjectDocument;
  dispatch: (command: CaptionCommand) => void;
  styleConfigurationOutcome?: StyleConfigurationOutcome | null;
  legacyFontStatus?: "idle" | "loading" | "loaded" | "error";
  legacyWarningCharacters?: readonly string[];
}>) {
  const [scope, setScope] = useState<Scope>("global");
  const [section, setSection] = useState<Section>("templates");
  const [templateApplyScope, setTemplateApplyScope] = useState<TemplateApplyScope>("all");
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
      <SegmentedControl
        options={[
          { value: "templates", label: "Templates" },
          { value: "styles", label: "Styles" },
          { value: "fonts", label: "Fonts" },
          { value: "presets", label: "Presets" },
        ]}
        value={section}
        onChange={(nextSection) => {
          setSection(nextSection);
          if (nextSection === "presets" && presetState === "idle") void loadPresets();
        }}
        name="caption-style-section"
        size="sm"
        ariaLabel="Caption style section"
      />

      {section === "templates" && (
        <TemplatesPane
          current={currentConfiguration}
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
        />
      )}

      {(section === "styles" || section === "fonts") && (
        <>
          <SegmentedControl
            options={[{ value: "global", label: "Global" }, { value: "selected", label: "Selected cue" }]}
            value={effectiveScope}
            onChange={setScope}
            name="caption-style-scope"
            size="sm"
            ariaLabel="Caption style scope"
          />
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
            <FontsPane
              captionStyle={style}
              setProperty={setProperty}
              legacyFontStatus={legacyFontStatus}
              legacyWarningCharacters={legacyWarningCharacters}
            />
          ) : (
            <StylesPane
              captionStyle={style}
              setProperty={setProperty}
              slider={slider}
              setBackground={(background) => setProperty("background", background, interactionId.current)}
              sliderEvents={sliderEvents}
            />
          )}
          {effectiveScope === "selected" && selectedCue && (
            <Button size="sm" variant="secondary" onClick={() => dispatch({ type: "resetCueStyle", cueId: selectedCue.id })}>
              Reset selected cue to Global
            </Button>
          )}
        </>
      )}

      {section === "presets" && (
        <PresetsPane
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

      <PresetNotice message={presetNotice} />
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
  return <label className="cd-checkbox-label"><input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} /><span>Also clear per-cue style, transition, and position overrides</span></label>;
}

function TemplatesPane({
  current,
  selectedCue,
  sampleText,
  clearOverrides,
  applyScope,
  lastAppliedTemplate,
  onApplyScopeChange,
  onClearOverridesChange,
  onApply,
}: Readonly<{
  current: ProjectStyleConfiguration;
  selectedCue?: ProjectDocument["cues"][number];
  sampleText: string;
  clearOverrides: boolean;
  applyScope: TemplateApplyScope;
  lastAppliedTemplate: AppliedTemplate | null;
  onApplyScopeChange: (scope: TemplateApplyScope) => void;
  onClearOverridesChange: (checked: boolean) => void;
  onApply: (template: BuiltinCaptionTemplate) => void;
}>) {
  return <section className="cd-template-section" aria-labelledby="caption-templates-heading">
    <div>
      <h3 id="caption-templates-heading" className="cd-panel-heading">CaptionDeck templates</h3>
      <p className="cd-panel-desc">Proposed footage colors. Applying a template is one undoable edit.</p>
    </div>
    <SegmentedControl
      options={[
        { value: "all", label: "All captions" },
        { value: "selected", label: "Selected caption", disabled: !selectedCue },
      ]}
      value={applyScope}
      onChange={onApplyScopeChange}
      name="template-apply-scope"
      size="sm"
      ariaLabel="Apply template to"
    />
    {applyScope === "selected"
      ? <p className="cd-panel-desc">Selected-caption apply changes only this caption&apos;s style and transition.</p>
      : <ClearOverrides checked={clearOverrides} onChange={onClearOverridesChange} />}
    <div className="cd-template-grid">
      {BUILTIN_CAPTION_TEMPLATES.map((template) => {
        const matches = lastAppliedTemplate?.scope === "selected"
          ? Boolean(selectedCue) && canonicalStructuralEqual(
            {
              style: selectedCue?.styleOverride,
              transition: selectedCue?.transitionOverride,
            },
            { style: template.style, transition: template.transition },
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
        return <button
          key={template.id}
          type="button"
          className="cd-template-card"
          aria-pressed={selected}
          aria-label={`Apply ${template.name} template`}
          onClick={() => onApply(template)}
        >
          <span className="cd-template-card-header"><strong>{template.name}</strong><span aria-hidden="true">{selected ? "✓" : ""}</span></span>
          <TemplatePreviewCanvas configuration={template} sampleText={sampleText} label={`${template.name} preview: ${sampleText}`} />
          <span className="cd-template-description">{template.description}</span>
          <span className="cd-template-proposed">Proposed colors</span>
          {appliedState && <span className="cd-template-proposed">{appliedState}</span>}
        </button>;
      })}
    </div>
  </section>;
}

function PresetsPane(props: Readonly<{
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
      <h3 id="caption-presets-heading" className="cd-panel-heading">Your presets</h3>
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
  captionStyle,
  setProperty,
  legacyFontStatus,
  legacyWarningCharacters,
}: Readonly<{
  captionStyle: CaptionGlobalStyle;
  setProperty: <K extends keyof CaptionGlobalStyle>(property: K, value: CaptionGlobalStyle[K]) => void;
  legacyFontStatus: "idle" | "loading" | "loaded" | "error";
  legacyWarningCharacters: readonly string[];
}>) {
  const usesLegacySinhala = captionStyle.sinhalaRendering === "fm-abhaya";
  return <>
    <label className="cd-control-group"><span className="cd-control-label">Sinhala rendering</span><select className="cd-control-select" value={captionStyle.sinhalaRendering} onChange={(event) => setProperty("sinhalaRendering", event.target.value as CaptionGlobalStyle["sinhalaRendering"])}><option value="unicode">Unicode Noto Sans Sinhala</option><option value="fm-abhaya">FM Abhaya</option></select></label>
    <p className="cd-panel-desc">FM Abhaya is for matching legacy-font layouts. Caption text remains Unicode.</p>
    {captionStyle.sinhalaRendering === "fm-abhaya" && (
      <p className="cd-panel-desc" role="status" aria-live="polite">
        {legacyFontStatus === "loading" && "Loading FM Abhaya…"}
        {legacyFontStatus === "loaded" && "FM Abhaya loaded from the bundled verified file."}
        {legacyFontStatus === "error" && "FM Abhaya could not load. This project is using Unicode Noto Sans Sinhala instead."}
      </p>
    )}
    {legacyWarningCharacters.length > 0 && (
      <p className="cd-preset-notice" role="alert">
        {legacyWarningCharacters.length} characters cannot be drawn in FM Abhaya: {legacyWarningCharacters.join(" ")}. They use Unicode Noto Sans Sinhala.
      </p>
    )}
    {usesLegacySinhala ? (
      <div className="cd-control-group" role="group" aria-label="Effective font families">
        <span className="cd-control-label">Effective fonts</span>
        <p className="cd-panel-desc">
          Sinhala: FM Abhaya (legacy keys), Latin and digits: Inter, fallback: Noto Sans Sinhala for characters FM Abhaya cannot draw
        </p>
      </div>
    ) : (
      <label className="cd-control-group"><span className="cd-control-label">Font family</span><select className="cd-control-select" value={captionStyle.fontFamily} onChange={(event) => setProperty("fontFamily", event.target.value as CaptionGlobalStyle["fontFamily"])}>{FONT_INVENTORY.filter((font) => font.id !== "fm-abhaya").map((font) => <option key={font.id} value={font.id}>{font.name} · {font.encoding}</option>)}</select></label>
    )}
    <label className="cd-control-group"><span className="cd-control-label">{usesLegacySinhala ? "Latin and fallback weight" : "Verified weight"}</span><select className="cd-control-select" value={captionStyle.fontWeight} onChange={(event) => setProperty("fontWeight", Number(event.target.value) as 400 | 700)}><option value="400">Regular 400</option><option value="700">Bold 700</option></select></label>
    {usesLegacySinhala && (
      <p className="cd-panel-desc">
        FM Abhaya is available only at Regular 400. The selected weight applies to Inter and the Noto Sans Sinhala fallback.
      </p>
    )}
    <label className="cd-checkbox-label"><input type="checkbox" checked={false} disabled /><span>{usesLegacySinhala ? "Italic unavailable for FM Abhaya, Inter, and Noto Sans Sinhala bundled files" : "Italic unavailable in the bundled files"}</span></label>
    <p className="cd-panel-desc">All fonts are bundled locally. Remote fonts are not supported.</p>
  </>;
}

function StylesPane({ captionStyle, setProperty, slider, setBackground, sliderEvents }: Readonly<{
  captionStyle: CaptionGlobalStyle;
  setProperty: <K extends keyof CaptionGlobalStyle>(property: K, value: CaptionGlobalStyle[K], interaction?: string) => void;
  slider: (property: keyof CaptionGlobalStyle, value: number) => void;
  setBackground: (background: CaptionGlobalStyle["background"]) => void;
  sliderEvents: { onPointerDown: () => void; onPointerUp: () => void };
}>) {
  return <>
    <Range label="Size" value={captionStyle.fontSize} min={0.025} max={0.12} step={0.005} onChange={(v) => slider("fontSize", v)} events={sliderEvents} />
    <Range label="Letter spacing" value={captionStyle.letterSpacingEm} min={-0.05} max={0.2} step={0.01} onChange={(v) => slider("letterSpacingEm", v)} events={sliderEvents} />
    <Range label="Line height" value={captionStyle.lineHeight} min={0.9} max={2} step={0.05} onChange={(v) => slider("lineHeight", v)} events={sliderEvents} />
    <Range label="Maximum line width" value={captionStyle.maxLineWidth} min={0.4} max={0.95} step={0.05} onChange={(v) => slider("maxLineWidth", v)} events={sliderEvents} />
    <Select label="Alignment" value={captionStyle.alignment} values={["left", "center", "right"]} onChange={(v) => setProperty("alignment", v as CaptionGlobalStyle["alignment"])} />
    <Color label="Fill" value={captionStyle.fillColor} onChange={(v) => setProperty("fillColor", v)} />
    <Color label="Outline" value={captionStyle.outlineColor} onChange={(v) => setProperty("outlineColor", v)} />
    <Range label="Outline width" value={captionStyle.outlineWidthEm} min={0} max={0.3} step={0.01} onChange={(v) => slider("outlineWidthEm", v)} events={sliderEvents} />
    <Color label="Shadow" value={captionStyle.shadowColor} onChange={(v) => setProperty("shadowColor", v)} />
    <Range label="Shadow blur" value={captionStyle.shadowBlurEm} min={0} max={0.5} step={0.01} onChange={(v) => slider("shadowBlurEm", v)} events={sliderEvents} />
    <Range label="Shadow X offset" value={captionStyle.shadowOffsetXEm} min={-0.5} max={0.5} step={0.01} onChange={(v) => slider("shadowOffsetXEm", v)} events={sliderEvents} />
    <Range label="Shadow Y offset" value={captionStyle.shadowOffsetYEm} min={-0.5} max={0.5} step={0.01} onChange={(v) => slider("shadowOffsetYEm", v)} events={sliderEvents} />
    <Select label="Background" value={captionStyle.background.mode} values={["none", "box", "pill"]} onChange={(mode) => setProperty("background", { ...captionStyle.background, mode: mode as "none" | "box" | "pill" })} />
    <Color label="Background color" value={captionStyle.background.color} onChange={(color) => setProperty("background", { ...captionStyle.background, color })} />
    <Range label="Background opacity" value={captionStyle.background.opacity} min={0} max={1} step={0.05} onChange={(opacity) => setBackground({ ...captionStyle.background, opacity })} events={sliderEvents} />
    <Range label="Background padding" value={captionStyle.background.paddingEm} min={0} max={1} step={0.05} onChange={(paddingEm) => setBackground({ ...captionStyle.background, paddingEm })} events={sliderEvents} />
    <Range label="Background radius" value={captionStyle.background.radiusEm} min={0} max={1} step={0.05} onChange={(radiusEm) => setBackground({ ...captionStyle.background, radiusEm })} events={sliderEvents} />
  </>;
}

function Range({ label, value, min, max, step, onChange, events }: Readonly<{ label: string; value: number; min: number; max: number; step: number; onChange: (value: number) => void; events: { onPointerDown: () => void; onPointerUp: () => void } }>) {
  return <label className="cd-control-group"><span className="cd-control-label">{label}: {value}</span><input className="cd-panel-range" type="range" value={value} min={min} max={max} step={step} onChange={(event) => onChange(Number(event.target.value))} {...events} /></label>;
}

function Color({ label, value, onChange }: Readonly<{ label: string; value: string; onChange: (value: string) => void }>) {
  const safeValue = /^#[0-9a-f]{6}$/iu.test(value) ? value : ["#", "000000"].join("");
  return <label className="cd-control-group"><span className="cd-control-label">{label}</span><input className="cd-style-color" type="color" value={safeValue} onChange={(event) => onChange(event.target.value)} /></label>;
}

function Select({ label, value, values, onChange }: Readonly<{ label: string; value: string; values: readonly string[]; onChange: (value: string) => void }>) {
  return <label className="cd-control-group"><span className="cd-control-label">{label}</span><select className="cd-control-select" value={value} onChange={(event) => onChange(event.target.value)}>{values.map((item) => <option key={item} value={item}>{item}</option>)}</select></label>;
}
