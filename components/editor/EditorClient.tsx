"use client";

import { BASE_LAYER_ID, MAX_LAYERS, layersOf } from "@/lib/captions/layers";
import type { CaptionCommand } from "@/lib/captions/commands";
import { ExitPanel, GradePanel, LoopPanel } from "./v2/EffectPanels";
import { HighlightKeyWordsSwitch, SmartStylesPanel } from "./v2/SmartStylesPanel";
import { AccentColours, BrandKitPanel, CaptionsFirst, HighlightModeChoice, ScenePanel } from "./v2/ScenePanel";
import { useCovers } from "./v2/useCovers";
import { useHeadHeights } from "./v2/useHeadHeights";
import { DEFAULT_DESIGN, captionsReady, type DesignSettings } from "@/lib/captions/design";
import { resolveSmartStyle } from "@/lib/captions/smartStyle";
import { addCover, describeCover, stepOf, withStep } from "@/lib/captions/depth";
import type { DepthControl } from "./DepthMenu";
import { applyStageEdit } from "@/lib/editor/stagePick";
import { BadgesPanel, BehindPanel, ExtrasPanel, LayoutPanel, TemplatesPanel } from "./v2/DesignPanels";
import { renderEffectsOf } from "@/lib/captions/renderEffects";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AdvancedLayout, railIcons, type RailTab } from "./v2/AdvancedLayout";
import { StartHint, markStartHintSeen, useStartHintSeen, type StartHintStep } from "./v2/StartHint";
import { SyncPanel } from "./v2/SyncPanel";
import { EditorToasts } from "./v2/EditorToasts";
import { useEditorMode } from "./v2/editorMode";
import { ModeSwitch } from "./v2/ModeSwitch";
import { ShortcutsButton } from "./v2/ShortcutsDialog";
import { CustomizePanel, StylePanel } from "./v2/BasicPanels";
import { SubtitleDownloads } from "./v2/SubtitleDownloads";
import { ApplyTo, commandForTarget, describeTarget, resolveApplyTarget, type ApplyMode } from "./v2/ApplyTo";
import type { CaptionCue } from "@/lib/captions";
import skin from "./v2/skin.module.css";
import type { StyleInspectorView } from "@/components/editor/StyleInspector";

import { SourceReconnect } from "./SourceReconnect";
import { SourceVideoMenu } from "./SourceVideoMenu";
import { createPortal } from "react-dom";
import { captionExtent } from "@/lib/media/sourceReconnect";
import { TopBar } from "@/components/editor/TopBar";
import { SkipLink } from "@/components/ui/SkipLink";
import { ProjectSaveStatus } from "@/components/editor/ProjectSaveStatus";
import { ProjectConflictPanel } from "@/components/editor/ProjectConflictPanel";
import { ReplaceTranscriptionNotice } from "@/components/editor/ReplaceTranscriptionNotice";
import { VideoStage } from "@/components/editor/VideoStage";
import { Transport } from "@/components/editor/Transport";
import { Timeline } from "@/components/editor/Timeline";
import { RangeTimingPanel } from "@/components/editor/RangeTimingPanel";
import { SrtImportControl } from "@/components/editor/SrtImportControl";
import { LegacyCaptionInput } from "@/components/editor/LegacyCaptionInput";
import { LegacyInputModeControl } from "@/components/editor/LegacyInputModeControl";
import {
captionTextLimitWarning,
findCaptionTextLimitFlags,
getCaptionExportBlock
} from "@/lib/captions/textLimits";
import { StyleInspector } from "@/components/editor/StyleInspector";
import {
PositionInspector
} from "@/components/editor/PositionInspector";
import {
DisplayInspector,
} from "@/components/editor/DisplayInspector";
import { TransitionInspector } from "@/components/editor/TransitionInspector";
import { LegacyExportConfirmation } from "@/components/editor/LegacyExportConfirmation";
import { ExportOptionsDialog } from "@/components/editor/ExportOptionsDialog";
import { RetranscriptionConfirmation } from "@/components/editor/RetranscriptionConfirmation";
import { InspectorPanel } from "@/components/ui/InspectorPanel";
import { Tabs } from "@/components/ui/Tabs";
import { Button } from "@/components/ui/Button";
import { ModalDialog } from "@/components/ui/ModalDialog";
import { ExportRecovery } from "./ExportRecovery";
import { safeExportError } from "@/lib/export/exportErrors";
import {
cancelTranscription
} from "@/lib/transcription/client";
import { AlignmentBanner } from "@/components/editor/AlignmentBanner";
import { AlignmentStatus } from "@/components/editor/AlignmentStatus";
import { isSupportedEditorDuration } from "@/lib/editor/editorShellState";
import { applyPlaybackRate } from "@/lib/media/playbackRate";
import {
contiguousRangeIds,
createAddCueCommand,
createAutoSplitLongCueCommand,createDuplicateCueCommand,createSplitCueCommand,
countManualTimingCaptions,
fromTranscriptionResult,resolveCaptionPosition,resolveWordTiming
} from "@/lib/captions";
import { useEditorController,type EditorControllerProps } from "./useEditorController";

import { useThumbnailCapture } from "./v2/useThumbnailCapture";
import { useVideoFrame } from "./v2/useVideoFrame";
import { useFocusMode } from "@/components/ui/useFocusMode";
import { useStoredMedia } from "./useStoredMedia";
import { FillerWordsDialog } from "./v2/FillerWordsDialog";

export function EditorClient(props: EditorControllerProps & { newUi?: boolean }) {
  const newUi = props.newUi === true;
  const {
  fontImportEnabled = false,
  projectId,
  loadedProject,
  accountId,
  userEmail = "editor@cosmetics.lk",
} = props;
  const {
    activeTab,
    activeTranscriptionJob,
    alignmentDismissed,
    alignmentInProgress,
    alignmentState,
    applyTimingCommand,
    applyTranscriptionResult,
    availableTranscription,
    cancelTranscriptionLookup,
    captionDocument,
    fullDocument,
    captionState,
    copiedCount,
    copySelectedCaptions,
    pasteCopiedCaptions,
    commitCompletedTranscription,
    currentTime,
    deleteCaption,
    dismissAlignmentNotice,
    dispatchCaption,
    duration,
    editablePosition,
    exportArtifact,
    exportNotice,
    exportOptionsOpen,
    exportProgressText,
    exportResourceFailure,
    exportWaitsForTiming,
    exportWithoutTiming,
    fontStatus,
    handleCancelExport,
    handleChooseFile,
    handleExport,
    handleFileSelect,
    handlePlayPause,
    handleRegroup,
    handleRemoveSource,
    handleSeek,
    handleTranscribe,
    handleTranscriptionRetry,
    hasExportArtifact,
    importedFonts,
    isExporting,
    isInspectorOpen,
    isNarrow,
    isPickingRangeEnd,
    isPlaying,
    legacyExportConfirmOpen,
    legacyFontStatus,
    legacyTypingEnabled,
    singlishEnabled,
    setSinglishEnabled,
    legacyWarningCharacters,
    logicalDurationMs,
    longCaptionPreviewCue,
    longCaptionPreviewCueId,
    longCaptionProposal,
    mediaReady,
    mediaState,
    mediaStateDetail,
    openExport,
    pendingCaptionFocus: pendingCaptionFocusRef,
    pendingOldJob,
    pendingTranscriptionResult,
    performExport,
    persistence,
    playbackRate,
    positionScope,
    previewCaptions,
    layerStack,
    dispatchOnLayer,
    activeLayerId,
    setChosenLayerId,
    projectTitle,
    providerAttempt,
    rangeIds,
    rangePreview,
    reconnect,
    reducedMotionPreview,
    referencesImportedFonts,
    removeAllOpen,
    resumedOldJob,
    retryAfterLegacyConfirmationRef,
    retryJob,
    router,
    savedSourceIdentity,
    seekAdjacentCue,
    selectCueAndSeek,
    setActiveTab,
    setAvailableTranscription,
    setCurrentTime,
    setDuration,
    setExportNotice,
    setExportOptionsOpen,
    setExportWithoutTiming,
    setFontSectionOpened,
    setHasExportArtifact,
    setIsInspectorOpen,
    setIsPickingRangeEnd,
    setIsPlaying,
    setLegacyExportConfirmOpen,
    setLegacyTypingEnabled,
    setLongCaptionPreviewCueId,
    setMediaState,
    setMobileSrtExpanded,
    setPendingOldJob,
    setPendingTranscriptionResult,
    setPlaybackRate,
    setPositionScope,
    setProjectTitle,
    setRangeSelection,
    setReducedMotionPreview,
    setRemoveAllOpen,
    setResumedOldJobProject,
    setRetryJob,
    setSourceHeaderTarget,
    setTranscriptionErrorMessage,
    setTranscriptionLookupAttempt,
    setTranscriptionState,
    showSafeZone,
    silenceRegions,
    sourceBindingGeneration,
    sourceHeaderTarget,
    sourceProbe,
    sourceSummary,
    srtExpanded,
    stageState,
    style,
    timingOutliers,
    transcriptionAbort,
    transcriptionBusy,
    transcriptionErrorMessage,
    transcriptionLookup,
    transcriptionState,
    updateRangePreview,
    updateWordPreview,
    videoFile,
    videoRef,
    waveformPeaks,
    filmstrip,
    waveformProgress,
    waveformState,
  } = useEditorController(props);
  const storedMedia = useStoredMedia({
    projectId: props.projectId,
    videoFile,
    sourcePhase: reconnect.state.phase,
    pick: (file) => void reconnect.coordinator.pick(file, undefined, { saved: true }),
    enabled: Boolean(loadedProject) && Boolean(props.projectId),
    useStoredWhenPermissionNeeded: newUi,
  });
  // New UI only: a button clicked with the mouse does not light up when a shortcut key is pressed.
  useFocusMode(newUi);
  // The style previews in the new editor show a frame of this video, kept fresh by each capture.
  const videoFrame = useVideoFrame(newUi ? props.accountId : undefined, props.projectId);
  const sendThumbnail = storedMedia.sendThumbnail;
  const onVideoFrameCapture = videoFrame.onCapture;
  const onThumbnail = useCallback((image: Blob) => {
    onVideoFrameCapture(image);
    sendThumbnail?.(image);
  }, [onVideoFrameCapture, sendThumbnail]);
  useThumbnailCapture(videoRef, props.accountId, props.projectId, newUi, onThumbnail);
  const editorMode = useEditorMode();
  const basic = newUi && editorMode === "basic";
  const [accountTarget, setAccountTarget] = useState<HTMLElement | null>(null);
  // First-visit tip: where to choose a video and where to transcribe it. Shown once per person.
  const startHintDone = useStartHintSeen();
  const startHintShown = useRef(false);
  const finishStartHint = useCallback(() => markStartHintSeen(), []);
  const mergedTransport = newUi && editorMode === "advanced";
  const transportNode = (
    <Transport
      hideScrubber={mergedTransport}
      inline={mergedTransport}
      trailingControl={newUi ? undefined : (
      <label className="cd-safezone-toggle">
        <input
          type="checkbox"
          checked={showSafeZone}
          onChange={(event) => dispatchCaption({
            type: "setSafeZone",
            safeZone: event.target.checked,
          })}
        />
        <span>Safe Zone</span>
      </label>
      )}
      isPlaying={isPlaying}
      onPlayPause={handlePlayPause}
      currentTime={currentTime}
      duration={duration}
      onSeek={handleSeek}
      onPrevCue={() => seekAdjacentCue(-1)}
      onNextCue={() => seekAdjacentCue(1)}
      playbackRate={playbackRate}
      onPlaybackRateChange={setPlaybackRate}
    />
  );
  const selectLayerCue = (layerId: string, cueId: string) => {
    setChosenLayerId(layerId);
    dispatchOnLayer(layerId, { type: "selectCue", cueId });
    const cue = layerStack.find((layer) => layer.id === layerId)?.cues.find((item) => item.id === cueId);
    if (cue) handleSeek(cue.startMs / 1_000);
  };
  const dispatchForLayer = (layerId: string, command: CaptionCommand) =>
    layerId === activeLayerId ? dispatchCaption(command) : dispatchOnLayer(layerId, command);
  const [basicTab, setBasicTab] = useState<string | null>(null);
  const [sections, setSections] = useState<Record<string, string>>({});
  const setSection = useCallback(
    (tab: string, section: string) => setSections((current) => ({ ...current, [tab]: section })),
    [],
  );
  const openFontSection = useCallback(() => setFontSectionOpened(true), [setFontSectionOpened]);

  const [waitingExport, setWaitingExport] = useState<Parameters<typeof performExport>[0] | null>(null);
  const coversLeftRef = useRef(0);
  const startExport = (settings: Parameters<typeof performExport>[0]) => {
    // Captions on their own have no people to go behind.
    if (coversLeftRef.current > 0 && (settings.kind ?? "video") === "video") setWaitingExport(settings);
    else void performExport(settings);
  };
  const topBar = (
    <>
      <TopBar
        backLabel={newUi ? "Projects" : undefined}
        modeSwitch={newUi ? <><ShortcutsButton /><ModeSwitch mode={editorMode} /></> : undefined}
        sourceStatusRef={newUi ? undefined : setSourceHeaderTarget}
        accountTarget={newUi ? accountTarget : undefined}
        accountElsewhere={newUi}
        hasCaptions={captionState.present.cues.length > 0}
        unsavedProjectChanges={loadedProject ? persistence.state.unsaved : undefined}
        saveStatus={loadedProject ? <ProjectSaveStatus state={persistence.state} retry={() => persistence.coordinator?.retry()} /> : undefined}
        flushAndWait={persistence.coordinator?.flushAndWait}
        haltForSignOut={loadedProject ? ()=>{reconnect.signOutStart();persistence.haltForSignOut();} : undefined}
        onSignOutSuccess={loadedProject?reconnect.signOutSuccess:undefined}
        resumeAfterFailedSignOut={loadedProject ? async()=>{await reconnect.signOutFailed();if(reconnect.coordinator.getSnapshot().phase!=="session-ended")persistence.resumeAfterFailedSignOut?.();} : undefined}
        titleError={loadedProject && persistence.state.status === "invalid-title" ? "Enter a title of 1 to 120 characters" : undefined}
        projectTitle={projectTitle}
        onTitleChange={setProjectTitle}
        canUndo={captionState.past.length > 0}
        canRedo={captionState.future.length > 0}
        onUndo={() => dispatchCaption({ type: "undo" })}
        onRedo={() => dispatchCaption({ type: "redo" })}
        onExport={handleExport}
        onCancelExport={waitingExport ? () => setWaitingExport(null) : handleCancelExport}
        isExporting={isExporting || waitingExport !== null}
        canExport={
          mediaReady && timingOutliers.length === 0 &&
          fontStatus === "loaded"
          && legacyFontStatus !== "loading"
          && !exportWaitsForTiming
        }
        exportBlockedReason={exportWaitsForTiming ? "Waiting for word timing" : undefined}
        exportProgressText={waitingExport ? "Checking captions behind people · Keep this tab open" : exportProgressText}
        userEmail={userEmail}
      />
    </>
  );
  const notices = (
    <>
      {!loadedProject && mediaReady && sourceHeaderTarget && createPortal(<SourceVideoMenu change={()=>{void handleChooseFile().then(handled=>{if(!handled)document.querySelector<HTMLInputElement>("input.cd-hidden-file-input")?.click();});}} remove={handleRemoveSource}/>,sourceHeaderTarget)}
      {loadedProject && persistence.state.status !== "unavailable" && <SourceReconnect hideStatusBar={newUi} headerTarget={sourceHeaderTarget} onRemove={handleRemoveSource} coordinator={reconnect.coordinator} state={reconnect.state} saved={sourceSummary} savedIdentity={savedSourceIdentity} cues={captionDocument.cues} attached={mediaReady} unsaved={persistence.state.unsaved} outliers={mediaReady?timingOutliers:[]} jump={id=>{dispatchCaption({type:"selectCue",cueId:id});setActiveTab("captions");setBasicTab("correct");setSection("captions","list");setIsInspectorOpen(true);requestAnimationFrame(()=>{const index=captionDocument.cues.findIndex(cue=>cue.id===id);document.querySelector<HTMLTextAreaElement>(`[aria-label="Caption ${index+1} text"]`)?.focus();});}} />}
      {loadedProject && persistence.state.status === "conflict" && <ProjectConflictPanel document={captionDocument} title={projectTitle} reload={persistence.reloadLatest} />}
      {loadedProject && persistence.state.status === "unavailable" && <ProjectConflictPanel document={captionDocument} title={projectTitle} reload={persistence.reloadLatest} unavailable={persistence.unavailableReason} backToProjects={() => persistence.leaveUnavailable(() => router.push("/projects"))} />}
      {/* Saved projects keep their captions, so the new editor has no need to offer the transcription again. */}
      {!newUi && availableTranscription && <ReplaceTranscriptionNotice
        replace={() => {if(availableTranscription.status==="completed")setPendingOldJob(availableTranscription);}}
        dismiss={() => setAvailableTranscription(null)} />}

      {!newUi && exportNotice && (!exportNotice.textLimit || getCaptionExportBlock(captionDocument.cues).blocked) && (
        <div
          className={`cd-export-notice cd-export-${exportNotice.type}`}
          role={exportNotice.type === "error" ? "alert" : "status"}
          aria-live="polite"
        >
          <span className="cd-notice-text">{exportNotice.message}</span>
          <button
            type="button"
            className="cd-notice-dismiss"
            onClick={() => setExportNotice(null)}
            aria-label="Dismiss notice"
          >
            ✕
          </button>
        </div>
      )}

      <ExportRecovery
        hasArtifact={!newUi && hasExportArtifact}
        resourceFailure={exportResourceFailure}
        busy={isExporting}
        canRetry={mediaReady && !exportWaitsForTiming}
        onDownload={() => {
          try {
            if (exportArtifact.current.requestDownload()) setExportNotice({ type: "success", message: "Download requested again." });
          } catch (error) {
            setExportNotice({ type: "error", message: safeExportError(error).message });
          }
        }}
        onDiscard={() => {
          exportArtifact.current.clear(); setHasExportArtifact(false);
          setExportNotice({ type: "warning", message: "Export download discarded. Export again to create another download." });
        }}
        onRetry={() => {
          if (legacyWarningCharacters.length > 0) {
            retryAfterLegacyConfirmationRef.current = true;
            setLegacyExportConfirmOpen(true);
          } else startExport({ resolution: "720p", quality: "medium" });
        }}
      />

      {legacyWarningCharacters.length > 0 && (
        <div className="cd-export-notice cd-export-warning" role="status" aria-live="polite">
          <span className="cd-notice-text">
            Legacy-font fallback: {legacyWarningCharacters.join(" ")} will use Unicode Noto Sans Sinhala.
          </span>
        </div>
      )}
    </>
  );
  // "Play this line" stops by itself at the end of the caption.
  const stopLineRef = useRef<(() => void) | null>(null);
  useEffect(() => () => stopLineRef.current?.(), []);
  const playLine = (cue: CaptionCue) => {
    const video = videoRef.current;
    if (!video || !mediaReady) return;
    stopLineRef.current?.();
    selectCueAndSeek(cue.id);
    let frame = 0;
    const stop = () => {
      cancelAnimationFrame(frame);
      video.removeEventListener("pause", stop);
      stopLineRef.current = null;
    };
    const tick = () => {
      if (video.currentTime * 1_000 >= cue.endMs) {
        video.pause();
        setIsPlaying(false);
        return;
      }
      frame = requestAnimationFrame(tick);
    };
    stopLineRef.current = stop;
    void video.play().then(() => {
      setIsPlaying(true);
      video.addEventListener("pause", stop);
      frame = requestAnimationFrame(tick);
    }).catch(stop);
  };
  const [applyMode, setApplyMode] = useState<ApplyMode>("all");
  const renderEffects = useMemo(
    () => renderEffectsOf(fullDocument),
    [fullDocument],
  );
  const [applyIds, setApplyIds] = useState<readonly string[]>([]);
  const [fillerOpen, setFillerOpen] = useState(false);
  // Basic always edits every caption; the Advanced choice comes back with Advanced.
  const applyTarget = resolveApplyTarget(captionDocument, basic ? "all" : applyMode, applyIds);
  // The inspectors read "the selected caption" off the document. With several ticked
  // captions that is the first of them, unless the current one is ticked too.
  // Outside the new editor the mode stays "all", so this is the document itself.
  const scopedDocument = applyTarget.primary && applyTarget.primary.id !== captionDocument.selectedCueId
    ? { ...captionDocument, selectedCueId: applyTarget.primary.id }
    : captionDocument;
  const changeDesign = (change: (design: DesignSettings) => DesignSettings, quiet = false) => {
    const settings = resolveSmartStyle(captionDocument.smartStyle);
    dispatchCaption({ type: "setProjectEffect", key: "smartStyle", ...(quiet ? { quiet } : {}), value: { ...settings, design: change(settings.design ?? DEFAULT_DESIGN) } as unknown as Record<string, unknown> });
  };
  /** Bring forward / Send backward. A caption inside the chosen range moves the whole range with it. */
  const depthOf = (key: string): DepthControl => {
    const keys = rangeIds.includes(key) ? rangeIds : [key];
    return {
      step: stepOf(resolveSmartStyle(captionDocument.smartStyle).design ?? DEFAULT_DESIGN, key),
      count: keys.length,
      onStep: (step) => changeDesign((design) => withStep(design, keys, step)),
    };
  };
  const scopedDispatch: typeof dispatchCaption = (command) => {
    // Nothing ticked means nothing to edit; without this the edit would land on all captions.
    if (applyTarget.mode === "selected" && applyTarget.ids.length === 0) return;
    dispatchCaption(commandForTarget(command, applyTarget));
  };
  // Shared by the panel's button and the progress notification's.
  const cancelRunningTranscription = async () => {
    try {
      const jobId = activeTranscriptionJob.current;
      if (jobId) {
        const status = await cancelTranscription(jobId);
        if (status !== "cancelled") return;
      }
      transcriptionAbort.current?.abort();
      cancelTranscriptionLookup();
      setTranscriptionState("cancelled"); setRetryJob(null);
    } catch { setTranscriptionErrorMessage("Unable to cancel transcription. Please try again."); }
  };
  const exportWithoutTimingAvailable = mediaReady && timingOutliers.length === 0 && fontStatus === "loaded" && !isExporting;
  const startExportWithoutTiming = () => {
    setExportWithoutTiming(true);
    setExportNotice(null);
    openExport();
  };
  const stageSlot = (
    <>
          {/* The new editor shows this in its progress notification instead. */}
          {alignmentInProgress && !newUi && (
            <AlignmentBanner
              state={alignmentState}
              exportUnlocked={exportWithoutTiming}
              onExportWithoutTiming={exportWithoutTimingAvailable ? startExportWithoutTiming : undefined}
            />
          )}
          <video
            ref={videoRef}
            playsInline
            preload="auto"
            className="cd-editor-video-source"
            onLoadedMetadata={() => {
              const nextDuration = sourceProbe?.duration ?? videoRef.current?.duration ?? 0;
              if (videoRef.current) applyPlaybackRate(videoRef.current, playbackRate);
              if (!isSupportedEditorDuration(nextDuration)) {
                setDuration(0);
                dispatchCaption({ type: "setVideoDuration", durationMs: null });
                setMediaState("video-unsupported");
                return;
              }
              setDuration(nextDuration);
              dispatchCaption({type:"setVideoDuration",durationMs:loadedProject?Math.max(captionExtent(captionDocument.cues),Math.round(nextDuration*1000)):Math.round(nextDuration*1000)});
              setMediaState("ready");
            }}
            onError={() => {
              setDuration(0);
              dispatchCaption({ type: "setVideoDuration", durationMs: null });
              setIsPlaying(false);
              setMediaState((state) =>
                state === "video-unsupported" ? state : "video-error",
              );
            }}
            onTimeUpdate={() => {
              setCurrentTime(videoRef.current?.currentTime || 0);
            }}
            onEnded={() => {
              setIsPlaying(false);
            }}
          />
          <VideoStage
            sourceUnavailable={Boolean(loadedProject)&&!mediaReady}
            videoFile={videoFile}
            videoRef={videoRef}
            captions={previewCaptions}
            captionStyle={style}
            captionPosition={newUi ? resolveCaptionPosition(captionDocument, applyTarget.primary) : editablePosition}
            positionScope={newUi ? applyTarget.scope : positionScope}
            selectedCueId={scopedDocument.selectedCueId}
            onPositionCommit={(position) => (newUi ? scopedDispatch : dispatchCaption)({
              // A drag lands on the same captions as the Position panel.
              ...((newUi ? applyTarget.scope : positionScope) === "selected" && scopedDocument.selectedCueId
                ? {
                  type: "setCuePosition" as const,
                  cueId: scopedDocument.selectedCueId,
                  position,
                }
                : { type: "setPosition" as const, position }),
            })}
            showSafeZone={showSafeZone && !newUi}
            onFileSelect={handleFileSelect}
            onChooseFile={handleChooseFile}
            stageState={stageState}
            stageDetail={mediaStateDetail}
            loadingSavedProgress={newUi && storedMedia.expecting ? (storedMedia.status.phase === "restoring" ? storedMedia.status.progress : 0) : null}
            reducedMotionPreview={reducedMotionPreview}
            effects={renderEffects}
            onDesignEdit={(edit) => changeDesign((design) => applyStageEdit(design, edit))}
            depthOf={newUi ? depthOf : undefined}
            onCoverPick={(key, cover) => changeDesign((design) => addCover(withStep(design, [key], "behind"), key, cover))}
            onCoverLook={(key, cover) => changeDesign((design) => describeCover(design, key, cover), true)}
            onPresenterPick={(presenter) => changeDesign((design) => ({ ...design, presenter, headsVersion: undefined }))}
          />
          {!mergedTransport && transportNode}
    </>
  );
  const timelineSlot = (
    <>
          {referencesImportedFonts&&importedFonts.notice&&<p role="status" className="cd-font-hint">{importedFonts.notice}</p>}
          <Timeline
            compact={newUi}
            depthOf={newUi ? depthOf : undefined}
            transport={mergedTransport ? transportNode : undefined}
            layers={newUi ? {
              rows: layerStack,
              activeId: activeLayerId,
              max: MAX_LAYERS,
              onSelectLayer: setChosenLayerId,
              onSelectLayerCue: selectLayerCue,
              onToggleHidden: (layerId, hidden) => dispatchCaption({ type: "setLayerHidden", layerId, hidden }),
              onRename: (layerId, name) => dispatchCaption({ type: "renameLayer", layerId, name }),
              onDelete: (layerId) => { setChosenLayerId(BASE_LAYER_ID); dispatchCaption({ type: "deleteLayer", layerId }); },
              onAddLayer: () => {
                const layerId = `layer-${Date.now().toString(36)}`;
                dispatchCaption({ type: "addLayer", layerId });
                setChosenLayerId(layerId);
              },
              onFlatten: () => { setChosenLayerId(BASE_LAYER_ID); dispatchCaption({ type: "flattenLayers" }); },
              onMoveCueToLayer: (cueId, layerId) => { dispatchCaption({ type: "moveCueToLayer", cueId, toLayerId: layerId }); setChosenLayerId(layerId); },
              notice: ["LAYERS_OVERLAP", "LAYER_LIMIT", "LAYER_OCCUPIED"].includes(captionState.notice?.code ?? "") ? captionState.notice?.message : null,
            } : undefined}
            cues={captionDocument.cues}
            previewCues={rangePreview?.plan.errors.length === 0 ? rangePreview.plan.cues : null}
            rangeIds={rangeIds}
            isPickingRangeEnd={isPickingRangeEnd}
            durationMs={logicalDurationMs}
            mediaAvailable={loadedProject?mediaReady:Boolean(videoFile)}
            currentTimeMs={Math.round(currentTime * 1_000)}
            zoom={captionDocument.timelineZoom}
            selectedCueId={captionDocument.selectedCueId}
            onSeek={(timeMs) => handleSeek(timeMs / 1_000)}
            onSelectCue={selectCueAndSeek}
            onRangeToEnd={() => {
              const anchorId = captionDocument.selectedCueId;
              const focusId = captionDocument.cues.at(-1)?.id;
              if (!anchorId || !focusId) return;
              setRangeSelection({
                anchorId,
                focusId,
                sourceIds: contiguousRangeIds(captionDocument.cues, anchorId, focusId),
              });
              updateRangePreview(null);
              setIsPickingRangeEnd(false);
            }}
            onStartRangeBetween={() => {
              const anchorId = captionDocument.selectedCueId;
              if (!anchorId) return;
              setRangeSelection({ anchorId, focusId: anchorId, sourceIds: [anchorId] });
              updateRangePreview(null);
              setIsPickingRangeEnd(true);
            }}
            onClearRange={() => {
              setRangeSelection(null);
              updateRangePreview(null);
              setIsPickingRangeEnd(false);
            }}
            onZoomChange={(timelineZoom) => dispatchCaption({
              type: "setTimelineZoom",
              timelineZoom,
            })}
            onAdd={() => dispatchCaption(createAddCueCommand(
              Math.round(currentTime * 1_000),
            ))}
            onDelete={() => deleteCaption()}
            onMoveCue={(cueId, deltaMs) => applyTimingCommand({
              type: "moveCue",
              cueId,
              deltaMs,
            })}
            onResizeCue={(cueId, edge, timeMs) => applyTimingCommand({
              type: "resizeCue",
              cueId,
              edge,
              timeMs,
            })}
            onNudgeCue={(cueId, deltaMs) => applyTimingCommand({
              type: "nudgeCue",
              cueId,
              deltaMs,
            })}
            onSetCueTiming={(cueId, startMs, endMs) => applyTimingCommand({
              type: "setCueTiming",
              cueId,
              startMs,
              endMs,
            })?.message ?? null}
            onResetCueTiming={(cueId) => applyTimingCommand({
              type: "resetCueTiming",
              cueId,
            })?.message ?? null}
            onSplitCue={(cueId) => applyTimingCommand(
              createSplitCueCommand(cueId, Math.round(currentTime * 1_000)),
            )}
            onMergeCue={(cueId) => applyTimingCommand({
              type: "mergeWithNext",
              cueId,
            })}
            onCopyCues={copySelectedCaptions}
            onPasteCues={pasteCopiedCaptions}
            canPaste={copiedCount > 0}
            onDuplicateCue={(cueId) => applyTimingCommand(
              createDuplicateCueCommand(cueId),
            )}
            wordTiming={resolveWordTiming(captionDocument, captionDocument.cues.find(
              (cue) => cue.id === captionDocument.selectedCueId,
            ))}
            onPreviewWordTiming={updateWordPreview}
            onSetWordTiming={(cueId, wordId, edit, interactionId) =>
              applyTimingCommand({
                type: "setWordTiming",
                cueId,
                wordId,
                edit,
                interactionId,
              })?.message ?? null}
            onResetCueWordTimes={(cueId) => applyTimingCommand({
              type: "resetCueWordTimes",
              cueId,
            })}
            waveformStatus={waveformState}
            waveformProgress={waveformProgress}
            waveformPeaks={waveformPeaks}
            filmstrip={filmstrip}
            silenceRegions={silenceRegions}
          />
          {rangeIds.length > 0 && (
            <RangeTimingPanel
              key={`${rangeIds.join(":")}:${captionDocument.cues.map((cue) => cue.id).join(":")}`}
              cues={captionDocument.cues}
              rangeIds={rangeIds}
              videoDurationMs={logicalDurationMs || Math.max(...captionDocument.cues.map((cue) => cue.endMs), 0)}
              onPreview={updateRangePreview}
              onApply={(command) => {
                applyTimingCommand(command);
                updateRangePreview(null);
              }}
              onCancel={() => {
                setRangeSelection(null);
                updateRangePreview(null);
                setIsPickingRangeEnd(false);
              }}
              onReset={() => {
                applyTimingCommand({ type: "resetCuesTiming", cueIds: rangeIds });
                updateRangePreview(null);
              }}
              notice={captionState.notice?.code === "RANGE_TIMING_APPLIED" ||
                captionState.notice?.code === "RANGE_TIMING_RESET"
                ? captionState.notice.message
                : null}
            />
          )}
    </>
  );
  const srtProps = {
    durationMs: logicalDurationMs,
    documentOnly: Boolean(loadedProject),
    existingCueCount: captionDocument.cues.length,
    disabled: !loadedProject && !mediaReady,
    onConfirm: (cues: readonly CaptionCue[]) => {
      if (loadedProject) dispatchCaption({ type: "setVideoDuration", durationMs: Math.max(logicalDurationMs, captionExtent(cues)) });
      dispatchCaption({ type: "importSrt", cues });
    },
  };
  const captionActions = (
    <>
                    <div className="cd-caption-action-card">
                      <LegacyInputModeControl
                        enabled={legacyTypingEnabled}
                        onChange={setLegacyTypingEnabled}
                        singlish={singlishEnabled}
                        onSinglishChange={setSinglishEnabled}
                      />
                      <div className="cd-caption-primary-actions">
                      <Button
                        size="sm"
                        variant="primary"
                        data-start-hint="transcribe"
                        disabled={
                          !videoFile ||
                          mediaState !== "ready" ||
                          transcriptionBusy
                        }
                        onClick={handleTranscribe}
                      >
                        {transcriptionState === "uploading"
                          ? "Uploading audio…"
                          : transcriptionState === "transcribing"
                            ? "Transcribing…"
                            : "Transcribe Video"}
                      </Button>
                      {transcriptionBusy && (
                        <Button size="sm" variant="secondary" onClick={() => void cancelRunningTranscription()}>Cancel transcription</Button>
                      )}
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => {
                          const command = createAddCueCommand(
                            Math.round(currentTime * 1_000),
                          );
                          if (command.type === "addCue") {
                            pendingCaptionFocusRef.current = command.cueId;
                          }
                          dispatchCaption(command);
                        }}
                      >
                        + Add Caption
                      </Button>
                      </div>
                      {newUi && (
                        <details className="cd-srt-inline">
                          <summary>Import SRT</summary>
                          <div className="cd-srt-inline-body">
                            <SrtImportControl
                              buttonLabel="Choose .srt file"
                              {...srtProps}
                            />
                          </div>
                        </details>
                      )}
                      <div className="cd-caption-destructive-row">
                        {newUi && (
                          <Button size="sm" variant="ghost" disabled={captionDocument.cues.length === 0} onClick={() => setFillerOpen(true)}>
                            Remove filler words
                          </Button>
                        )}
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={captionDocument.cues.length === 0}
                          onClick={() => setRemoveAllOpen(true)}
                        >
                          Remove All Captions
                        </Button>
                      </div>
                    </div>
    </>
  );
  const srtImport = (
    <>
                    <section className="cd-srt-import-card" aria-labelledby="srt-import-heading">
                      {isNarrow ? (
                        <h3 id="srt-import-heading">
                          <button
                            type="button"
                            className="cd-srt-import-toggle"
                            data-space-activates
                            aria-expanded={srtExpanded}
                            aria-controls="srt-import-content"
                            onClick={() => setMobileSrtExpanded((expanded) => !expanded)}
                          >
                            <span>Import SRT</span>
                            <span className="cd-srt-import-chevron" aria-hidden="true" />
                          </button>
                        </h3>
                      ) : (
                        <h3 id="srt-import-heading">Import SRT</h3>
                      )}
                      <div
                        id="srt-import-content"
                        className="cd-srt-import-content"
                        hidden={isNarrow && !srtExpanded}
                      >
                        <SrtImportControl {...srtProps} />
                      </div>
                    </section>
    </>
  );
  const captionStatuses = (
    <>
                    {!newUi && loadedProject && transcriptionLookup === "failed" && transcriptionState === "idle" && (
                      <div className="cd-panel-desc" role="status">
                        {"Couldn't check transcription status."}{" "}
                        <button
                          type="button"
                          className="cd-notice-dismiss"
                          onClick={() => setTranscriptionLookupAttempt((attempt) => attempt + 1)}
                        >
                          Try again
                        </button>
                      </div>
                    )}
                    {loadedProject && Boolean((!newUi && availableTranscription) || pendingOldJob || resumedOldJob) && <p className="cd-source-audio-notice">from previously submitted audio; source not verified</p>}
                    {!newUi && transcriptionState !== "idle" && (
                      <div
                        className="cd-panel-desc"
                        role={transcriptionState === "failed" ? "alert" : "status"}
                        aria-live="polite"
                      >
                        {transcriptionState === "uploading" &&
                          "Preparing and uploading audio…"}
                        {transcriptionState === "transcribing" &&
                          "Transcribing. You can keep this page open while CaptionDeck checks progress."}
                        {transcriptionState === "waiting" && "Waiting for a transcription slot. Your job will start automatically."}
                        {transcriptionState === "retrying" && `Transcription is taking another attempt (${providerAttempt}). Please keep this page open.`}
                        {transcriptionState === "cancelled" && "Transcription cancelled. You can start a new job."}
                        {transcriptionState === "done" &&
                          "Transcription complete. This is a draft, so please review and correct the captions before exporting."}
                        {transcriptionState === "failed" &&
                          transcriptionErrorMessage}
                        {transcriptionState === "failed" && retryJob && (
                          <Button
                            size="sm"
                            variant="secondary"
                            disabled={sourceBindingGeneration.current>0}
                            title={sourceBindingGeneration.current>0?"This job uses previously submitted audio, not the replacement video.":undefined}
                            onClick={handleTranscriptionRetry}
                          >
                            Try again
                          </Button>
                        )}
                      </div>
                    )}
                    {!newUi && !alignmentDismissed && (
                      <AlignmentStatus
                        state={alignmentState}
                        onDismiss={dismissAlignmentNotice}
                      />
                    )}
                    {!newUi && captionState.notice && (
                      <div className="cd-panel-desc" role="alert">
                        {captionState.notice.message}
                      </div>
                    )}
    </>
  );
  // With layers, "All captions" lists every caption from every layer in time order, each tagged with its layer.
  const multiLayerList = newUi && layerStack.length > 1;
  const rowItems = multiLayerList
    ? layerStack
      .flatMap((layer) => layer.cues.map((cue) => ({ cue, layerId: layer.id, layerName: layer.name })))
      .sort((left, right) => left.cue.startMs - right.cue.startMs)
    : captionDocument.cues.map((cue) => ({ cue, layerId: activeLayerId, layerName: "" }));
  const captionRows = (
    <>
                    <div className="cd-caption-rows">
                      {rowItems.map(({ cue, layerId, layerName }, i) => {
                        const onActiveLayer = layerId === activeLayerId;
                        const isSelected = onActiveLayer && captionDocument.selectedCueId === cue.id;
                        const textLimitFlag = findCaptionTextLimitFlags([cue])[0];
                        return (
                        <div
                          key={cue.id}
                          data-cue-id={cue.id}
                          className={`cd-caption-item${
                            isSelected
                              ? " cd-caption-item-selected"
                              : ""
                          }${rangeIds.includes(cue.id) ? " cd-caption-item-range" : ""}`}
                          data-selected={isSelected}
                          onClick={(event) => (onActiveLayer ? selectCueAndSeek(cue.id, event.shiftKey) : selectLayerCue(layerId, cue.id))}
                        >
                          <div className="cd-caption-timing">
                            {/* Basic leaves the main layer untagged; only captions from another layer say where they are from. */}
                            {multiLayerList && !(basic && layerId === BASE_LAYER_ID) && <span className="cd-layer-badge" data-layer-id={layerId}>{layerName}</span>}
                            <span>
                              {(cue.startMs / 1_000).toFixed(2)}s →{" "}
                              {(cue.endMs / 1_000).toFixed(2)}s
                            </span>
                            {basic && (
                              <button
                                type="button"
                                className="cd-caption-line-play"
                                aria-label={`Play caption ${i + 1}`}
                                disabled={!mediaReady}
                                onClick={(event) => {
                                  event.stopPropagation();
                                  playLine(cue);
                                }}
                              >
                                <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5v14l11-7z" /></svg>
                              </button>
                            )}
                            <button
                              className="cd-del-btn"
                              aria-label={`Delete caption ${i + 1}`}
                              onClick={() => dispatchForLayer(layerId, { type: "deleteCue", cueId: cue.id })}
                            >
                              ✕
                            </button>
                          </div>
                          <LegacyCaptionInput
                            multiline={newUi}
                            onTypingChange={persistence.coordinator?.setComposing}
                            ariaLabel={`Caption ${i + 1} text`}
                            value={cue.text}
                            legacyMode={legacyTypingEnabled}
                            singlish={singlishEnabled}
                            onFocus={() => (onActiveLayer ? selectCueAndSeek(cue.id) : selectLayerCue(layerId, cue.id))}
                            onCommit={(text) => dispatchForLayer(layerId, {
                              type: "updateCueText",
                              cueId: cue.id,
                              text,
                              at: Date.now(),
                            })}
                          />
                          {textLimitFlag && onActiveLayer && (
                            <div className="cd-caption-limit-warning" role="alert">
                              <p>{captionTextLimitWarning(textLimitFlag)}</p>
                              <Button
                                size="sm"
                                variant="secondary"
                                onClick={() => setLongCaptionPreviewCueId(cue.id)}
                              >
                                Auto-split long caption
                              </Button>
                            </div>
                          )}
                        </div>
                        );
                      })}
                    </div>
    </>
  );

  const rootProps = {
    className: newUi ? `cd-editor-root ${skin.skin}` : "cd-editor-root",
    "data-font-status": fontStatus,
    "data-transcription-lookup": transcriptionLookup,
    onPointerDownCapture: (event: React.PointerEvent) => persistence.coordinator?.beginPointer(event.pointerId),
    onPointerUp: (event: React.PointerEvent) => persistence.coordinator?.endPointer(event.pointerId),
    onPointerCancel: (event: React.PointerEvent) => persistence.coordinator?.endPointer(event.pointerId),
    onLostPointerCapture: (event: React.PointerEvent) => persistence.coordinator?.endPointer(event.pointerId),
  };

  const changeApplyMode = (mode: ApplyMode) => {
    setApplyMode(mode);
    setPositionScope(mode === "all" ? "global" : "selected");
    if (mode === "one" && !captionDocument.cues.some((cue) => cue.id === captionDocument.selectedCueId)) {
      const nowMs = currentTime * 1_000;
      const cue = captionDocument.cues.find((item) => nowMs >= item.startMs && nowMs < item.endMs) ?? captionDocument.cues[0];
      if (cue) selectCueAndSeek(cue.id);
    }
    if (mode === "selected" && applyTarget.mode !== "selected") {
      const seed = rangeIds.length > 0 ? rangeIds : captionDocument.selectedCueId ? [captionDocument.selectedCueId] : [];
      setApplyIds(seed);
    }
  };
  const styleSection = (view: StyleInspectorView) => (
    <StyleInspector
      view={{ ...view, scope: applyTarget.scope }}
      document={scopedDocument}
      dispatch={scopedDispatch}
      styleConfigurationOutcome={captionState.styleConfigurationOutcome}
      importedFonts={importedFonts}
      onFontsOpen={openFontSection}
      legacyFontStatus={legacyFontStatus}
      legacyWarningCharacters={legacyWarningCharacters}
      previewBackdrop={videoFrame.frame}
    />
  );
  const displaySection = (part: "highlight" | "grouping") => (
    <DisplayInspector
      part={part}
      scope={part === "highlight" ? applyTarget.scope : undefined}
      document={scopedDocument}
      dispatch={scopedDispatch}
      wordGrouping={captionDocument.wordGrouping}
      onWordGroupingChange={handleRegroup}
    />
  );
  const designProps = {
    document: captionDocument, dispatch: dispatchCaption, projectId: props.projectId, videoFile,
    currentTimeMs: () => (videoRef.current?.currentTime ?? 0) * 1000,
  };
  // Every layer's captions, for the style tools.
  const styledCues = layersOf(fullDocument).flatMap((layer) => layer.hidden ? [] : layer.id === BASE_LAYER_ID ? fullDocument.cues : layer.cues)
    .slice().sort((a, b) => a.startMs - b.startMs);
  const stylesReady = captionsReady(styledCues);
  const headProgress = useHeadHeights({ ...designProps, cues: styledCues });
  const coversLeft = useCovers({ ...designProps, cues: styledCues });
  // An export asked for while captions are still being checked starts once they are done.
  const performExportRef = useRef(performExport);
  useEffect(() => { performExportRef.current = performExport; coversLeftRef.current = coversLeft; });
  useEffect(() => {
    if (!waitingExport || coversLeft > 0) return;
    const start = setTimeout(() => { setWaitingExport(null); void performExportRef.current(waitingExport); });
    return () => clearTimeout(start);
  }, [waitingExport, coversLeft]);
  const locked = <CaptionsFirst />;
  const styleTool = (content: React.ReactNode) => (stylesReady ? content : locked);
  const advancedTabs: RailTab[] = newUi ? [
    { id: "captions", label: "Captions", icon: railIcons.captions, sections: [
      { id: "list", label: "All captions", content: <div className="cd-panel-section">{captionActions}{captionStatuses}{captionRows}</div> },
      { id: "sync", label: "Sync", content: <SyncPanel cues={captionDocument.cues} durationMs={logicalDurationMs || Math.max(0, ...captionDocument.cues.map((cue) => cue.endMs))} onPreview={updateRangePreview} onApply={applyTimingCommand} /> },
      { id: "segmentation", label: "Segmentation", content: displaySection("grouping") },
    ] },
    { id: "styles", label: "Style", icon: railIcons.styles, sections: [
      { id: "templates", label: "Templates", scoped: true, content: styleSection({ section: "templates" }) },
      { id: "presets", label: "My presets", content: styleSection({ section: "presets" }) },
      { id: "fonts", label: "Fonts", scoped: true, content: styleSection({ section: "fonts" }) },
      { id: "text", label: "Size & spacing", scoped: true, content: styleSection({ section: "styles", groups: ["Text"] }) },
      { id: "colours", label: "Colours", scoped: true, content: styleSection({ section: "styles", groups: ["Fill and color"] }) },
      { id: "effects", label: "Outline & shadow", scoped: true, content: styleSection({ section: "styles", groups: ["Outline", "Shadow", "Glow"] }) },
      { id: "background", label: "Background", scoped: true, content: styleSection({ section: "styles", groups: ["Background"] }) },
    ] },
    { id: "animation", label: "Animation", icon: railIcons.animation, sections: [
      { id: "highlight", label: "Word highlight", scoped: true, content: displaySection("highlight") },
      { id: "enter", label: "Entrance", scoped: true, content: <TransitionInspector scope={applyTarget.scope} document={scopedDocument} dispatch={scopedDispatch} reducedMotionPreview={reducedMotionPreview} onReducedMotionPreviewChange={setReducedMotionPreview} /> },
      { id: "loop", label: "Loop", content: <LoopPanel document={captionDocument} dispatch={dispatchCaption} /> },
      { id: "exit", label: "Exit", content: <ExitPanel document={captionDocument} dispatch={dispatchCaption} /> },
    ] },
    { id: "smart", label: "Smart Styles", icon: railIcons.animation, sections: [
      { id: "scene", label: "Describe it", content: styleTool(<ScenePanel {...designProps} cues={styledCues} headProgress={headProgress} />) },
      { id: "design", label: "Templates", content: styleTool(<TemplatesPanel {...designProps} />) },
      { id: "smart", label: "Key words", content: styleTool(<SmartStylesPanel document={captionDocument} dispatch={dispatchCaption} projectId={props.projectId} layerId={activeLayerId} />) },
      { id: "parts", label: "Layout & look", content: styleTool(<div className="cd-panel-stack"><LayoutPanel {...designProps} /><HighlightModeChoice {...designProps} /></div>) },
      { id: "behind", label: "Behind the person", content: styleTool(<BehindPanel {...designProps} />) },
      { id: "badges", label: "Offer badges", content: styleTool(<BadgesPanel {...designProps} />) },
      { id: "extras", label: "Extras", content: styleTool(<div className="cd-panel-stack"><ExtrasPanel {...designProps} /><AccentColours {...designProps} /></div>) },
      { id: "brand", label: "Brand kit", content: styleTool(<BrandKitPanel {...designProps} />) },
    ] },
    { id: "grade", label: "Colour grade", icon: railIcons.grade, sections: [
      { id: "grade", label: "Colour grade", content: <GradePanel document={captionDocument} dispatch={dispatchCaption} /> },
    ] },
  ] : [];
  const basicTabs: RailTab[] = basic ? [
    { id: "correct", label: "Correct", icon: railIcons.correct, sections: [
      { id: "correct", label: "Correct captions", content: captionDocument.cues.length === 0
        ? <div className="cd-panel-section">{captionActions}{captionStatuses}</div>
        : <div className="cd-panel-section">
            {captionStatuses}
            {captionRows}
            <details className="cd-srt-inline">
              <summary>More caption tools</summary>
              <div className="cd-panel-section">{captionActions}</div>
            </details>
          </div> },
    ] },
    { id: "highlights", label: "Highlights", icon: railIcons.animation, sections: [
      { id: "highlights", label: "Highlights", content: styleTool(<div className="cd-panel-stack"><HighlightKeyWordsSwitch document={captionDocument} dispatch={dispatchCaption} projectId={props.projectId} layerId={activeLayerId} basic /><ScenePanel {...designProps} cues={styledCues} headProgress={headProgress} basic /><TemplatesPanel {...designProps} heading /></div>) },
    ] },
    { id: "style", label: "Style", icon: railIcons.styles, sections: [
      { id: "style", label: "Choose a style", content: <StylePanel document={captionDocument} dispatch={dispatchCaption} frame={videoFrame.frame} /> },
    ] },
    { id: "customize", label: "Customize", icon: railIcons.customize, sections: [
      { id: "customize", label: "Customize", content: <CustomizePanel document={captionDocument} dispatch={dispatchCaption} /> },
    ] },
  ] : [];
  const startHintStep: StartHintStep | null =
    newUi && !startHintDone && !storedMedia.expecting && captionDocument.cues.length === 0 && transcriptionState === "idle"
      ? stageState === "empty" ? "video" : videoFile && mediaState === "ready" ? "transcribe" : null
      : null;
  useEffect(() => {
    if (startHintStep) { startHintShown.current = true; return; }
    // The tip was on screen and the person moved on (transcribing, or adding captions themselves): done for good.
    if (!startHintDone && startHintShown.current && newUi && (transcriptionBusy || captionDocument.cues.length > 0)) finishStartHint();
  }, [startHintStep, startHintDone, newUi, transcriptionBusy, captionDocument.cues.length, finishStartHint]);

  return (
    <div {...rootProps}>
      <SkipLink />
      {topBar}
      {notices}
      {newUi && (
        <EditorToasts
          exportNotice={exportNotice && (!exportNotice.textLimit || getCaptionExportBlock(captionDocument.cues).blocked) ? exportNotice : null}
          onDismissExport={() => setExportNotice(null)}
          exportProgress={waitingExport ? `Checking captions behind people: ${coversLeft} left. The export starts by itself.` : isExporting ? exportProgressText || "Exporting" : null}
          transcriptionState={transcriptionState}
          transcriptionError={transcriptionErrorMessage}
          onRetryTranscription={retryJob && sourceBindingGeneration.current === 0 ? handleTranscriptionRetry : null}
          lookupFailed={Boolean(loadedProject) && transcriptionLookup === "failed" && transcriptionState === "idle"}
          onRetryLookup={() => setTranscriptionLookupAttempt((attempt) => attempt + 1)}
          timingFailed={!alignmentDismissed && ["failed", "expired", "cancelled"].includes(alignmentState ?? "")}
          onDismissTiming={dismissAlignmentNotice}
          captionNotice={captionState.notice}
          onDismissCaptionNotice={() => dispatchCaption({ type: "clearNotice" })}
          storedMedia={storedMedia.status}
          onDismissStoredMedia={storedMedia.dismiss}
          alignmentInProgress={alignmentInProgress}
          exportUnlocked={exportWithoutTiming}
          onCancelTranscription={transcriptionBusy ? () => void cancelRunningTranscription() : null}
          onExportWithoutTiming={exportWithoutTimingAvailable ? startExportWithoutTiming : null}
        />
      )}
      {newUi ? (
        <AdvancedLayout
          basic={basic}
          tabs={basic ? basicTabs : advancedTabs}
          activeTab={basic ? basicTab ?? (captionDocument.cues.length > 0 ? "style" : "correct") : activeTab}
          onTabChange={basic ? setBasicTab : setActiveTab}
          sections={sections}
          onSectionChange={setSection}
          stage={stageSlot}
          timeline={timelineSlot}
          railFooter={newUi ? <div className="cd-rail-account" ref={setAccountTarget} /> : undefined}
          applyTo={<ApplyTo target={applyTarget} cues={captionDocument.cues} onModeChange={changeApplyMode} onTickedChange={setApplyIds} />}
          applySummary={describeTarget(applyTarget, captionDocument.cues.length)}
          applyLocked={applyTarget.mode === "selected" && applyTarget.ids.length === 0}
          position={
            <PositionInspector
              anchorGrid
              document={scopedDocument}
              scope={applyTarget.scope}
              onScopeChange={setPositionScope}
              dispatch={scopedDispatch}
            />
          }
        />
      ) : (
      <div className="cd-editor-body">
        <main className="cd-editor-stage-area" id="main-content" tabIndex={-1}>
          {stageSlot}
          {timelineSlot}
        </main>
        {/* Non-modal Inspector Sidebar */}
        <div className="cd-editor-sidebar">
          <Tabs
            items={[
              { id: "captions", label: "Captions" },
              { id: "styles", label: "Styles" },
              { id: "display", label: "Display" },
              { id: "transitions", label: "Transitions" },
              { id: "position", label: "Position" },
            ]}
            activeId={activeTab}
            onChange={(id) => {
              setActiveTab(id);
              setIsInspectorOpen(true);
            }}
          >
            {({ activeItem, panelId, labelledBy }) => (
              <InspectorPanel
                id={panelId}
                ariaLabelledBy={labelledBy}
                isOpen={isInspectorOpen}
                onClose={() => setIsInspectorOpen(false)}
                title={activeItem.label}
                closeOnSmallScreensOnly
              >
                {activeTab === "captions" && (
                  <div className="cd-panel-section">
                    {captionActions}
                    {srtImport}
                    {captionStatuses}
                    {captionRows}
                  </div>
                )}

                {activeTab === "styles" && (
                  <StyleInspector
                    document={captionDocument}
                    dispatch={dispatchCaption}
                    styleConfigurationOutcome={captionState.styleConfigurationOutcome}
                    importedFonts={importedFonts}
                    onFontsOpen={()=>setFontSectionOpened(true)}
                    legacyFontStatus={legacyFontStatus}
                    legacyWarningCharacters={legacyWarningCharacters}
                  />
                )}

                {activeTab === "position" && (
                  <PositionInspector
                    document={captionDocument}
                    scope={positionScope}
                    onScopeChange={setPositionScope}
                    dispatch={dispatchCaption}
                  />
                )}

                {activeTab === "display" && (
                  <DisplayInspector
                    document={captionDocument}
                    dispatch={dispatchCaption}
                    wordGrouping={captionDocument.wordGrouping}
                    onWordGroupingChange={handleRegroup}
                  />
                )}

                {activeTab === "transitions" && (
                  <TransitionInspector
                    document={captionDocument}
                    dispatch={dispatchCaption}
                    reducedMotionPreview={reducedMotionPreview}
                    onReducedMotionPreviewChange={setReducedMotionPreview}
                  />
                )}
              </InspectorPanel>
            )}
          </Tabs>
        </div>
      </div>
      )}
      <ModalDialog
        isOpen={Boolean(longCaptionPreviewCueId)}
        onClose={() => setLongCaptionPreviewCueId(null)}
        title="Auto-split long caption"
      >
        {longCaptionProposal?.ok ? (
          <>
            <p>Review the proposed pieces and timing before applying.</p>
            <ol className="cd-long-caption-preview">
              {longCaptionProposal.pieces.map((piece) => (
                <li key={`${piece.wordStartIndex}-${piece.wordEndIndex}`}>
                  <span>{(piece.startMs / 1_000).toFixed(3)}s–{(piece.endMs / 1_000).toFixed(3)}s</span>
                  <p>{piece.text}</p>
                </li>
              ))}
            </ol>
            <div className="cd-dialog-actions">
              <Button variant="secondary" onClick={() => setLongCaptionPreviewCueId(null)}>
                Cancel
              </Button>
              <Button
                variant="primary"
                onClick={() => {
                  if (!longCaptionPreviewCue || !longCaptionProposal.ok) return;
                  dispatchCaption(createAutoSplitLongCueCommand(
                    longCaptionPreviewCue.id,
                    longCaptionProposal.pieces.length,
                  ));
                  setLongCaptionPreviewCueId(null);
                }}
              >
                Apply split
              </Button>
            </div>
          </>
        ) : (
          <>
            <p role="alert">
              {longCaptionProposal?.message ?? "This caption is no longer available."}
            </p>
            <div className="cd-dialog-actions">
              <Button variant="secondary" onClick={() => setLongCaptionPreviewCueId(null)}>
                Close
              </Button>
            </div>
          </>
        )}
      </ModalDialog>
      {newUi && (
        <FillerWordsDialog
          isOpen={fillerOpen}
          onClose={() => setFillerOpen(false)}
          cues={captionDocument.cues}
          onApply={(edits, deleteCueIds) => dispatchCaption({ type: "applyTextEdits", edits, deleteCueIds })}
        />
      )}
      <ModalDialog
        isOpen={removeAllOpen}
        onClose={() => setRemoveAllOpen(false)}
        title="Remove all captions?"
      >
        <p>This removes every caption as one undoable edit.</p>
        <div className="cd-dialog-actions">
          <Button variant="secondary" onClick={() => setRemoveAllOpen(false)}>
            Cancel
          </Button>
          <Button
            variant="danger"
            onClick={() => {
              dispatchCaption({ type: "removeAllCues" });
              setRemoveAllOpen(false);
            }}
          >
            Remove All
          </Button>
        </div>
      </ModalDialog>
      <ModalDialog isOpen={pendingOldJob!==null} onClose={()=>setPendingOldJob(null)} title="Use previously submitted audio?">
        <p>This result is from previously submitted audio; source not verified. It replaces captions, not the local video. All timing will be retained and checked against the video.</p>
        <div className="cd-dialog-actions"><Button onClick={()=>{if(!pendingOldJob)return;const cues=fromTranscriptionResult(pendingOldJob.captions);dispatchCaption({type:"setVideoDuration",durationMs:Math.max(logicalDurationMs,captionExtent(cues))});applyTranscriptionResult(pendingOldJob);setResumedOldJobProject(projectId ?? null);setPendingOldJob(null);}}>Apply previously submitted audio</Button><Button variant="ghost" onClick={()=>setPendingOldJob(null)}>Cancel</Button></div>
      </ModalDialog>
      <RetranscriptionConfirmation
        isOpen={pendingTranscriptionResult !== null}
        manualCaptionCount={countManualTimingCaptions(captionDocument.cues)}
        onCancel={() => {
          setPendingTranscriptionResult(null);
          setTranscriptionState("done");
          setResumedOldJobProject((current) => current === projectId ? null : current);
        }}
        onReplace={() => {
          if (!pendingTranscriptionResult) return;
          commitCompletedTranscription(pendingTranscriptionResult);
          setPendingTranscriptionResult(null);
        }}
      />
      <LegacyExportConfirmation
        isOpen={legacyExportConfirmOpen}
        characters={legacyWarningCharacters}
        fontName="the selected legacy font"
        onCancel={() => { retryAfterLegacyConfirmationRef.current = false; setLegacyExportConfirmOpen(false); }}
        onConfirm={() => {
          setLegacyExportConfirmOpen(false);
          if (exportWaitsForTiming) {
            retryAfterLegacyConfirmationRef.current = false;
            setExportNotice({ type: "warning", message: "Waiting for word timing" });
            return;
          }
          if (retryAfterLegacyConfirmationRef.current) {
            retryAfterLegacyConfirmationRef.current = false;
            startExport({ resolution: "720p", quality: "medium" });
          } else setExportOptionsOpen(true);
        }}
      />
      {exportOptionsOpen && (
        <ExportOptionsDialog
          isOpen
          sourceWidth={sourceProbe?.width ?? 0}
          sourceHeight={sourceProbe?.height ?? 0}
          durationSeconds={sourceProbe?.duration ?? duration}
          onClose={() => setExportOptionsOpen(false)}
          captionsOnlyOptions={newUi}
          extra={newUi ? <SubtitleDownloads cues={captionDocument.cues} title={projectTitle} /> : undefined}
          onExport={(settings) => {
            setExportOptionsOpen(false);
            startExport(settings);
          }}
        />
      )}
      {newUi && <StartHint step={startHintStep} onDone={finishStartHint} />}
    </div>
  );
}
