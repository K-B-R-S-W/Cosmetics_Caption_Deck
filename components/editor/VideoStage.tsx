"use client";

import type { RenderEffects } from "@/lib/captions/renderEffects";
import React, { useEffect, useRef, useState, useCallback } from "react";
import type { CaptionPosition } from "@/lib/captions/document";
import {
  centeredGuideAxes,
  type CenteredGuideAxes,
} from "@/lib/editor/centerGuides";
import type { PositionScope } from "./PositionInspector";
import {
  paintFrame,
  paintSafeZone,
  RenderCaption,
  RenderStyle,
  type Hit,
} from "@/lib/renderer/canvasRenderer";
import { angleOf, applyStageEdit, hitAt, nearestCorner, type StageEdit } from "@/lib/editor/stagePick";
import {
  EditorStateMessage,
  type EditorShellState,
} from "./EditorStateMessage";
import { SavedVideoLoading } from "./v2/SavedVideoLoading";
import { loadPersonFinder, type PersonFinder } from "@/lib/segmentation/personSegmenter";
import { createSoundPlayer } from "@/lib/sound/effects";
import { coverAt, loadCoverFinder, loadPresenterFinder, type CoverFinder, type PresenterFinder } from "@/lib/segmentation/presenterFinder";
import type { Cover } from "@/lib/captions/depth";
import { needsCovers, needsPersonCutout, needsPresenter } from "@/lib/captions/design";
import { titleKey } from "@/lib/captions/depth";
import { StageMenu, type DepthControl } from "./DepthMenu";

export interface VideoStageProps {
  videoFile: File | null;
  sourceUnavailable?: boolean;
  videoRef: React.RefObject<HTMLVideoElement | null>;
  captions: RenderCaption[];
  captionStyle: RenderStyle;
  captionPosition: CaptionPosition;
  positionScope?: PositionScope;
  selectedCueId?: string | null;
  onPositionCommit?: (position: CaptionPosition) => void;
  showSafeZone?: boolean;
  onFileSelect?: (file: File) => void;
  onChooseFile?: () => Promise<boolean>;
  stageState?: EditorShellState | "ready";
  stageDetail?: string;
  /** The project's saved video is coming back (0 to 1); shows a loading card instead of "Choose Video". */
  loadingSavedProgress?: number | null;
  reducedMotionPreview?: boolean;
  effects?: RenderEffects;
  /** Saves a move, resize or turn made on the preview. */
  onDesignEdit?: (edit: StageEdit) => void;
  /** Turns on the right-click menu: where a caption (or a title) sits in the picture. */
  depthOf?: (key: string) => DepthControl;
  /** Saves what a caption also hides behind, as a point on it. */
  onCoverPick?: (key: string, cover: Cover) => void;
  /** Saves what was there, once it is known. */
  onCoverLook?: (key: string, cover: Cover) => void;
  /** Saves which person is the presenter, as a point on them. */
  onPresenterPick?: (point: Readonly<{ x: number; y: number }>) => void;
}

type Picked = Readonly<{ kind: Hit["kind"]; id: string; cueId?: string }>;
type Gesture = Readonly<{
  mode: "move" | "size" | "turn"; pointerId: number; hit: Hit; startX: number; startY: number;
  startSize: number; startRotation: number; startDistance: number; startAngle: number; startCenterX: number; startCenterY: number;
}>;

/** How far a press must travel, in screen pixels, before it moves a caption. Below this it is a click. */
const DRAG_START_PX = 4;

export function VideoStage({
  videoFile,
  sourceUnavailable = false,
  videoRef,
  captions,
  captionStyle,
  captionPosition,
  positionScope = "global",
  selectedCueId = null,
  onPositionCommit,
  showSafeZone = false,
  onFileSelect,
  onChooseFile,
  stageState = videoFile ? "ready" : "empty",
  stageDetail,
  loadingSavedProgress = null,
  reducedMotionPreview = false,
  effects,
  onDesignEdit,
  depthOf,
  onPresenterPick,
  onCoverPick,
  onCoverLook,
}: VideoStageProps) {
  const canvasContainerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const centerGuidesRef = useRef<HTMLDivElement>(null);
  const [dragPosition, setDragPosition] = useState<CaptionPosition | null>(null);
  const dragPositionRef = useRef<CaptionPosition | null>(null);
  // Where the press started. A press only becomes a move once it travels DRAG_START_PX, so a
  // click on the video (or a small wobble while clicking) never moves anything or adds an undo step.
  const pressRef = useRef<{ x: number; y: number; moving: boolean } | null>(null);
  const [centeredAxes, setCenteredAxes] = useState<CenteredGuideAxes>({
    horizontal: false,
    vertical: false,
  });
  const centeredAxesRef = useRef(centeredAxes);
  const [safeZoneWarning, setSafeZoneWarning] = useState<string | null>(null);
  const safeZoneWarningRef = useRef<string | null>(null);
  const [isDragOver, setIsDragOver] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const personRef = useRef<PersonFinder | null>(null);
  const [personFailed, setPersonFailed] = useState(false);
  const presenterRef = useRef<PresenterFinder | null>(null);
  const [presenterState, setPresenterState] = useState<"loading" | "ready" | "failed">("loading");
  const [menu, setMenu] = useState<Readonly<{ x: number; y: number; key: string | null; point: Readonly<{ x: number; y: number }> }> | null>(null);
  const closeMenu = useCallback(() => setMenu(null), []);
  const soundRef = useRef<ReturnType<typeof createSoundPlayer> | null>(null);
  // On-preview editing of Smart Styles pieces.
  const hitsRef = useRef<Hit[]>([]);
  const pickBoxRef = useRef<HTMLDivElement>(null);
  const [picked, setPicked] = useState<Picked | null>(null);
  const pickedRef = useRef<Picked | null>(null);
  const gestureRef = useRef<Gesture | null>(null);
  const [preview, setPreview] = useState<StageEdit | null>(null);
  const previewRef = useRef<StageEdit | null>(null);
  const showPreview = (edit: StageEdit | null) => { previewRef.current = edit; setPreview(edit); };
  const pick = (next: Picked | null) => { pickedRef.current = next; setPicked(next); };
  const design = effects?.design;
  const needsPerson = Boolean(design && needsPersonCutout(design));
  useEffect(() => {
    if (!needsPerson || personRef.current) return;
    let live = true;
    loadPersonFinder().then(
      (finder) => { if (live) { personRef.current = finder; setPersonFailed(false); } },
      () => { if (live) setPersonFailed(true); },
    );
    return () => { live = false; };
  }, [needsPerson]);
  const wantsPresenter = Boolean(design && needsPresenter(design));
  useEffect(() => {
    if (!wantsPresenter || presenterRef.current) return;
    let live = true;
    loadPresenterFinder().then(
      (finder) => { if (live) { presenterRef.current = finder; setPresenterState("ready"); } },
      () => { if (live) setPresenterState("failed"); },
    );
    return () => { live = false; };
  }, [wantsPresenter]);
  const coverLookRef = useRef(onCoverLook);
  useEffect(() => { coverLookRef.current = onCoverLook; });
  const coverRef = useRef<CoverFinder | null>(null);
  const wantsCovers = Boolean(design && needsCovers(design));
  useEffect(() => {
    if (!wantsCovers || coverRef.current) return;
    let live = true;
    // Without it the caption still goes behind everyone the person model finds.
    loadCoverFinder().then((finder) => { if (live) coverRef.current = finder; }, () => undefined);
    return () => { live = false; };
  }, [wantsCovers]);
  useEffect(() => () => { soundRef.current?.close(); soundRef.current = null; }, []);

  const updateCenteredAxes = useCallback((next: CenteredGuideAxes) => {
    const previous = centeredAxesRef.current;
    if (
      previous.horizontal === next.horizontal &&
      previous.vertical === next.vertical
    ) return;
    centeredAxesRef.current = next;
    setCenteredAxes(next);
  }, []);

  const syncCenterGuideGeometry = useCallback(() => {
    const canvas = canvasRef.current;
    const container = canvasContainerRef.current;
    const guides = centerGuidesRef.current;
    if (!canvas || !container || !guides) return;
    const canvasBounds = canvas.getBoundingClientRect();
    const containerBounds = container.getBoundingClientRect();
    guides.style.left = `${canvasBounds.left - containerBounds.left}px`;
    guides.style.top = `${canvasBounds.top - containerBounds.top}px`;
    guides.style.width = `${canvasBounds.width}px`;
    guides.style.height = `${canvasBounds.height}px`;
  }, []);

  useEffect(() => {
    syncCenterGuideGeometry();
    const canvas = canvasRef.current;
    const container = canvasContainerRef.current;
    if (typeof ResizeObserver === "undefined" || !canvas || !container) {
      window.addEventListener("resize", syncCenterGuideGeometry);
      return () => window.removeEventListener("resize", syncCenterGuideGeometry);
    }
    const observer = new ResizeObserver(syncCenterGuideGeometry);
    observer.observe(canvas);
    observer.observe(container);
    window.addEventListener("resize", syncCenterGuideGeometry);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", syncCenterGuideGeometry);
    };
  }, [syncCenterGuideGeometry]);

  /** Keeps the frame around the picked piece over it as the video plays. */
  const placePickBox = useCallback((canvas: HTMLCanvasElement) => {
    const box = pickBoxRef.current;
    const container = canvasContainerRef.current;
    const chosen = pickedRef.current;
    if (!box || !container) return;
    const hit = chosen ? hitsRef.current.find((item) => item.kind === chosen.kind && item.id === chosen.id && (chosen.kind !== "rule" || !chosen.cueId || item.cueId === chosen.cueId))
      ?? hitsRef.current.find((item) => item.kind === chosen?.kind && item.id === chosen?.id) : undefined;
    box.dataset.visible = hit ? "true" : "false";
    if (!hit) return;
    const bounds = canvas.getBoundingClientRect();
    const outer = container.getBoundingClientRect();
    const scale = bounds.width / canvas.width;
    const width = hit.width * scale + 16;
    const height = hit.height * scale + 16;
    box.style.width = `${width}px`;
    box.style.height = `${height}px`;
    box.style.left = `${bounds.left - outer.left + hit.centerX * scale - width / 2}px`;
    box.style.top = `${bounds.top - outer.top + hit.centerY * scale - height / 2}px`;
    box.style.transform = `rotate(${hit.rotation}deg)`;
  }, []);

  // Render loop
  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const videoElement = videoRef.current;
    if (videoElement && videoElement.videoWidth && videoElement.videoHeight) {
      canvas.width = videoElement.videoWidth;
      canvas.height = videoElement.videoHeight;

      const previewCaptions = dragPosition
        ? captions.map((caption) => {
          const affected = positionScope === "selected"
            ? caption.cueId === selectedCueId
            : !caption.hasPositionOverride;
          return affected
            ? {
              ...caption,
              style: { ...captionStyle, ...caption.style, placement: dragPosition },
            }
            : caption;
        })
        : captions;
      const hits: Hit[] = [];
      const result = paintFrame(
        ctx,
        videoElement,
        canvas.width,
        canvas.height,
        videoElement.currentTime,
        previewCaptions,
        {
          ...captionStyle,
          placement: dragPosition ?? captionPosition,
        },
        videoElement.videoWidth,
        videoElement.videoHeight,
        {
          reducedMotion: reducedMotionPreview, motion: effects?.motion, grade: effects?.grade,
          design: effects?.design ? applyStageEdit(effects.design, preview) : undefined, zooms: effects?.zooms, person: personRef.current ?? undefined, presenter: presenterRef.current ?? undefined, cover: coverRef.current ?? undefined, hits,
          durationSec: Number.isFinite(videoElement.duration) ? videoElement.duration : 0,
          settled: videoElement.paused,
        },
      );
      hitsRef.current = hits;
      placePickBox(canvas);
      if (effects?.design?.sound) {
        soundRef.current ??= createSoundPlayer();
        soundRef.current.tick(videoElement.currentTime, !videoElement.paused, effects.sounds);
      }
      const warning = result.captionPlacement?.outsideSafeZone
        ? `Caption extends outside the ${result.captionPlacement.safeZone.label}.`
        : null;
      if (warning !== safeZoneWarningRef.current) {
        safeZoneWarningRef.current = warning;
        setSafeZoneWarning(warning);
      }
      updateCenteredAxes(
        dragPositionRef.current && result.captionPlacement
          ? centeredGuideAxes(result.captionPlacement, {
            width: canvas.width,
            height: canvas.height,
          })
          : { horizontal: false, vertical: false },
      );

      if (showSafeZone) {
        paintSafeZone(ctx, canvas.width, canvas.height);
      }
    } else {
      ctx.fillStyle = "black";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      // Nothing is drawn, so nothing can be picked.
      hitsRef.current = [];
      placePickBox(canvas);
    }
  }, [videoRef, captions, captionStyle, captionPosition, dragPosition, positionScope, selectedCueId, showSafeZone, reducedMotionPreview, effects, updateCenteredAxes, preview, placePickBox]);

  useEffect(() => {
    let animId: number;
    const loop = () => {
      draw();
      animId = requestAnimationFrame(loop);
    };
    animId = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(animId);
  }, [draw]);

  // Pointer movement is preview-only; pointer-up commits one history entry.
  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    // The right button opens the menu; it never picks up or moves anything.
    if (e.button === 2) return;
    if (!sourceUnavailable && onDesignEdit) {
      const point = toCanvas(e.clientX, e.clientY);
      const hit = point && hitAt(hitsRef.current, point.x, point.y);
      if (hit) {
        e.currentTarget.focus();
        e.currentTarget.setPointerCapture(e.pointerId);
        pick({ kind: hit.kind, id: hit.id, cueId: hit.cueId });
        pressRef.current = { x: e.clientX, y: e.clientY, moving: false };
        startGesture("move", e.pointerId, hit, point.x, point.y);
        return;
      }
      if (pickedRef.current) pick(null);
    }
    if (sourceUnavailable || captionStyle.lay !== "over") return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.focus();
    canvas.setPointerCapture(e.pointerId);
    syncCenterGuideGeometry();
    updateCenteredAxes({ horizontal: false, vertical: false });
    pressRef.current = { x: e.clientX, y: e.clientY, moving: false };
  };

  const openMenu = (event: React.MouseEvent) => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    const point = toCanvas(event.clientX, event.clientY);
    if (!depthOf || sourceUnavailable || !video?.videoWidth || !canvas || !point) return;
    event.preventDefault();
    const hit = hitAt(hitsRef.current.filter((item) => item.kind !== "badge"), point.x, point.y);
    const now = video.currentTime;
    // A caption that is behind someone cannot be clicked, so anywhere on the video finds it. The top layer comes first.
    const shown = captions.filter((caption) => now >= caption.s && now < caption.e && caption.cueId);
    const caption = shown.find((item) => item.cueId === selectedCueId) ?? shown.at(-1);
    const key = hit?.cueId ? (hit.kind === "title" ? titleKey(hit.cueId) : hit.cueId) : caption?.cueId ?? null;
    setMenu({ x: event.clientX, y: event.clientY, key, point: { x: point.x / canvas.width, y: point.y / canvas.height } });
  };

  /** True once the press has travelled far enough to be a drag. */
  const dragging = (clientX: number, clientY: number) => {
    const press = pressRef.current;
    if (!press) return true;
    if (!press.moving && Math.hypot(clientX - press.x, clientY - press.y) >= DRAG_START_PX) press.moving = true;
    return press.moving;
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLElement>) => {
    if (gestureRef.current) { if (dragging(e.clientX, e.clientY)) moveGesture(e.clientX, e.clientY); return; }
    if (pressRef.current && captionStyle.lay === "over" && dragging(e.clientX, e.clientY)) {
      updatePosition(e.clientX, e.clientY);
    }
  };

  const handlePointerUp = (event: React.PointerEvent<HTMLElement>) => {
    if (gestureRef.current) { pressRef.current = null; endGesture(event); return; }
    const pressed = pressRef.current;
    pressRef.current = null;
    const finalPosition = dragPositionRef.current;
    if (!finalPosition) {
      if (pressed) event.currentTarget.releasePointerCapture?.(event.pointerId);
      return;
    }
    event.currentTarget.releasePointerCapture?.(event.pointerId);
    dragPositionRef.current = null;
    setDragPosition(null);
    updateCenteredAxes({ horizontal: false, vertical: false });
    onPositionCommit?.(finalPosition);
  };

  const toCanvas = (clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    return { x: ((clientX - rect.left) / rect.width) * canvas.width, y: ((clientY - rect.top) / rect.height) * canvas.height };
  };

  /** The rule's own size and tilt, or the usual ones. */
  const ruleOf = (id: string) => effects?.design?.rules.find((rule) => rule.id === id);

  const startGesture = (mode: Gesture["mode"], pointerId: number, hit: Hit, x: number, y: number) => {
    const rule = hit.kind === "rule" ? ruleOf(hit.id) : undefined;
    gestureRef.current = {
      mode, pointerId, hit, startX: x, startY: y, startSize: rule?.style.size ?? 1, startRotation: rule?.style.rotation ?? 0,
      startDistance: Math.max(1, Math.hypot(x - hit.centerX, y - hit.centerY)), startAngle: angleOf(hit.centerX, hit.centerY, x, y),
      startCenterX: hit.centerX, startCenterY: hit.centerY,
    };
  };

  const moveGesture = (clientX: number, clientY: number) => {
    const gesture = gestureRef.current;
    const canvas = canvasRef.current;
    const point = toCanvas(clientX, clientY);
    if (!gesture || !canvas || !point) return;
    const { hit } = gesture;
    const cx = (gesture.startCenterX + point.x - gesture.startX) / canvas.width;
    const cy = (gesture.startCenterY + point.y - gesture.startY) / canvas.height;
    if (hit.kind === "badge") { showPreview({ kind: "badge", id: hit.id, corner: nearestCorner(cx * canvas.width, cy * canvas.height, canvas.width, canvas.height) }); return; }
    if (hit.kind === "title") { showPreview({ kind: "title", id: hit.id, y: cy }); return; }
    if (gesture.mode === "move") showPreview({ kind: "rule", id: hit.id, patch: { x: cx, y: cy } });
    else if (gesture.mode === "size") {
      const ratio = Math.hypot(point.x - hit.centerX, point.y - hit.centerY) / gesture.startDistance;
      showPreview({ kind: "rule", id: hit.id, patch: { scale: ratio, ...(hit.fit !== undefined && hit.fit < 1 ? { fit: hit.fit } : {}) } });
    } else {
      const turned = gesture.startRotation + angleOf(hit.centerX, hit.centerY, point.x, point.y) - gesture.startAngle;
      // Snaps back to straight near zero, so level text is easy to get.
      showPreview({ kind: "rule", id: hit.id, patch: { rotation: Math.abs(turned) < 4 ? 0 : turned } });
    }
  };

  const endGesture = (event: React.PointerEvent<HTMLElement>) => {
    const edit = previewRef.current;
    event.currentTarget.releasePointerCapture?.(event.pointerId);
    gestureRef.current = null;
    if (edit) onDesignEdit?.(edit);
    // Keeps showing the move until the saved design arrives with it.
    requestAnimationFrame(() => showPreview(null));
  };

  const cancelGesture = () => {
    pressRef.current = null;
    gestureRef.current = null;
    showPreview(null);
  };

  const handleGrab = (mode: "size" | "turn", event: React.PointerEvent<HTMLElement>) => {
    const chosen = pickedRef.current;
    const hit = chosen && hitsRef.current.find((item) => item.kind === chosen.kind && item.id === chosen.id);
    const point = toCanvas(event.clientX, event.clientY);
    if (!hit || !point) return;
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    startGesture(mode, event.pointerId, hit, point.x, point.y);
  };

  /** Arrow keys nudge the picked piece; Shift moves further. */
  const nudge = (event: React.KeyboardEvent) => {
    const chosen = pickedRef.current;
    const canvas = canvasRef.current;
    if (!chosen || !canvas || !onDesignEdit) return false;
    const hit = hitsRef.current.find((item) => item.kind === chosen.kind && item.id === chosen.id);
    const step = event.shiftKey ? 0.05 : 0.01;
    const moves: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    const move = moves[event.key];
    if (!move || !hit) return false;
    event.preventDefault();
    const x = hit.centerX / canvas.width + move[0];
    const y = hit.centerY / canvas.height + move[1];
    if (chosen.kind === "rule") onDesignEdit({ kind: "rule", id: chosen.id, patch: { x, y } });
    else if (chosen.kind === "title") onDesignEdit({ kind: "title", id: chosen.id, y });
    else onDesignEdit({ kind: "badge", id: chosen.id, corner: nearestCorner(x * canvas.width, y * canvas.height, canvas.width, canvas.height) });
    return true;
  };

  const cancelPositionDrag = () => {
    pressRef.current = null;
    dragPositionRef.current = null;
    setDragPosition(null);
    updateCenteredAxes({ horizontal: false, vertical: false });
  };

  const updatePosition = (clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const next = {
      ...captionPosition,
      x: Math.min(1, Math.max(0, (clientX - rect.left) / rect.width)),
      y: Math.min(1, Math.max(0, (clientY - rect.top) / rect.height)),
    };
    dragPositionRef.current = next;
    setDragPosition(next);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(false);
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      const f = e.dataTransfer.files[0];
      if (f.type.startsWith("video/")) {
        onFileSelect?.(f);
      }
    }
  };

  return (
    <div
      className={`cd-video-stage ${isDragOver ? "cd-stage-dragover" : ""}`}
      onDragOver={(e) => {
        e.preventDefault();
        setIsDragOver(true);
      }}
      onDragLeave={() => setIsDragOver(false)}
      onDrop={handleDrop}
    >
      <div ref={canvasContainerRef} className="cd-canvas-container">
        <canvas
          ref={canvasRef}
          width={540}
          height={960}
          className="cd-video-canvas"
          tabIndex={!sourceUnavailable && captionStyle.lay === "over" ? 0 : -1}
          aria-label={sourceUnavailable?"Reconnect a local video to preview frames.":"Caption preview. Drag to position the caption."}
          data-caption-drag={
            !sourceUnavailable && captionStyle.lay === "over" ? "enabled" : "disabled"
          }
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={() => { cancelGesture(); cancelPositionDrag(); }}
          onContextMenu={openMenu}
          onKeyDown={(event) => {
            if (nudge(event)) return;
            if (event.key === "Escape" && (gestureRef.current || pickedRef.current)) {
              event.preventDefault();
              if (gestureRef.current) cancelGesture(); else pick(null);
              return;
            }
            if (event.key === "Escape" && dragPositionRef.current) {
              event.preventDefault();
              cancelPositionDrag();
            }
          }}
          title={
            captionStyle.lay === "over"
              ? "Drag to move captions"
              : undefined
          }
        />
        <div ref={pickBoxRef} className="cd-stage-pick" data-visible="false" data-kind={picked?.kind} aria-hidden="true"
          onPointerMove={handlePointerMove} onPointerUp={handlePointerUp} onPointerCancel={cancelGesture}>
          {picked?.kind === "rule" && <>
            <span className="cd-stage-pick-handle" data-handle="size" title="Drag to resize" onPointerDown={(event) => handleGrab("size", event)} onPointerMove={handlePointerMove} onPointerUp={handlePointerUp} />
            <span className="cd-stage-pick-handle" data-handle="turn" title="Drag to turn" onPointerDown={(event) => handleGrab("turn", event)} onPointerMove={handlePointerMove} onPointerUp={handlePointerUp} />
          </>}
        </div>
        {picked && (
          <output className="cd-position-live" aria-live="polite">
            {picked.kind === "rule" ? "Drag to move. Corner: resize. Top dot: turn." : picked.kind === "title" ? "Drag up or down to move the title." : "Drag to a corner to move the badge."} Esc to finish.
          </output>
        )}
        <div
          ref={centerGuidesRef}
          className="cd-center-guides"
          aria-hidden="true"
          data-visible={dragPosition !== null}
          data-horizontal-centered={centeredAxes.horizontal}
          data-vertical-centered={centeredAxes.vertical}
        >
          <span className="cd-center-guide cd-center-guide-vertical" />
          <span className="cd-center-guide cd-center-guide-horizontal" />
        </div>
        {dragPosition && !picked && (
          <output className="cd-position-live" aria-live="polite">
            X {Math.round(dragPosition.x * 100)}% · Y {Math.round(dragPosition.y * 100)}%
            {centeredAxes.horizontal && centeredAxes.vertical
              ? " · Centred both axes"
              : centeredAxes.horizontal
                ? " · Centred horizontally"
                : centeredAxes.vertical
                  ? " · Centred vertically"
                  : ""}
          </output>
        )}
        {menu && depthOf && (
          <StageMenu x={menu.x} y={menu.y} depth={menu.key ? depthOf(menu.key) : null} onClose={closeMenu}
            onCover={menu.key && onCoverPick && captionStyle.lay === "over" ? () => {
              const key = menu.key!;
              const { x, y } = menu.point;
              const video = videoRef.current;
              // The frame that was clicked: the model may take a moment to load, and the video may move on.
              const frame = document.createElement("canvas");
              frame.width = video?.videoWidth ?? 0;
              frame.height = video?.videoHeight ?? 0;
              if (video) frame.getContext("2d")?.drawImage(video, 0, 0);
              onCoverPick(key, { x, y, hand: true });
              // Without this it still hides the caption, but also once the picture has gone.
              coverAt(frame, { x, y }).then((cover) => { if (cover.size !== undefined) coverLookRef.current?.(key, cover); }, () => undefined);
            } : undefined}
            onPresenter={onPresenterPick && captionStyle.lay === "over" ? () => onPresenterPick(menu.point) : undefined} />
        )}
        {wantsPresenter && !personFailed && presenterState !== "ready" && (
          <p className="cd-safe-zone-warning" role="status">
            {presenterState === "loading" ? "Finding the presenter…" : "Could not tell the presenter apart from people in added pictures. Reload the page to try again."}
          </p>
        )}
        {personFailed && needsPerson && (
          <p className="cd-safe-zone-warning" role="status">
            The behind-the-person effect could not load. Reload the page to try again.
          </p>
        )}
        {safeZoneWarning && (
          <p className="cd-safe-zone-warning" role="status">
            {safeZoneWarning}
          </p>
        )}

        {stageState !== "ready" && (
          <div className="cd-stage-empty">
            {stageState === "empty" && loadingSavedProgress !== null ? <SavedVideoLoading progress={loadingSavedProgress} /> : <EditorStateMessage state={stageState} detail={stageDetail}>
              {(stageState === "empty" ||
                stageState === "video-unsupported" ||
                stageState === "video-error") && (
                <button
                  type="button"
                  className="cd-select-file-btn"
                  onClick={async () => {
                    const handled = await onChooseFile?.() ?? false;
                    if (!handled) fileInputRef.current?.click();
                  }}
                >
                  {stageState === "empty" ? "Choose Video" : "Choose Another Video"}
                </button>
              )}
            </EditorStateMessage>}
          </div>
        )}
        <input
          ref={fileInputRef}
          type="file"
          accept="video/mp4,video/quicktime,.mp4,.m4v,.mov"
          className="cd-hidden-file-input"
          onChange={(event) => {
            if (event.target.files?.[0]) onFileSelect?.(event.target.files[0]);
            event.target.value = "";
          }}
        />
      </div>
    </div>
  );
}
