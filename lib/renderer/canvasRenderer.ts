export interface RenderCaption {
  s: number; // start in seconds
  e: number; // end in seconds
  t: string; // text
}

export interface RenderStyle {
  lay: "over" | "bar" | "above";
  fs: number; // font size ratio relative to width (e.g. 0.055)
  fc: string; // foreground text color
  sc: string; // stroke outline color
  sw: number; // stroke width ratio relative to font size (e.g. 0.18)
  bold: boolean;
  bar: number; // bar height ratio relative to height (e.g. 0.22)
  pill: boolean;
  yPosition?: number; // normalized Y position 0.08 to 0.95 (default ~0.72)
}

export function wrapText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxW: number
): string[] {
  const lines: string[] = [];
  let cur = "";
  for (const word of text.split(" ")) {
    const candidate = cur ? `${cur} ${word}` : word;
    if (ctx.measureText(candidate).width > maxW && cur) {
      lines.push(cur);
      cur = word;
    } else {
      cur = candidate;
    }
  }
  if (cur) lines.push(cur);
  return lines;
}

export function paintFrame(
  ctx: CanvasRenderingContext2D,
  videoSrc: CanvasImageSource,
  canvasW: number,
  canvasH: number,
  currentTimeSec: number,
  captions: RenderCaption[],
  style: RenderStyle,
  sourceW: number,
  sourceH: number
): void {
  // Clear canvas with true black
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, canvasW, canvasH);

  // Compute layout & scaling
  const barHeight =
    style.lay === "bar" || style.lay === "above" ? canvasH * style.bar : 0;
  const scale = Math.min(
    canvasW / sourceW,
    (canvasH - barHeight) / sourceH
  );
  const dw = sourceW * scale;
  const dh = sourceH * scale;

  const videoY =
    style.lay === "above"
      ? barHeight
      : style.lay === "bar"
      ? 0
      : (canvasH - dh) / 2;

  ctx.drawImage(videoSrc, (canvasW - dw) / 2, videoY, dw, dh);

  // Find active caption
  const activeCaption = captions.find(
    (c) => currentTimeSec >= c.s && currentTimeSec < c.e
  );
  if (!activeCaption || !activeCaption.t) return;

  const fontSizePx = Math.round(canvasW * style.fs);
  ctx.font = `${style.bold ? 700 : 400} ${fontSizePx}px "Noto Sans Sinhala", var(--font-ui), sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  const lines = wrapText(ctx, activeCaption.t, canvasW * 0.9);
  const lineHeight = fontSizePx * 1.35;

  const yNormalized = style.yPosition !== undefined ? style.yPosition : 0.72;
  const centerY =
    style.lay === "bar"
      ? canvasH - barHeight / 2
      : style.lay === "above"
      ? barHeight / 2
      : yNormalized * canvasH;

  const y0 = centerY - (lines.length * lineHeight) / 2;

  // Draw pill background if enabled
  if (style.pill) {
    const maxLineW = Math.max(...lines.map((l) => ctx.measureText(l).width));
    const padX = fontSizePx * 0.45;
    const padY = fontSizePx * 0.25;
    const boxW = maxLineW + padX * 2;
    const boxH = lines.length * lineHeight + padY * 2;
    const boxX = canvasW / 2 - boxW / 2;
    const boxY = y0 - padY;

    ctx.fillStyle = "rgba(0,0,0,0.65)";
    ctx.beginPath();
    if (typeof ctx.roundRect === "function") {
      ctx.roundRect(boxX, boxY, boxW, boxH, fontSizePx * 0.25);
    } else {
      ctx.rect(boxX, boxY, boxW, boxH);
    }
    ctx.fill();
  }

  // Draw text with outline and shadow
  ctx.lineJoin = "round";
  ctx.lineWidth = fontSizePx * style.sw;
  ctx.strokeStyle = style.sc;
  ctx.shadowColor = "rgba(0,0,0,0.55)";
  ctx.shadowBlur = fontSizePx * 0.15;
  ctx.fillStyle = style.fc;

  lines.forEach((line, i) => {
    const y = y0 + lineHeight * i + lineHeight / 2;
    if (style.sw > 0) {
      ctx.strokeText(line, canvasW / 2, y);
    }
    ctx.fillText(line, canvasW / 2, y);
  });

  ctx.shadowBlur = 0;
}

export function paintSafeZone(
  ctx: CanvasRenderingContext2D,
  canvasW: number,
  canvasH: number
): void {
  ctx.save();
  const top = canvasH * 0.08;
  const bot = canvasH * 0.22;
  const right = canvasW * 0.14;
  const left = canvasW * 0.04;

  ctx.strokeStyle = "rgba(255,68,68,0.75)";
  ctx.lineWidth = Math.max(2, canvasW * 0.003);
  ctx.setLineDash([canvasW * 0.015, canvasW * 0.01]);
  ctx.strokeRect(left, top, canvasW - left - right, canvasH - top - bot);
  ctx.setLineDash([]);

  ctx.fillStyle = "rgba(255,68,68,0.12)";
  ctx.fillRect(canvasW - right, top, right, canvasH - top - bot);
  ctx.fillRect(0, canvasH - bot, canvasW, bot);

  ctx.fillStyle = "rgba(255,255,255,0.85)";
  ctx.font = `600 ${Math.round(canvasW * 0.024)}px var(--font-ui), system-ui, sans-serif`;
  ctx.textAlign = "center";
  ctx.fillText("TikTok / Shorts / Reels Safe Area", canvasW / 2, top + canvasW * 0.04);
  ctx.fillText("⚠️ Social Buttons & Caption Area", canvasW / 2, canvasH - bot / 2);
  ctx.restore();
}
