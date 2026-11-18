// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useReducer } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  createProjectDocument,
  createProjectStylePreset,
  createCaptionEditorState,
  captionEditorReducer,
  fromTranscriptionResult,
  getBuiltinCaptionTemplate,
} from "@/lib/captions";
import type { CaptionPresetDto } from "@/lib/captions/presetApi";
import { persistedProjection } from "@/lib/projects/projectDocument";
import { paintFrame } from "@/lib/renderer/canvasRenderer";
import { StyleInspector, TemplatePreviewCanvas } from "./StyleInspector";

function ReducerHarness({ document = documentWithSelection() }: { document?: ReturnType<typeof createProjectDocument> }) {
  const [state, dispatch] = useReducer(captionEditorReducer, document, createCaptionEditorState);
  return <>
    <StyleInspector
      document={state.present}
      dispatch={dispatch}
      styleConfigurationOutcome={state.styleConfigurationOutcome}
    />
    <button type="button" onClick={() => dispatch({
      type: "setGlobalStyleProperty",
      property: "fillColor",
      value: "#123456",
    })}>Customize style</button>
    <button type="button" onClick={() => dispatch({ type: "undo" })}>Test undo</button>
    <button type="button" onClick={() => dispatch({ type: "redo" })}>Test redo</button>
    <button type="button" onClick={() => state.present.selectedCueId && dispatch({
      type: "setCueStyleProperty",
      cueId: state.present.selectedCueId,
      property: "fillColor",
      value: "#abcdef",
    })}>Customize selected style</button>
    <span data-testid="sinhala-state">
      {`${String(state.present.globalStyle.sinhalaSizeScale)}|${String(state.present.cues[0]?.styleOverride?.sinhalaSizeScale)}`}
    </span>
    <span data-testid="latin-state">
      {`${String(state.present.globalStyle.latinSizeScale)}|${String(state.present.cues[0]?.styleOverride?.latinSizeScale)}`}
    </span>
  </>;
}

const presetClient = vi.hoisted(() => ({
  listCaptionPresets: vi.fn(),
  createCaptionPreset: vi.fn(),
  duplicateCaptionPreset: vi.fn(),
  renameCaptionPreset: vi.fn(),
  deleteCaptionPreset: vi.fn(),
}));

vi.mock("@/lib/renderer/canvasRenderer", () => ({ paintFrame: vi.fn() }));
vi.mock("@/lib/captions/presetClient", async () => {
  const actual = await vi.importActual("@/lib/captions/presetClient");
  return { ...actual, ...presetClient };
});

afterEach(() => {
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});
beforeEach(() => {
  vi.clearAllMocks();
  HTMLDialogElement.prototype.showModal = function showModal() {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function close() {
    this.removeAttribute("open");
  };
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  presetClient.listCaptionPresets.mockResolvedValue([]);
});

function documentWithSelection() {
  let idSequence = 0;
  const cues = fromTranscriptionResult(
    [{ s: 0, e: 1, t: "සිංහල Caption" }],
    () => `stable-${idSequence += 1}`,
  );
  return createProjectDocument({ cues, selectedCueId: cues[0].id });
}

function savedPreset(name = "Saved look"): CaptionPresetDto {
  const result = createProjectStylePreset(name, createProjectDocument());
  if (!result.ok) throw new Error(result.error.message);
  return {
    id: "11111111-1111-4111-8111-111111111111",
    preset: result.preset,
    notices: [],
    createdAt: "2026-10-21T00:00:00Z",
    updatedAt: "2026-10-21T00:00:00Z",
  };
}

describe("StyleInspector", () => {
  it.each(["voice-sweep", "voice-sweep-box"] as const)("renders %s tiles/gallery at a fixed half sweep with explicit word timing", (id) => {
    const canvasContext = { fillRect: vi.fn(), fillStyle: "" } as unknown as CanvasRenderingContext2D;
    vi.mocked(HTMLCanvasElement.prototype.getContext).mockReturnValue(canvasContext);
    const template = getBuiltinCaptionTemplate(id);
    for (const animateWords of [true, false]) {
      vi.clearAllMocks();
      vi.stubGlobal("requestAnimationFrame", vi.fn());
      const { unmount } = render(<TemplatePreviewCanvas halfSweepPreview animateWords={animateWords}
        configuration={template} label="Half-swept sample" />);
      expect(paintFrame).toHaveBeenCalledTimes(1);
      const args = vi.mocked(paintFrame).mock.calls[0];
      expect(args[4]).toBe(1.5);
      expect(args[5][0].highlight).toEqual(template.highlight);
      expect(args[5][0].words).toHaveLength(6);
      expect(args[5][0].words![0]).toMatchObject({ start: 0, end: 0.5 });
      expect(args[5][0].words![5]).toMatchObject({ start: 2.5, end: 3 });
      expect(requestAnimationFrame).not.toHaveBeenCalled();
      unmount();
    }
  });

  it("animates template-card words through the shared renderer and pauses for reduced motion", () => {
    const callbacks: FrameRequestCallback[] = [];
    vi.stubGlobal("requestAnimationFrame", vi.fn((callback: FrameRequestCallback) => {
      callbacks.push(callback);
      return callbacks.length;
    }));
    vi.stubGlobal("cancelAnimationFrame", vi.fn());
    vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false })));
    const canvasContext = { fillRect: vi.fn(), fillStyle: "" } as unknown as CanvasRenderingContext2D;
    vi.mocked(HTMLCanvasElement.prototype.getContext).mockReturnValue(canvasContext);
    const template = getBuiltinCaptionTemplate("radiant-gold");
    const { unmount } = render(
      <TemplatePreviewCanvas animateWords configuration={template} label="Animated template" />,
    );

    expect(requestAnimationFrame).toHaveBeenCalledTimes(1);
    act(() => callbacks.shift()?.(0));
    act(() => callbacks.shift()?.(750));
    act(() => callbacks.shift()?.(3_500));
    act(() => callbacks.shift()?.(4_000));
    expect(vi.mocked(paintFrame).mock.calls.map((call) => call[4]))
      .toEqual([0, 0.75, 2.999, 0.1]);
    unmount();

    vi.clearAllMocks();
    vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: true })));
    render(<TemplatePreviewCanvas animateWords configuration={template} label="Reduced template" />);
    expect(paintFrame).toHaveBeenCalledTimes(1);
    expect(vi.mocked(paintFrame).mock.calls[0][4]).toBe(1.1);
    expect(requestAnimationFrame).not.toHaveBeenCalled();
  });

  it("repaints the Fonts-pane sample when FM Abhaya becomes ready", async () => {
    const canvasContext = {
      fillRect: vi.fn(),
      fillStyle: "",
    } as unknown as CanvasRenderingContext2D;
    vi.mocked(HTMLCanvasElement.prototype.getContext).mockReturnValue(canvasContext);
    const project = documentWithSelection();
    project.globalStyle = { ...project.globalStyle, sinhalaRendering: "fm-abhaya" };
    const { rerender } = render(
      <StyleInspector
        document={project}
        dispatch={vi.fn()}
        legacyFontStatus="idle"
      />,
    );
    fireEvent.click(screen.getByRole("radio", { name: "Fonts" }));
    await waitFor(() => expect(paintFrame).toHaveBeenCalled());
    const beforeReady = vi.mocked(paintFrame).mock.calls.length;

    rerender(
      <StyleInspector
        document={project}
        dispatch={vi.fn()}
        legacyFontStatus="loaded"
      />,
    );
    await waitFor(() => expect(vi.mocked(paintFrame).mock.calls.length).toBeGreaterThan(beforeReady));
  });

  it("offers Templates, Styles, Fonts, and Presets as one keyboard-operable group", () => {
    render(<StyleInspector document={documentWithSelection()} dispatch={vi.fn()} />);
    const group = screen.getByRole("radiogroup", { name: "Caption style section" });
    expect(group).toBeVisible();
    expect(within(group).getAllByRole("radio").map((radio) => (radio as HTMLInputElement).value))
      .toEqual(["templates", "styles", "fonts", "presets"]);
  });

  it("selects FM Abhaya rendering and surfaces load and character fallback status", () => {
    const dispatch = vi.fn();
    const document = documentWithSelection();
    document.globalStyle = { ...document.globalStyle, sinhalaRendering: "fm-abhaya" };
    render(
      <StyleInspector
        document={document}
        dispatch={dispatch}
        legacyFontStatus="error"
        legacyWarningCharacters={["ඖ"]}
      />,
    );
    fireEvent.click(screen.getByRole("radio", { name: "Fonts" }));

    expect(screen.getByLabelText("Sinhala rendering")).toHaveValue("fm-abhaya");
    expect(screen.getByRole("group", { name: "Effective font families" })).toHaveTextContent(
      "Sinhala: FM Abhaya (legacy keys), Latin and digits: Inter, fallback: Noto Sans Sinhala for characters FM Abhaya cannot draw",
    );
    expect(screen.getByRole("radiogroup", { name: "English font" })).toBeVisible();
    expect(screen.getByRole("radiogroup", { name: "Sinhala font" })).toBeVisible();
    expect(screen.getByLabelText("Latin and fallback weight")).toHaveValue("700");
    expect(screen.getByText(/FM Abhaya is available only at Regular 400/u)).toBeVisible();
    expect(screen.getByLabelText(/Italic unavailable for FM Abhaya/u)).toBeDisabled();
    expect(screen.getByText(/could not load/u)).toBeVisible();
    expect(screen.getByRole("alert")).toHaveTextContent("1 characters cannot be drawn");
    fireEvent.change(screen.getByLabelText("Sinhala rendering"), {
      target: { value: "unicode" },
    });
    expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({
      type: "setGlobalStyleProperty",
      property: "sinhalaRendering",
      value: "unicode",
    }));
  });

  it("keeps the existing Unicode font controls and accessible labels", () => {
    render(<StyleInspector document={documentWithSelection()} dispatch={vi.fn()} />);
    fireEvent.click(screen.getByRole("radio", { name: "Fonts" }));

    expect(screen.getByLabelText("Sinhala rendering")).toHaveValue("unicode");
    expect(screen.getByRole("radio", { name: /Inter/u })).toBeChecked();
    expect(screen.getByRole("radio", { name: /Noto Sans Sinhala/u })).toBeChecked();
    expect(screen.getByLabelText("Verified weight")).toHaveValue("700");
    const weight = screen.getByLabelText("Verified weight");
    expect(within(weight).getByRole("option", { name: "Regular 400" })).toBeInTheDocument();
    expect(within(weight).getByRole("option", { name: "Bold 700" })).toBeInTheDocument();
    for (const fontName of ["Fredoka", "Baloo 2"]) {
      const option = screen.getByRole("radio", { name: new RegExp(fontName, "u") }).closest("label")!;
      expect(within(option).queryByText("400 / 700")).not.toBeInTheDocument();
      expect(option.querySelector(".cd-font-weight-chip")).toBeNull();
    }
    expect(screen.getByLabelText("Italic unavailable in the bundled files")).toBeDisabled();
    expect(screen.queryByRole("group", { name: "Effective font families" }))
      .not.toBeInTheDocument();
  });

  it("searches categorized font pickers and applies a selected font in scope", () => {
    const dispatch = vi.fn();
    render(<StyleInspector document={documentWithSelection()} dispatch={dispatch} />);
    fireEvent.click(screen.getByRole("radio", { name: "Fonts" }));

    expect(screen.getByRole("heading", { name: "Clean sans" })).toBeVisible();
    expect(screen.getByRole("heading", { name: "Unicode Sinhala" })).toBeVisible();
    fireEvent.change(screen.getByLabelText("Search english font"), {
      target: { value: "Poppins" },
    });
    expect(screen.getByRole("radio", { name: /Poppins/u })).toBeVisible();
    expect(screen.queryByRole("radio", { name: /Montserrat/u })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("radio", { name: /Poppins/u }));
    expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({
      type: "setGlobalStylePatch",
      patch: expect.objectContaining({ fontFamily: "poppins" }),
    }));

    fireEvent.click(screen.getByRole("radio", { name: "Selected cue" }));
    fireEvent.change(screen.getByLabelText("Search sinhala font"), {
      target: { value: "Gemunu Libre" },
    });
    fireEvent.click(screen.getByRole("radio", { name: /Gemunu Libre/u }));
    expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({
      type: "setCueStylePatch",
      patch: expect.objectContaining({ sinhalaFontFamily: "gemunu-libre" }),
    }));
  });

  it("hides known-defect Sinhala fonts and supports arrow-key font selection", () => {
    const dispatch = vi.fn();
    render(<StyleInspector document={documentWithSelection()} dispatch={dispatch} />);
    fireEvent.click(screen.getByRole("radio", { name: "Fonts" }));

    expect(screen.queryByRole("radio", { name: /AF Sigiri/u })).not.toBeInTheDocument();
    expect(screen.queryByRole("radio", { name: /AFSandarenu/u })).not.toBeInTheDocument();
    expect(screen.getByText("Decorative")).toBeInTheDocument();
    const inter = screen.getByRole("radio", { name: /Inter/u });
    inter.focus();
    fireEvent.keyDown(inter, { key: "ArrowDown" });
    expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({
      type: "setGlobalStylePatch",
    }));
  });

  it("shows effective FM fonts and weight for a selected-cue override scope", () => {
    const document = documentWithSelection();
    document.cues = document.cues.map((cue) => ({
      ...cue,
      styleOverride: {
        ...cue.styleOverride,
        sinhalaRendering: "fm-abhaya" as const,
        fontWeight: 400 as const,
      },
    }));
    render(<StyleInspector document={document} dispatch={vi.fn()} legacyFontStatus="loaded" />);
    fireEvent.click(screen.getByRole("radio", { name: "Fonts" }));

    expect(screen.getByRole("radiogroup", { name: "English font" })).toBeVisible();
    const scope = screen.getByRole("radiogroup", { name: "Caption style scope" });
    fireEvent.click(within(scope).getByRole("radio", { name: "Selected cue" }));

    expect(screen.getByRole("group", { name: "Effective font families" })).toBeVisible();
    expect(screen.getByRole("radiogroup", { name: "English font" })).toBeVisible();
    expect(screen.getByRole("radiogroup", { name: "Sinhala font" })).toBeVisible();
    expect(screen.getByLabelText("Latin and fallback weight")).toHaveValue("400");
    expect(screen.getByText("FM Abhaya loaded from its bundled local file."))
      .toBeVisible();
  });

  it("searches and keyboard-selects approved legacy fonts", () => {
    const dispatch = vi.fn();
    render(<StyleInspector document={documentWithSelection()} dispatch={dispatch} />);
    fireEvent.click(screen.getByRole("radio", { name: "Fonts" }));

    expect(screen.getByRole("heading", { name: "Legacy fonts – FM fonts" })).toBeVisible();
    expect(screen.getByRole("heading", { name: "Legacy fonts – 4u fonts" })).toBeVisible();
    expect(screen.getByRole("heading", { name: "Legacy fonts – Other legacy" })).toBeVisible();
    fireEvent.change(screen.getByLabelText("Search sinhala font"), {
      target: { value: "Ajantha" },
    });
    const ajantha = screen.getByRole("radio", { name: /Ajantha/u });
    const option = ajantha.closest("label")!;
    expect(within(option).queryByText("Needs review")).not.toBeInTheDocument();
    expect(within(option).queryByText("Likely incompatible")).not.toBeInTheDocument();
    ajantha.focus();
    fireEvent.keyDown(ajantha, { key: "ArrowRight" });
    expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({
      type: "setGlobalStylePatch",
      patch: expect.objectContaining({ sinhalaRendering: "fm-abhaya" }),
    }));
  });

  it("visibly falls back when a saved legacy font id is unavailable", () => {
    const document = documentWithSelection();
    document.globalStyle = {
      ...document.globalStyle,
      sinhalaRendering: "fm-abhaya",
      sinhalaFontFamily: "legacy-hidden-font",
    };
    render(<StyleInspector document={document} dispatch={vi.fn()} />);
    fireEvent.click(screen.getByRole("radio", { name: "Fonts" }));
    expect(screen.getByRole("alert")).toHaveTextContent(
      "saved legacy font is hidden or unavailable",
    );
    expect(screen.getByRole("radio", { name: /FM Abhaya/u })).toBeChecked();
  });

  it("visibly falls back when a document names an owner-rejected legacy font", () => {
    const document = documentWithSelection();
    document.globalStyle = {
      ...document.globalStyle,
      sinhalaRendering: "fm-abhaya",
      sinhalaFontFamily: "legacy-other-aloka-f9aeba41",
    };
    render(<StyleInspector document={document} dispatch={vi.fn()} />);
    fireEvent.click(screen.getByRole("radio", { name: "Fonts" }));
    expect(screen.getByRole("alert")).toHaveTextContent(
      "saved legacy font is hidden or unavailable",
    );
    expect(screen.getByRole("radio", { name: /FM Abhaya/u })).toBeChecked();
    expect(screen.queryByRole("radio", { name: /Aloka/u })).not.toBeInTheDocument();
  });

  it("shows all immutable CaptionDeck templates with proposed colors and the live sample", () => {
    render(<StyleInspector document={documentWithSelection()} dispatch={vi.fn()} />);
    expect(screen.getAllByText("Proposed colors")).toHaveLength(32);
    expect(screen.getByRole("button", { name: /Apply CaptionDeck Clean template/u }))
      .toBeVisible();
    expect(screen.getAllByLabelText(/preview:/u)[0].getAttribute("aria-label"))
      .toContain("සිංහල Caption");
    expect(screen.queryByText(/cursive|FM|4u/iu)).not.toBeInTheDocument();
  });

  it("offers six keyboard-accessible color variants per immutable template", () => {
    const dispatch = vi.fn();
    render(<StyleInspector document={documentWithSelection()} dispatch={dispatch} />);

    const cleanVariants = screen.getByRole("group", {
      name: "CaptionDeck Clean color variants",
    });
    expect(within(cleanVariants).getAllByRole("button")).toHaveLength(6);
    const teal = within(cleanVariants).getByRole("button", {
      name: "Apply Teal colors to CaptionDeck Clean",
    });
    teal.focus();
    expect(teal).toHaveFocus();
    fireEvent.click(teal);
    expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({
      type: "applyTemplateColors",
      style: expect.objectContaining({ fillColor: "#FFFFFF" }),
      highlight: expect.objectContaining({ activeWordTextColor: "#20C7B0" }),
    }));
  });

  it("edits and resets template color roles as one recolor command", () => {
    const dispatch = vi.fn();
    render(<StyleInspector document={documentWithSelection()} dispatch={dispatch} />);
    fireEvent.click(screen.getByRole("button", { name: /Apply CaptionDeck Gold Block template/u }));
    fireEvent.change(screen.getByLabelText("Text second color"), {
      target: { value: "#123456" },
    });
    expect(dispatch).toHaveBeenLastCalledWith(expect.objectContaining({
      type: "applyTemplateColors",
      style: expect.objectContaining({
        textFill: expect.objectContaining({ stops: expect.arrayContaining(["#123456"]) }),
      }),
    }));

    fireEvent.click(screen.getByRole("button", { name: "Reset template colors" }));
    expect(dispatch).toHaveBeenLastCalledWith(expect.objectContaining({
      type: "applyTemplateColors",
    }));
  });

  it("exposes gradient, glow, script colors, and editable shadow presets", () => {
    const dispatch = vi.fn();
    render(<StyleInspector document={documentWithSelection()} dispatch={dispatch} />);
    fireEvent.click(screen.getByRole("radio", { name: "Styles" }));

    fireEvent.change(screen.getByLabelText("Fill mode"), {
      target: { value: "linear-gradient" },
    });
    expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({
      type: "setGlobalStyleProperty",
      property: "textFill",
    }));
    fireEvent.click(screen.getByRole("button", { name: "Shadow" }));
    fireEvent.change(screen.getByLabelText("Shadow preset"), {
      target: { value: "wide-blur" },
    });
    expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({
      type: "setGlobalStylePatch",
      patch: expect.objectContaining({ shadowPreset: "wide-blur" }),
    }));
    expect(screen.getByLabelText("Separate Sinhala color")).toBeVisible();
    expect(screen.getByLabelText("Separate English color")).toBeVisible();
    expect(screen.getByLabelText("First-word accent")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Glow" }));
    expect(screen.getByLabelText(/Glow strength/u)).toBeVisible();
  });

  it("groups Styles controls in ordered accessible collapsible sections", () => {
    render(<StyleInspector document={documentWithSelection()} dispatch={vi.fn()} />);
    fireEvent.click(screen.getByRole("radio", { name: "Styles" }));
    const sections = ["Text", "Fill and color", "Outline", "Shadow", "Glow", "Background"];
    const toggles = sections.map((name) => screen.getByRole("button", { name }));

    expect(toggles.map((toggle) => toggle.textContent?.replace(/[−+]/gu, "").trim()))
      .toEqual(sections);
    expect(toggles.map((toggle) => toggle.getAttribute("aria-expanded")))
      .toEqual(["true", "true", "false", "false", "false", "false"]);
    for (const toggle of toggles) expect(toggle).toHaveAttribute("aria-controls");
  });

  it("shows a new template's grouped gradient, glow, accent, shadow, and block values", () => {
    render(<ReducerHarness />);
    fireEvent.click(screen.getByRole("button", { name: /Apply CaptionDeck Midnight Neon template/u }));
    fireEvent.click(screen.getByRole("radio", { name: "Styles" }));

    expect(screen.getByLabelText("Fill mode")).toHaveValue("linear-gradient");
    expect(screen.getByLabelText("First-word accent value")).toHaveValue("#ffffff");
    expect(screen.getByLabelText("Shadow preset")).toHaveValue("wide-blur");
    expect(screen.getByLabelText("Glow strength: 0.72")).toBeVisible();
    expect(screen.getByLabelText("Background")).toHaveValue("box");
    for (const section of ["Text", "Fill and color", "Outline", "Shadow", "Glow", "Background"]) {
      expect(screen.getByRole("button", { name: section })).toHaveAttribute("aria-expanded", "true");
    }
  });

  it("collapses and expands a focused section while preserving its controls", () => {
    render(<StyleInspector document={documentWithSelection()} dispatch={vi.fn()} />);
    fireEvent.click(screen.getByRole("radio", { name: "Styles" }));
    const textToggle = screen.getByRole("button", { name: "Text" });
    textToggle.focus();
    expect(textToggle).toHaveFocus();
    fireEvent.click(textToggle);
    expect(textToggle).toHaveAttribute("aria-expanded", "false");
    expect(screen.getByLabelText(/Size:/u)).not.toBeVisible();
    fireEvent.click(textToggle);
    expect(textToggle).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByLabelText(/Size:/u)).toBeVisible();
  });

  it("disables background detail controls until a background mode is selected", () => {
    render(<ReducerHarness />);
    fireEvent.click(screen.getByRole("radio", { name: "Styles" }));
    fireEvent.click(screen.getByRole("button", { name: "Background" }));

    expect(screen.getByText("Choose Box or Pill to edit background color and spacing."))
      .toBeVisible();
    for (const label of [
      "Background color", "Background opacity: 0.65", "Background padding: 0.45",
      "Background radius: 0.25",
    ]) {
      expect(screen.getByLabelText(label)).toBeDisabled();
    }

    fireEvent.change(screen.getByLabelText("Background"), { target: { value: "box" } });
    expect(screen.queryByText("Choose Box or Pill to edit background color and spacing."))
      .not.toBeInTheDocument();
    expect(screen.getByLabelText("Background color")).toBeEnabled();
    expect(screen.getByLabelText("Background opacity: 0.65")).toBeEnabled();
  });

  it("applies a template as one command and clears overrides only when requested", () => {
    const dispatch = vi.fn();
    render(<StyleInspector document={documentWithSelection()} dispatch={dispatch} />);
    fireEvent.click(screen.getByLabelText("Also clear per-cue style, highlight, transition, and position overrides"));
    fireEvent.click(screen.getByRole("button", { name: /Apply CaptionDeck Gold Block template/u }));
    expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({
      type: "applyStyleConfiguration",
      clearPerCueOverrides: true,
      configuration: expect.objectContaining({ grouping: 4 }),
    }));
  });

  it("announces the reducer outcome and tracks applied versus customized template state", async () => {
    render(<ReducerHarness />);
    const template = screen.getByRole("button", { name: /Apply CaptionDeck Clean template/u });
    fireEvent.click(template);
    expect(await screen.findByRole("status")).toHaveTextContent(
      "Template applied as one undoable edit.",
    );
    expect(template).toHaveAttribute("aria-pressed", "true");
    expect(template).toHaveTextContent("Applied");
    expect(template).not.toHaveTextContent("Applied, customized");

    fireEvent.click(screen.getByRole("button", { name: "Customize style" }));
    expect(template).toHaveAttribute("aria-pressed", "true");
    expect(template).toHaveTextContent("Applied, customized");

    fireEvent.click(screen.getByRole("button", { name: "Test undo" }));
    expect(template).toHaveTextContent("Applied");
    fireEvent.click(screen.getByRole("button", { name: "Test redo" }));
    expect(template).toHaveTextContent("Applied, customized");
  });

  it("shows a partial-apply notice from the reducer in the Templates pane", async () => {
    const document = documentWithSelection();
    const edited = createProjectDocument({
      ...document,
      cues: document.cues.map((cue) => ({ ...cue, text: `${cue.text} edited` })),
    });
    render(<ReducerHarness document={edited} />);
    const template = screen.getByRole("button", { name: /Apply CaptionDeck Gold Block template/u });
    fireEvent.click(template);
    expect(await screen.findByRole("status")).toHaveTextContent(
      "Template applied. Word grouping was not applied because the caption text is out of sync.",
    );
    expect(template).toHaveAttribute("aria-pressed", "true");
    expect(template).toHaveTextContent("Applied, customized");
  });

  it("enables selected-caption apply only with a selection and dispatches one scoped command", () => {
    const withoutSelection = createProjectDocument({
      ...documentWithSelection(),
      selectedCueId: null,
    });
    const { unmount } = render(<StyleInspector document={withoutSelection} dispatch={vi.fn()} />);
    expect(screen.getByRole("radio", { name: "Selected caption" })).toBeDisabled();
    unmount();

    const dispatch = vi.fn();
    const document = documentWithSelection();
    render(<StyleInspector document={document} dispatch={dispatch} />);
    const selectedScope = screen.getByRole("radio", { name: "Selected caption" });
    expect(selectedScope).toBeEnabled();
    selectedScope.focus();
    expect(selectedScope).toHaveFocus();
    fireEvent.click(selectedScope);
    expect(selectedScope).toBeChecked();
    expect(screen.getByText(/changes only this caption's style, highlight, and transition/u)).toBeVisible();
    expect(screen.queryByLabelText("Also clear per-cue style, highlight, transition, and position overrides")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Apply CaptionDeck Clean template/u }));
    expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({
      type: "applyCueStyleConfiguration",
      cueId: document.cues[0].id,
    }));
  });

  it("recomputes selected-caption Applied state across edits, undo, and redo", async () => {
    render(<ReducerHarness />);
    fireEvent.click(screen.getByRole("radio", { name: "Selected caption" }));
    const template = screen.getByRole("button", { name: /Apply CaptionDeck Clean template/u });
    fireEvent.click(template);
    expect(await screen.findByRole("status")).toHaveTextContent(
      "Template applied as one undoable edit.",
    );
    expect(template).toHaveTextContent("Applied");
    expect(template).not.toHaveTextContent("Applied, customized");

    fireEvent.click(screen.getByRole("button", { name: "Customize selected style" }));
    expect(template).toHaveTextContent("Applied, customized");
    fireEvent.click(screen.getByRole("button", { name: "Test undo" }));
    expect(template).toHaveTextContent("Applied");
    fireEvent.click(screen.getByRole("button", { name: "Test redo" }));
    expect(template).toHaveTextContent("Applied, customized");
  });

  it("provides Global/Selected controls in Styles and Fonts", () => {
    render(<ReducerHarness />);
    fireEvent.click(screen.getByRole("radio", { name: "Styles" }));
    expect(screen.getByRole("radiogroup", { name: "Caption style scope" })).toBeVisible();
    expect(screen.getByLabelText(/Maximum line width/u)).toBeVisible();
    fireEvent.click(screen.getByRole("radio", { name: "Fonts" }));
    expect(screen.getByRole("radiogroup", { name: "English font" })).toBeVisible();
    expect(screen.getByRole("radiogroup", { name: "Sinhala font" })).toBeVisible();
    expect(screen.getByText(/Italic unavailable/u)).toBeVisible();
  });

  it("dispatches a selected-cue override and whole-cue reset", () => {
    const dispatch = vi.fn();
    const document = documentWithSelection();
    render(<StyleInspector document={document} dispatch={dispatch} />);
    fireEvent.click(screen.getByRole("radio", { name: "Styles" }));
    fireEvent.click(screen.getByRole("radio", { name: "Selected cue" }));
    fireEvent.change(screen.getByLabelText("Fill", { exact: true }), { target: { value: "#123456" } });
    expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({
      type: "setCueStylePatch",
      cueId: document.cues[0].id,
      patch: expect.objectContaining({ fillColor: "#123456" }),
    }));
    fireEvent.click(screen.getByRole("button", { name: "Reset selected cue to Global" }));
    expect(dispatch).toHaveBeenLastCalledWith({
      type: "resetCueStyle",
      cueId: document.cues[0].id,
    });
  });

  it("dispatches global and selected-cue changes from both script-size sliders", () => {
    const dispatch = vi.fn();
    const document = documentWithSelection();
    render(<StyleInspector document={document} dispatch={dispatch} />);
    fireEvent.click(screen.getByRole("radio", { name: "Styles" }));
    fireEvent.change(screen.getByLabelText(/^Sinhala size:/u), { target: { value: "1.2" } });
    expect(dispatch).toHaveBeenLastCalledWith(expect.objectContaining({
      type: "setGlobalStyleProperty",
      property: "sinhalaSizeScale",
      value: 1.2,
    }));
    fireEvent.change(screen.getByLabelText(/^English size:/u), { target: { value: "0.8" } });
    expect(dispatch).toHaveBeenLastCalledWith(expect.objectContaining({
      type: "setGlobalStyleProperty",
      property: "latinSizeScale",
      value: 0.8,
    }));
    fireEvent.click(screen.getByRole("radio", { name: "Selected cue" }));
    fireEvent.change(screen.getByLabelText(/^Sinhala size:/u), { target: { value: "1.3" } });
    expect(dispatch).toHaveBeenLastCalledWith(expect.objectContaining({
      type: "setCueStyleProperty",
      cueId: document.cues[0].id,
      property: "sinhalaSizeScale",
      value: 1.3,
    }));
    fireEvent.change(screen.getByLabelText(/^English size:/u), { target: { value: "0.7" } });
    expect(dispatch).toHaveBeenLastCalledWith(expect.objectContaining({
      type: "setCueStyleProperty",
      cueId: document.cues[0].id,
      property: "latinSizeScale",
      value: 0.7,
    }));
  });

  it("resets a global scale to 1 and a selected-cue scale to inherited", () => {
    const dispatch = vi.fn();
    const base = documentWithSelection();
    const document = {
      ...base,
      globalStyle: { ...base.globalStyle, sinhalaSizeScale: 1.2, latinSizeScale: 0.8 },
      cues: base.cues.map((cue) => ({
        ...cue,
        styleOverride: { sinhalaSizeScale: 1.4, latinSizeScale: 0.6 },
      })),
    };
    render(<StyleInspector document={document} dispatch={dispatch} />);
    fireEvent.click(screen.getByRole("radio", { name: "Styles" }));

    fireEvent.click(screen.getByRole("button", { name: "Reset Sinhala size" }));
    expect(dispatch).toHaveBeenLastCalledWith({
      type: "setGlobalStyleProperty",
      property: "sinhalaSizeScale",
      value: 1,
    });
    fireEvent.click(screen.getByRole("button", { name: "Reset English size" }));
    expect(dispatch).toHaveBeenLastCalledWith({
      type: "setGlobalStyleProperty",
      property: "latinSizeScale",
      value: 1,
    });

    fireEvent.click(screen.getByRole("radio", { name: "Selected cue" }));
    expect(screen.getAllByText("Override")).toHaveLength(2);
    fireEvent.click(screen.getByRole("button", { name: "Reset Sinhala size" }));
    expect(dispatch).toHaveBeenLastCalledWith({
      type: "resetCueStyleProperty",
      cueId: document.cues[0].id,
      property: "sinhalaSizeScale",
    });
    fireEvent.click(screen.getByRole("button", { name: "Reset English size" }));
    expect(dispatch).toHaveBeenLastCalledWith({
      type: "resetCueStyleProperty",
      cueId: document.cues[0].id,
      property: "latinSizeScale",
    });
  });

  it("falls back to the global scale when a selected-cue override is reset", () => {
    render(<ReducerHarness />);
    fireEvent.click(screen.getByRole("radio", { name: "Styles" }));
    fireEvent.change(screen.getByLabelText(/^Sinhala size:/u), { target: { value: "1.2" } });
    expect(screen.getByTestId("sinhala-state")).toHaveTextContent("1.2|undefined");

    fireEvent.click(screen.getByRole("radio", { name: "Selected cue" }));
    const sinhalaControl = screen.getByLabelText(/^Sinhala size:/u)
      .closest(".cd-script-size-control")!;
    expect(within(sinhalaControl as HTMLElement).getByText("Inherited from Global"))
      .toBeVisible();
    expect(screen.getByRole("button", { name: "Reset Sinhala size" })).toBeDisabled();

    fireEvent.change(screen.getByLabelText(/^Sinhala size:/u), { target: { value: "0.8" } });
    expect(within(sinhalaControl as HTMLElement).getByText("Override")).toBeVisible();
    expect(screen.getByTestId("sinhala-state")).toHaveTextContent("1.2|0.8");

    fireEvent.click(screen.getByRole("button", { name: "Reset Sinhala size" }));
    expect((screen.getByLabelText(/^Sinhala size:/u) as HTMLInputElement).value).toBe("1.2");
    expect(within(sinhalaControl as HTMLElement).getByText("Inherited from Global"))
      .toBeVisible();
    expect(screen.getByTestId("sinhala-state")).toHaveTextContent("1.2|undefined");
  });

  it("groups a script-size drag into one undo step and undoes a reset", () => {
    render(<ReducerHarness />);
    fireEvent.click(screen.getByRole("radio", { name: "Styles" }));
    const slider = screen.getByLabelText(/^Sinhala size:/u);
    expect(screen.getByRole("button", { name: "Reset Sinhala size" })).toBeDisabled();

    fireEvent.pointerDown(slider);
    fireEvent.change(slider, { target: { value: "1.1" } });
    fireEvent.change(slider, { target: { value: "1.2" } });
    fireEvent.pointerUp(slider);
    expect((screen.getByLabelText(/^Sinhala size:/u) as HTMLInputElement).value).toBe("1.2");

    fireEvent.click(screen.getByRole("button", { name: "Test undo" }));
    expect((screen.getByLabelText(/^Sinhala size:/u) as HTMLInputElement).value).toBe("1");
    fireEvent.click(screen.getByRole("button", { name: "Test redo" }));
    expect((screen.getByLabelText(/^Sinhala size:/u) as HTMLInputElement).value).toBe("1.2");

    fireEvent.click(screen.getByRole("button", { name: "Reset Sinhala size" }));
    expect((screen.getByLabelText(/^Sinhala size:/u) as HTMLInputElement).value).toBe("1");
    fireEvent.click(screen.getByRole("button", { name: "Test undo" }));
    expect((screen.getByLabelText(/^Sinhala size:/u) as HTMLInputElement).value).toBe("1.2");
    fireEvent.click(screen.getByRole("button", { name: "Test redo" }));
    expect((screen.getByLabelText(/^Sinhala size:/u) as HTMLInputElement).value).toBe("1");
  });

  it("does not add scale keys to a project left at 100%", () => {
    const document = documentWithSelection();
    let state = createCaptionEditorState(document);
    state = captionEditorReducer(state, {
      type: "setGlobalStyleProperty",
      property: "sinhalaSizeScale",
      value: 1,
    });
    state = captionEditorReducer(state, {
      type: "setGlobalStyleProperty",
      property: "latinSizeScale",
      value: 1,
    });
    const serialized = JSON.stringify(persistedProjection(state.present));
    expect(serialized).not.toContain("sinhalaSizeScale");
    expect(serialized).not.toContain("latinSizeScale");
  });

  it("shows loading, empty, error, and retry states for saved presets", async () => {
    let rejectLoad: (reason?: unknown) => void = () => {};
    presetClient.listCaptionPresets.mockReturnValue(new Promise((_resolve, reject) => {
      rejectLoad = reject;
    }));
    render(<StyleInspector document={documentWithSelection()} dispatch={vi.fn()} />);
    fireEvent.click(screen.getByRole("radio", { name: "Presets" }));
    expect(screen.getByRole("status")).toHaveTextContent("Loading presets");
    rejectLoad(new Error("private database message"));
    expect(await screen.findByRole("alert")).toHaveTextContent("Presets could not be loaded");

    presetClient.listCaptionPresets.mockResolvedValue([]);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("No saved presets yet.")).toBeVisible();
  });

  it("saves, applies, duplicates, renames, and confirms deletion", async () => {
    const dispatch = vi.fn();
    const existing = savedPreset();
    const copy = { ...savedPreset("Saved look copy"), id: "22222222-2222-4222-8222-222222222222" };
    const renamed = {
      ...savedPreset("Renamed look"),
      id: copy.id,
    };
    presetClient.listCaptionPresets.mockResolvedValue([existing]);
    presetClient.createCaptionPreset.mockResolvedValue({
      ...savedPreset("New look"),
      id: "33333333-3333-4333-8333-333333333333",
    });
    presetClient.duplicateCaptionPreset.mockResolvedValue(copy);
    presetClient.renameCaptionPreset.mockResolvedValue(renamed);
    presetClient.deleteCaptionPreset.mockResolvedValue(undefined);
    render(<StyleInspector document={documentWithSelection()} dispatch={dispatch} />);
    fireEvent.click(screen.getByRole("radio", { name: "Presets" }));
    expect(await screen.findByText("Saved look")).toBeVisible();

    fireEvent.change(screen.getByLabelText("Preset name"), { target: { value: "New look" } });
    fireEvent.click(screen.getByRole("button", { name: "Save current" }));
    await waitFor(() => expect(presetClient.createCaptionPreset).toHaveBeenCalled());

    fireEvent.click(screen.getAllByRole("button", { name: "Apply" })[0]);
    expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({
      type: "applyStyleConfiguration",
    }));
    fireEvent.click(screen.getAllByRole("button", { name: "Duplicate" })[0]);
    await screen.findByText("Saved look copy");

    fireEvent.click(screen.getAllByRole("button", { name: "Rename" })[0]);
    fireEvent.change(screen.getByLabelText("New name"), { target: { value: "Renamed look" } });
    fireEvent.click(screen.getByRole("button", { name: "Save name" }));
    expect(await screen.findByText("Renamed look")).toBeVisible();

    fireEvent.click(screen.getAllByRole("button", { name: "Delete" })[0]);
    const dialog = screen.getByRole("dialog", { name: "Delete preset?" });
    expect(dialog).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Delete preset" }));
    await waitFor(() => expect(presetClient.deleteCaptionPreset).toHaveBeenCalled());
  });

  it("shows a visible fallback notice when applying an unavailable saved setting", async () => {
    const fallback = {
      ...savedPreset(),
      notices: [{
        code: "FONT_FALLBACK_APPLIED" as const,
        message: "An unavailable font was replaced with bundled Inter; Sinhala runs use bundled Noto Sans Sinhala.",
      }],
    };
    presetClient.listCaptionPresets.mockResolvedValue([fallback]);
    render(<ReducerHarness />);
    fireEvent.click(screen.getByRole("radio", { name: "Presets" }));
    await screen.findByText("Fallback required when applied");
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));
    expect(screen.getByRole("status")).toHaveTextContent("bundled Inter");
  });

  it.each(["light", "dark"])("renders template and preset surfaces in %s theme", async (theme) => {
    document.documentElement.dataset.theme = theme;
    presetClient.listCaptionPresets.mockResolvedValue([savedPreset()]);
    const { container } = render(<StyleInspector document={documentWithSelection()} dispatch={vi.fn()} />);
    expect(container.querySelectorAll(".cd-template-card")).toHaveLength(32);
    fireEvent.click(screen.getByRole("radio", { name: "Presets" }));
    expect(await screen.findByText("Saved look")).toBeVisible();
  });
});
