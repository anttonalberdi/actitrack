const fileInput = document.getElementById("file-input") as HTMLInputElement;
const video = document.getElementById("video") as HTMLVideoElement;
const roiCanvas = document.getElementById("roi-canvas") as HTMLCanvasElement;
const timelineCanvas = document.getElementById("timeline-canvas") as HTMLCanvasElement;
const baselineCanvas = document.getElementById("baseline-canvas") as HTMLCanvasElement;
const videoShell = document.querySelector(".video-shell") as HTMLDivElement;
const darkSensitivityInput = document.getElementById("sensitivity-dark") as HTMLInputElement;
const brightSensitivityInput = document.getElementById("sensitivity-bright") as HTMLInputElement;
const gridInput = document.getElementById("grid-size") as HTMLInputElement;
const timeGridInput = document.getElementById("time-grid") as HTMLInputElement;
const polishButton = document.getElementById("polish") as HTMLButtonElement;
const trackButton = document.getElementById("track") as HTMLButtonElement;
const darkSensitivityValue = document.getElementById("sensitivity-dark-value") as HTMLSpanElement;
const brightSensitivityValue = document.getElementById("sensitivity-bright-value") as HTMLSpanElement;
const gridValue = document.getElementById("grid-size-value") as HTMLSpanElement;
const timeGridValue = document.getElementById("time-grid-value") as HTMLSpanElement;
const polishMaxActiveInput = document.getElementById("polish-max-active") as HTMLInputElement;
const polishMaxBlinkInput = document.getElementById("polish-max-blink") as HTMLInputElement;
const polishAdjRadiusInput = document.getElementById("polish-adj-radius") as HTMLInputElement;
const polishAdjWindowInput = document.getElementById("polish-adj-window") as HTMLInputElement;
const polishMaxActiveValue = document.getElementById("polish-max-active-value") as HTMLSpanElement;
const polishMaxBlinkValue = document.getElementById("polish-max-blink-value") as HTMLSpanElement;
const polishAdjRadiusValue = document.getElementById("polish-adj-radius-value") as HTMLSpanElement;
const polishAdjWindowValue = document.getElementById("polish-adj-window-value") as HTMLSpanElement;
const analyzeButton = document.getElementById("analyze") as HTMLButtonElement;
const stopButton = document.getElementById("stop") as HTMLButtonElement;
const resetButton = document.getElementById("reset") as HTMLButtonElement;
const exportButton = document.getElementById("export-csv") as HTMLButtonElement;
const metricActiveTime = document.getElementById("metric-active-time") as HTMLSpanElement;
const metricActiveTiles = document.getElementById("metric-active-tiles") as HTMLSpanElement;
const metricTrackDistance = document.getElementById("metric-track-distance") as HTMLSpanElement;
const timelineLabel = document.getElementById("timeline-label") as HTMLSpanElement;
const baselineLabel = document.getElementById("baseline-label") as HTMLSpanElement;
const statusEl = document.getElementById("analysis-status") as HTMLParagraphElement;
const roiCoordinates = document.getElementById("roi-coordinates") as HTMLSpanElement;
const roiPersist = document.getElementById("roi-persist") as HTMLInputElement;
const playButton = document.getElementById("play") as HTMLButtonElement;
const pauseButton = document.getElementById("pause") as HTMLButtonElement;
const playbackRateSelect = document.getElementById("playback-rate") as HTMLSelectElement;

const roiCtx = roiCanvas.getContext("2d")!;
const timelineCtx = timelineCanvas.getContext("2d")!;
const baselineCtx = baselineCanvas.getContext("2d")!;

let roi: { x: number; y: number; w: number; h: number } | null = null;
let isSelecting = false;
let selectionStart: { x: number; y: number } | null = null;
let activitySpans: Array<{ start: number; end: number }> = [];
let videoUrl: string | null = null;
let videoName: string | null = null;
let analysisFrames: Array<{ time: number; values: number[]; activeTiles: boolean[] }> = [];
let isSeeking = false;
let isAnalyzing = false;
let lastActiveTiles: boolean[] | null = null;
let lastGridSize = 1;
let cancelAnalysis = false;
let trackPoints: Array<{ r: number; c: number }> = [];
let savedRoi: { x: number; y: number; w: number; h: number } | null = null;
let analysisMeta: {
  grid: number;
  darkThreshold: number;
  brightThreshold: number;
  step: number;
  trimStart: number;
  trimEnd: number;
  baselineStart: number;
  baselineEnd: number;
} | null = null;
let trimStart = 0;
let trimEnd = 0;
let trimDrag: "start" | "end" | "scrub" | null = null;
let baselineStart = 0;
let baselineEnd = 0;
let baselineDrag: "start" | "end" | null = null;

const actitrack = (window as typeof window & {
  actitrack?: {
    saveCsv?: (payload: { content: string; defaultPath?: string }) => Promise<{
      canceled: boolean;
      filePath?: string;
    }>;
  };
}).actitrack;

function formatTime(seconds: number) {
  if (!Number.isFinite(seconds)) return "00:00";
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

function setStatus(message: string) {
  statusEl.textContent = message;
}

function updateRoiCoordinates() {
  if (!roi) {
    roiCoordinates.textContent = "ROI: —";
    return;
  }
  roiCoordinates.textContent = `ROI: x ${Math.round(roi.x)}, y ${Math.round(roi.y)}, w ${Math.round(roi.w)}, h ${Math.round(roi.h)}`;
}

function saveRoiPreference() {
  if (!roi) return;
  if (!video.videoWidth || !video.videoHeight) return;
  const normalized = {
    x: roi.x / video.videoWidth,
    y: roi.y / video.videoHeight,
    w: roi.w / video.videoWidth,
    h: roi.h / video.videoHeight
  };
  localStorage.setItem("actitrack.roi", JSON.stringify(normalized));
}

function loadRoiPreference() {
  const raw = localStorage.getItem("actitrack.roi");
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (
      typeof parsed?.x === "number" &&
      typeof parsed?.y === "number" &&
      typeof parsed?.w === "number" &&
      typeof parsed?.h === "number"
    ) {
      return parsed as { x: number; y: number; w: number; h: number };
    }
  } catch {
    return null;
  }
  return null;
}
function updateTimelineLabel() {
  const total = Math.max(0, trimEnd - trimStart);
  if (!video.duration) {
    timelineLabel.textContent = "00:00 - 00:00 (00:00)";
    baselineLabel.textContent = "00:00 - 00:00 (00:00)";
    return;
  }
  timelineLabel.textContent = `${formatTime(trimStart)} - ${formatTime(trimEnd)} (${formatTime(total)})`;
  const baselineTotal = Math.max(0, baselineEnd - baselineStart);
  baselineLabel.textContent = `${formatTime(baselineStart)} - ${formatTime(baselineEnd)} (${formatTime(baselineTotal)})`;
}

function updateControlValues() {
  darkSensitivityValue.textContent = darkSensitivityInput.value;
  brightSensitivityValue.textContent = brightSensitivityInput.value;
  const grid = Number(gridInput.value);
  gridValue.textContent = `${grid} x ${grid}`;
  timeGridValue.textContent = `${Number(timeGridInput.value).toFixed(0)} s`;
  polishMaxActiveValue.textContent = `${Number(polishMaxActiveInput.value).toFixed(0)} s`;
  polishMaxBlinkValue.textContent = Number(polishMaxBlinkInput.value).toFixed(2);
  polishAdjRadiusValue.textContent = Number(polishAdjRadiusInput.value).toFixed(0);
  polishAdjWindowValue.textContent = Number(polishAdjWindowInput.value).toFixed(0);
}

function resetMetrics() {
  metricActiveTime.textContent = "—";
  metricActiveTiles.textContent = "—";
  metricTrackDistance.textContent = "—";
}

function updateMetricsFromFrames() {
  const framesInRange = analysisFrames.filter(
    (frame) => frame.time >= trimStart && frame.time <= trimEnd
  );
  const totalFrames = framesInRange.length;
  const activeFrames = framesInRange.filter((frame) => frame.activeTiles.some(Boolean)).length;
  const activeRatio = totalFrames > 0 ? activeFrames / totalFrames : 0;
  metricActiveTime.textContent = `${(activeRatio * 100).toFixed(1)}%`;

  const gridSize = analysisMeta?.grid ?? Math.max(1, Number(gridInput.value));
  if (framesInRange.length && gridSize > 0) {
    const everActive = new Array(gridSize * gridSize).fill(false);
    framesInRange.forEach((frame) => {
      frame.activeTiles.forEach((active, index) => {
        if (active) everActive[index] = true;
      });
    });
    const activeTiles = everActive.filter(Boolean).length;
    const tilesRatio = activeTiles / (gridSize * gridSize);
    metricActiveTiles.textContent = `${(tilesRatio * 100).toFixed(1)}%`;
  } else {
    metricActiveTiles.textContent = "—";
  }
}

function resizeCanvases() {
  const rect = video.getBoundingClientRect();
  if (video.videoWidth && video.videoHeight) {
    videoShell.style.aspectRatio = `${video.videoWidth} / ${video.videoHeight}`;
  }
  roiCanvas.width = video.videoWidth || rect.width;
  roiCanvas.height = video.videoHeight || rect.height;
  timelineCanvas.width = timelineCanvas.clientWidth * window.devicePixelRatio;
  timelineCanvas.height = timelineCanvas.clientHeight * window.devicePixelRatio;
  baselineCanvas.width = baselineCanvas.clientWidth * window.devicePixelRatio;
  baselineCanvas.height = baselineCanvas.clientHeight * window.devicePixelRatio;
  drawRoi();
  drawTimeline();
  drawBaselineTimeline();
}

function toCanvasPoint(evt: PointerEvent) {
  const rect = roiCanvas.getBoundingClientRect();
  const scaleX = roiCanvas.width / rect.width;
  const scaleY = roiCanvas.height / rect.height;
  return {
    x: (evt.clientX - rect.left) * scaleX,
    y: (evt.clientY - rect.top) * scaleY
  };
}

function drawRoi() {
  roiCtx.clearRect(0, 0, roiCanvas.width, roiCanvas.height);
  if (!roi) {
    updateRoiCoordinates();
    return;
  }

  roiCtx.strokeStyle = "rgba(13, 115, 119, 0.95)";
  roiCtx.lineWidth = 3;
  roiCtx.setLineDash([12, 8]);
  roiCtx.strokeRect(roi.x, roi.y, roi.w, roi.h);
  roiCtx.setLineDash([]);
  roiCtx.fillStyle = "rgba(13, 115, 119, 0.18)";
  roiCtx.fillRect(roi.x, roi.y, roi.w, roi.h);

  const fallbackGrid = Math.max(1, Number(gridInput.value));
  const grid = isAnalyzing ? lastGridSize : analysisMeta?.grid ?? fallbackGrid;
  const cellW = roi.w / grid;
  const cellH = roi.h / grid;
  roiCtx.strokeStyle = "rgba(20, 20, 20, 0.35)";
  roiCtx.lineWidth = 1;
  for (let i = 1; i < grid; i++) {
    const x = roi.x + cellW * i;
    const y = roi.y + cellH * i;
    roiCtx.beginPath();
    roiCtx.moveTo(x, roi.y);
    roiCtx.lineTo(x, roi.y + roi.h);
    roiCtx.stroke();
    roiCtx.beginPath();
    roiCtx.moveTo(roi.x, y);
    roiCtx.lineTo(roi.x + roi.w, y);
    roiCtx.stroke();
  }

  if (lastActiveTiles && lastActiveTiles.length === grid * grid) {
    roiCtx.fillStyle = "rgba(255, 219, 87, 0.35)";
    for (let r = 0; r < grid; r++) {
      for (let c = 0; c < grid; c++) {
        const idx = r * grid + c;
        if (!lastActiveTiles[idx]) continue;
        const x = roi.x + c * cellW;
        const y = roi.y + r * cellH;
        roiCtx.fillRect(x, y, cellW, cellH);
      }
    }
  }

  if (trackPoints.length && grid > 0) {
    const cellW = roi.w / grid;
    const cellH = roi.h / grid;
    roiCtx.lineWidth = 4;
    for (let i = 1; i < trackPoints.length; i++) {
      const prev = trackPoints[i - 1];
      const curr = trackPoints[i];
      const x1 = roi.x + prev.c * cellW + cellW / 2;
      const y1 = roi.y + prev.r * cellH + cellH / 2;
      const x2 = roi.x + curr.c * cellW + cellW / 2;
      const y2 = roi.y + curr.r * cellH + cellH / 2;
      const t = i / Math.max(1, trackPoints.length - 1);
      const hue = 30 + t * 220;
      roiCtx.strokeStyle = `hsla(${hue}, 85%, 55%, 0.9)`;
      roiCtx.beginPath();
      roiCtx.moveTo(x1, y1);
      roiCtx.lineTo(x2, y2);
      roiCtx.stroke();
    }

    const last = trackPoints[trackPoints.length - 1];
    const endX = roi.x + last.c * cellW + cellW / 2;
    const endY = roi.y + last.r * cellH + cellH / 2;
    roiCtx.fillStyle = "rgba(227, 102, 44, 0.85)";
    roiCtx.beginPath();
    roiCtx.arc(endX, endY, 5, 0, Math.PI * 2);
    roiCtx.fill();
  }
  updateRoiCoordinates();
}

function drawTimeline() {
  const duration = video.duration || 0;
  const width = timelineCanvas.width;
  const height = timelineCanvas.height;

  timelineCtx.clearRect(0, 0, width, height);
  timelineCtx.fillStyle = "rgba(7, 9, 12, 0.9)";
  timelineCtx.fillRect(0, 0, width, height);

  if (duration <= 0) return;

  const dpr = window.devicePixelRatio || 1;
  timelineCtx.save();
  timelineCtx.scale(dpr, dpr);

  const viewWidth = timelineCanvas.clientWidth;
  const viewHeight = timelineCanvas.clientHeight;
  const barHeight = Math.max(24, viewHeight - 8);
  const top = (viewHeight - barHeight) / 2;
  const startX = (trimStart / duration) * viewWidth;
  const endX = (trimEnd / duration) * viewWidth;

  timelineCtx.fillStyle = "rgba(63, 167, 255, 0.22)";
  activitySpans.forEach((span) => {
    const spanStart = Math.max(span.start, trimStart);
    const spanEnd = Math.min(span.end, trimEnd);
    if (spanEnd <= spanStart) return;
    const x = (spanStart / duration) * viewWidth;
    const w = ((spanEnd - spanStart) / duration) * viewWidth;
    timelineCtx.fillRect(x, top, Math.max(2, w), barHeight);
  });

  timelineCtx.fillStyle = "rgba(0, 0, 0, 0.6)";
  timelineCtx.fillRect(0, top, Math.max(0, startX), barHeight);
  timelineCtx.fillRect(Math.min(endX, viewWidth), top, Math.max(0, viewWidth - endX), barHeight);

  timelineCtx.fillStyle = "rgba(28, 36, 48, 0.9)";
  timelineCtx.fillRect(startX, top, Math.max(2, endX - startX), barHeight);

  timelineCtx.strokeStyle = "rgba(63, 167, 255, 0.6)";
  timelineCtx.lineWidth = 2;
  timelineCtx.strokeRect(startX, top, Math.max(2, endX - startX), barHeight);

  timelineCtx.fillStyle = "rgba(63, 167, 255, 0.95)";
  const handleW = 8;
  timelineCtx.fillRect(startX - handleW / 2, top - 6, handleW, barHeight + 12);
  timelineCtx.fillRect(endX - handleW / 2, top - 6, handleW, barHeight + 12);

  const currentX = (video.currentTime / duration) * viewWidth;
  timelineCtx.fillStyle = "#e3662c";
  timelineCtx.fillRect(currentX - 2, top - 10, 4, barHeight + 20);

  const timeLabel = formatTime(video.currentTime);
  timelineCtx.font = "12px \"Space Grotesk\", sans-serif";
  timelineCtx.textAlign = "center";
  timelineCtx.textBaseline = "middle";
  const labelY = top + barHeight / 2;
  const paddingX = 6;
  const paddingY = 4;
  const textWidth = timelineCtx.measureText(timeLabel).width;
  const boxW = textWidth + paddingX * 2;
  const boxH = 16 + paddingY;
  const boxX = Math.min(
    Math.max(currentX - boxW / 2, 2),
    viewWidth - boxW - 2
  );
  const boxY = labelY - boxH / 2;
  timelineCtx.fillStyle = "rgba(0, 0, 0, 0.7)";
  timelineCtx.fillRect(boxX, boxY, boxW, boxH);
  timelineCtx.fillStyle = "#e7e9ee";
  timelineCtx.fillText(timeLabel, boxX + boxW / 2, labelY);

  timelineCtx.restore();
}

function drawBaselineTimeline() {
  const duration = video.duration || 0;
  const width = baselineCanvas.width;
  const height = baselineCanvas.height;

  baselineCtx.clearRect(0, 0, width, height);
  baselineCtx.fillStyle = "rgba(7, 9, 12, 0.9)";
  baselineCtx.fillRect(0, 0, width, height);

  if (duration <= 0) return;

  const dpr = window.devicePixelRatio || 1;
  baselineCtx.save();
  baselineCtx.scale(dpr, dpr);

  const viewWidth = baselineCanvas.clientWidth;
  const viewHeight = baselineCanvas.clientHeight;
  const barHeight = Math.max(22, viewHeight - 8);
  const top = (viewHeight - barHeight) / 2;
  const startX = (baselineStart / duration) * viewWidth;
  const endX = (baselineEnd / duration) * viewWidth;

  baselineCtx.fillStyle = "rgba(0, 0, 0, 0.6)";
  baselineCtx.fillRect(0, top, Math.max(0, startX), barHeight);
  baselineCtx.fillRect(Math.min(endX, viewWidth), top, Math.max(0, viewWidth - endX), barHeight);

  baselineCtx.fillStyle = "rgba(24, 33, 44, 0.9)";
  baselineCtx.fillRect(startX, top, Math.max(2, endX - startX), barHeight);

  baselineCtx.strokeStyle = "rgba(82, 161, 214, 0.7)";
  baselineCtx.lineWidth = 2;
  baselineCtx.strokeRect(startX, top, Math.max(2, endX - startX), barHeight);

  baselineCtx.fillStyle = "rgba(82, 161, 214, 0.95)";
  const handleW = 8;
  baselineCtx.fillRect(startX - handleW / 2, top - 5, handleW, barHeight + 10);
  baselineCtx.fillRect(endX - handleW / 2, top - 5, handleW, barHeight + 10);

  baselineCtx.restore();
}

function normalizeRoi(rect: { x: number; y: number; w: number; h: number }) {
  const x = rect.w < 0 ? rect.x + rect.w : rect.x;
  const y = rect.h < 0 ? rect.y + rect.h : rect.y;
  const w = Math.abs(rect.w);
  const h = Math.abs(rect.h);
  return { x, y, w, h };
}

roiCanvas.addEventListener("pointerdown", (evt) => {
  if (!video.src) return;
  isSelecting = true;
  roiCanvas.setPointerCapture(evt.pointerId);
  const point = toCanvasPoint(evt);
  selectionStart = point;
  roi = { x: point.x, y: point.y, w: 0, h: 0 };
  drawRoi();
});

roiCanvas.addEventListener("pointermove", (evt) => {
  if (!isSelecting || !selectionStart) return;
  const point = toCanvasPoint(evt);
  roi = normalizeRoi({
    x: selectionStart.x,
    y: selectionStart.y,
    w: point.x - selectionStart.x,
    h: point.y - selectionStart.y
  });
  drawRoi();
});

roiCanvas.addEventListener("pointerup", (evt) => {
  if (!isSelecting) return;
  isSelecting = false;
  roiCanvas.releasePointerCapture(evt.pointerId);
  selectionStart = null;
  if (roiPersist.checked) {
    saveRoiPreference();
  }
  drawRoi();
});

fileInput.addEventListener("change", () => {
  const file = fileInput.files?.[0];
  if (!file) return;
  if (videoUrl) {
    URL.revokeObjectURL(videoUrl);
  }
  videoUrl = URL.createObjectURL(file);
  videoName = file.name;
  video.src = videoUrl;
  video.load();
  analyzeButton.disabled = false;
  resetButton.disabled = false;
  activitySpans = [];
  analysisFrames = [];
  analysisMeta = null;
  lastActiveTiles = null;
  trackPoints = [];
  resetMetrics();
  polishButton.disabled = true;
  trackButton.disabled = true;
  exportButton.disabled = true;
  setStatus("Video loaded. Select a region of interest.");
  updateControlValues();
  updateRoiCoordinates();
});

video.addEventListener("loadedmetadata", () => {
  resizeCanvases();
  trimStart = 0;
  trimEnd = video.duration || 0;
  baselineStart = 0;
  baselineEnd = Math.min(20, video.duration || 0);
  savedRoi = loadRoiPreference();
  if (savedRoi && roiPersist.checked) {
    roi = {
      x: savedRoi.x * video.videoWidth,
      y: savedRoi.y * video.videoHeight,
      w: savedRoi.w * video.videoWidth,
      h: savedRoi.h * video.videoHeight
    };
    drawRoi();
  } else if (video.videoWidth && video.videoHeight) {
    roi = {
      x: 0,
      y: 0,
      w: video.videoWidth,
      h: video.videoHeight
    };
    drawRoi();
  }
  updateControlValues();
  updateTimelineLabel();
  drawTimeline();
  drawBaselineTimeline();
});

video.addEventListener("timeupdate", () => {
  drawTimeline();
  if (!isAnalyzing) {
    updatePlaybackHighlights(video.currentTime);
  }
});

function timelineToTime(clientX: number) {
  const rect = timelineCanvas.getBoundingClientRect();
  const percent = Math.min(Math.max((clientX - rect.left) / rect.width, 0), 1);
  return percent * (video.duration || 0);
}

function baselineToTime(clientX: number) {
  const rect = baselineCanvas.getBoundingClientRect();
  const percent = Math.min(Math.max((clientX - rect.left) / rect.width, 0), 1);
  return percent * (video.duration || 0);
}

timelineCanvas.addEventListener("pointerdown", (evt) => {
  if (!video.duration) return;
  timelineCanvas.setPointerCapture(evt.pointerId);
  const rect = timelineCanvas.getBoundingClientRect();
  const viewWidth = rect.width;
  const handleW = 8;
  const duration = video.duration;
  const startX = (trimStart / duration) * viewWidth;
  const endX = (trimEnd / duration) * viewWidth;
  if (Math.abs(evt.clientX - (rect.left + startX)) <= handleW * 1.5) {
    trimDrag = "start";
  } else if (Math.abs(evt.clientX - (rect.left + endX)) <= handleW * 1.5) {
    trimDrag = "end";
  } else {
    trimDrag = "scrub";
  }
  const time = timelineToTime(evt.clientX);
  if (trimDrag === "scrub") {
    isSeeking = true;
    video.currentTime = time;
    if (!isAnalyzing) updatePlaybackHighlights(time);
  } else {
    updateTrimForDrag(time);
  }
});

timelineCanvas.addEventListener("pointermove", (evt) => {
  if (!trimDrag) return;
  const time = timelineToTime(evt.clientX);
  if (trimDrag === "scrub") {
    if (!isSeeking) return;
    video.currentTime = time;
    if (!isAnalyzing) updatePlaybackHighlights(time);
  } else {
    updateTrimForDrag(time);
  }
});

timelineCanvas.addEventListener("pointerup", (evt) => {
  timelineCanvas.releasePointerCapture(evt.pointerId);
  const time = timelineToTime(evt.clientX);
  if (trimDrag === "scrub") {
    isSeeking = false;
    video.currentTime = time;
    if (!isAnalyzing) updatePlaybackHighlights(time);
  } else if (trimDrag) {
    updateTrimForDrag(time);
  }
  trimDrag = null;
});

baselineCanvas.addEventListener("pointerdown", (evt) => {
  if (!video.duration) return;
  baselineCanvas.setPointerCapture(evt.pointerId);
  const rect = baselineCanvas.getBoundingClientRect();
  const viewWidth = rect.width;
  const handleW = 8;
  const duration = video.duration;
  const startX = (baselineStart / duration) * viewWidth;
  const endX = (baselineEnd / duration) * viewWidth;
  const distStart = Math.abs(evt.clientX - (rect.left + startX));
  const distEnd = Math.abs(evt.clientX - (rect.left + endX));
  if (distStart <= handleW * 1.5 || distStart < distEnd) {
    baselineDrag = "start";
  } else {
    baselineDrag = "end";
  }
  const time = baselineToTime(evt.clientX);
  updateBaselineForDrag(time);
});

baselineCanvas.addEventListener("pointermove", (evt) => {
  if (!baselineDrag) return;
  const time = baselineToTime(evt.clientX);
  updateBaselineForDrag(time);
});

baselineCanvas.addEventListener("pointerup", (evt) => {
  if (!baselineDrag) return;
  baselineCanvas.releasePointerCapture(evt.pointerId);
  const time = baselineToTime(evt.clientX);
  updateBaselineForDrag(time);
  baselineDrag = null;
});

function updateTrimForDrag(time: number) {
  const duration = video.duration || 0;
  const minGap = 0.1;
  if (trimDrag === "start") {
    trimStart = Math.min(Math.max(0, time), Math.max(0, trimEnd - minGap));
  } else if (trimDrag === "end") {
    trimEnd = Math.max(Math.min(duration, time), Math.min(duration, trimStart + minGap));
  }
  if (analysisMeta && (trimStart !== analysisMeta.trimStart || trimEnd !== analysisMeta.trimEnd)) {
    exportButton.disabled = true;
  }
  drawTimeline();
  updateTimelineLabel();
  if (analysisFrames.length) {
    updateMetricsFromFrames();
  }
}

function updateBaselineForDrag(time: number) {
  const duration = video.duration || 0;
  const minGap = 0.1;
  if (baselineDrag === "start") {
    baselineStart = Math.min(Math.max(0, time), Math.max(0, baselineEnd - minGap));
  } else if (baselineDrag === "end") {
    baselineEnd = Math.max(Math.min(duration, time), Math.min(duration, baselineStart + minGap));
  }
  if (analysisMeta && (baselineStart !== analysisMeta.baselineStart || baselineEnd !== analysisMeta.baselineEnd)) {
    exportButton.disabled = true;
  }
  drawBaselineTimeline();
  updateTimelineLabel();
}

function applyPolish(
  frames: Array<{ time: number; values: number[]; activeTiles: boolean[] }>,
  grid: number,
  maxPersistSeconds: number,
  maxBlinkRate: number,
  adjRadius: number,
  adjWindow: number
) {
  if (frames.length < 2) return;
  const frameCount = frames.length;
  const tileCount = grid * grid;
  const stepSeconds = analysisMeta?.step ?? 1;
  const maxPersistFrames = Math.max(1, Math.round(maxPersistSeconds / stepSeconds));

  for (let tile = 0; tile < tileCount; tile++) {
    let activeCount = 0;
    let transitions = 0;
    let maxRun = 0;
    let currentRun = 0;
    let prev = frames[0].activeTiles[tile] ?? false;
    if (prev) {
      activeCount += 1;
      currentRun = 1;
      maxRun = 1;
    }
    for (let i = 1; i < frameCount; i++) {
      const current = frames[i].activeTiles[tile] ?? false;
      if (current) {
        activeCount += 1;
        currentRun += 1;
        if (currentRun > maxRun) maxRun = currentRun;
      } else {
        currentRun = 0;
      }
      if (current !== prev) transitions += 1;
      prev = current;
    }
    const blinkRate = transitions / frameCount;
    if (maxRun >= maxPersistFrames || blinkRate >= maxBlinkRate) {
      for (let i = 0; i < frameCount; i++) {
        frames[i].activeTiles[tile] = false;
      }
      continue;
    }
  }

  if (adjRadius <= 0 && adjWindow <= 0) return;
  const polished = frames.map((frame) => ({
    time: frame.time,
    values: frame.values,
    activeTiles: [...frame.activeTiles]
  }));

  for (let f = 0; f < frameCount; f++) {
    for (let tile = 0; tile < tileCount; tile++) {
      if (!frames[f].activeTiles[tile]) continue;
      let hasNeighbor = false;
      for (let dt = -adjWindow; dt <= adjWindow && !hasNeighbor; dt++) {
        const fi = f + dt;
        if (fi < 0 || fi >= frameCount) continue;
        const row = Math.floor(tile / grid);
        const col = tile % grid;
        for (let r = Math.max(0, row - adjRadius); r <= Math.min(grid - 1, row + adjRadius); r++) {
          for (let c = Math.max(0, col - adjRadius); c <= Math.min(grid - 1, col + adjRadius); c++) {
            const idx = r * grid + c;
            if (idx === tile) continue;
            if (frames[fi].activeTiles[idx]) {
              hasNeighbor = true;
              break;
            }
          }
          if (hasNeighbor) break;
        }
      }
      if (!hasNeighbor) {
        polished[f].activeTiles[tile] = false;
      }
    }
  }

  for (let f = 0; f < frameCount; f++) {
    frames[f].activeTiles = polished[f].activeTiles;
  }
}

function rebuildActivitySpans() {
  activitySpans = [];
  let current: { start: number; end: number } | null = null;
  analysisFrames.forEach((frame) => {
    const hasActivity = frame.activeTiles.some(Boolean);
    if (hasActivity) {
      if (!current) {
        current = { start: frame.time, end: frame.time };
      } else {
        current.end = frame.time;
      }
    } else if (current) {
      activitySpans.push(current);
      current = null;
    }
  });
  if (current) {
    activitySpans.push(current);
  }
}

function applyPolishResults() {
  if (!analysisFrames.length || !analysisMeta) {
    setStatus("Run analysis before polishing.");
    return;
  }
  setStatus("Polishing detections...");
  const maxPersistSeconds = Number(polishMaxActiveInput.value);
  const maxBlinkRate = Number(polishMaxBlinkInput.value);
  const adjRadius = Number(polishAdjRadiusInput.value);
  const adjWindow = Number(polishAdjWindowInput.value);
  applyPolish(analysisFrames, analysisMeta.grid, maxPersistSeconds, maxBlinkRate, adjRadius, adjWindow);
  rebuildActivitySpans();
  drawTimeline();
  updatePlaybackHighlights(video.currentTime);
  updateMetricsFromFrames();
  setStatus(activitySpans.length ? "Polished results ready." : "No activity after polishing.");
}

function buildTrack() {
  if (!analysisFrames.length || !analysisMeta) {
    setStatus("Run analysis before tracking.");
    return;
  }
  const grid = analysisMeta.grid;
  const points: Array<{ r: number; c: number }> = [];

  analysisFrames.forEach((frame) => {
    const active: Array<{ r: number; c: number }> = [];
    frame.activeTiles.forEach((on, i) => {
      if (!on) return;
      active.push({ r: Math.floor(i / grid), c: i % grid });
    });
    if (!active.length) return;

    if (!points.length) {
      points.push(active[0]);
      return;
    }
    const prev = points[points.length - 1];
    let best = active[0];
    let bestDist = Infinity;
    for (const tile of active) {
      const dist = Math.hypot(tile.r - prev.r, tile.c - prev.c);
      if (dist < bestDist) {
        best = tile;
        bestDist = dist;
      }
    }
    points.push(best);
  });

  if (points.length < 2) {
    metricTrackDistance.textContent = "0.0 tiles";
    setStatus("Track computed. No movement detected.");
    return;
  }

  let distance = 0;
  for (let i = 1; i < points.length; i++) {
    distance += Math.hypot(points[i].r - points[i - 1].r, points[i].c - points[i - 1].c);
  }
  metricTrackDistance.textContent = `${distance.toFixed(1)} tiles`;
  trackPoints = points;
  drawRoi();
  setStatus("Track computed.");
}

function updatePlaybackHighlights(currentTime: number) {
  if (!analysisFrames.length || !analysisMeta) return;
  const index = findClosestFrameIndex(currentTime);
  const frame = analysisFrames[index];
  if (!frame) return;
  lastActiveTiles = frame.activeTiles;
  lastGridSize = analysisMeta.grid;
  drawRoi();
}

function findClosestFrameIndex(time: number) {
  let low = 0;
  let high = analysisFrames.length - 1;
  while (low <= high) {
    const mid = Math.floor((low + high) / 2);
    const midTime = analysisFrames[mid].time;
    if (midTime === time) return mid;
    if (midTime < time) {
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }
  if (low >= analysisFrames.length) return analysisFrames.length - 1;
  if (low === 0) return 0;
  const before = analysisFrames[low - 1];
  const after = analysisFrames[low];
  return time - before.time <= after.time - time ? low - 1 : low;
}

window.addEventListener("resize", () => {
  resizeCanvases();
});

async function seekTo(time: number) {
  return new Promise<void>((resolve) => {
    const handler = () => {
      video.removeEventListener("seeked", handler);
      resolve();
    };
    video.addEventListener("seeked", handler);
    video.currentTime = time;
  });
}

function mapSensitivity(value: string) {
  const raw = Number(value);
  const min = 0.5;
  const max = 6;
  return min + ((100 - raw) / 99) * (max - min);
}

function gridLuma(data: Uint8ClampedArray, width: number, height: number, grid: number) {
  const sums = Array.from({ length: grid * grid }, () => 0);
  const counts = Array.from({ length: grid * grid }, () => 0);
  const safeWidth = Math.max(1, Math.floor(width));
  const safeHeight = Math.max(1, Math.floor(height));
  const cellW = safeWidth / grid;
  const cellH = safeHeight / grid;

  for (let y = 0; y < safeHeight; y++) {
    const row = Math.min(grid - 1, Math.floor(y / cellH));
    for (let x = 0; x < safeWidth; x++) {
      const col = Math.min(grid - 1, Math.floor(x / cellW));
      const idx = (y * safeWidth + x) * 4;
      const r = data[idx];
      const g = data[idx + 1];
      const b = data[idx + 2];
      const luma = r * 0.2126 + g * 0.7152 + b * 0.0722;
      const cellIndex = row * grid + col;
      sums[cellIndex] += luma;
      counts[cellIndex] += 1;
    }
  }

  return sums.map((sum, i) => (counts[i] ? sum / counts[i] : 0));
}

async function analyzeVideo() {
  if (!video.src) return;
  if (!roi) {
    setStatus("Select a region of interest before analyzing.");
    return;
  }
  if (roi.w < 2 || roi.h < 2) {
    setStatus("ROI is too small. Drag a larger selection.");
    return;
  }
  if (trimEnd - trimStart <= 0.1) {
    setStatus("Trim range is too small. Adjust the timeline handles.");
    return;
  }

  analyzeButton.disabled = true;
  stopButton.disabled = false;
  video.pause();
  isAnalyzing = true;
  cancelAnalysis = false;
  lastActiveTiles = null;
  lastGridSize = Math.max(1, Number(gridInput.value));
  analysisMeta = null;
  resetMetrics();

  const clamp = (value: number, min: number, max: number) =>
    Math.min(Math.max(value, min), max);
  const roiInt = {
    x: clamp(Math.floor(roi.x), 0, Math.max(0, video.videoWidth - 1)),
    y: clamp(Math.floor(roi.y), 0, Math.max(0, video.videoHeight - 1)),
    w: Math.max(1, Math.floor(roi.w)),
    h: Math.max(1, Math.floor(roi.h))
  };
  roiInt.w = Math.min(roiInt.w, Math.max(1, video.videoWidth - roiInt.x));
  roiInt.h = Math.min(roiInt.h, Math.max(1, video.videoHeight - roiInt.y));

  const offscreen = document.createElement("canvas");
  offscreen.width = roiInt.w;
  offscreen.height = roiInt.h;
  const offCtx = offscreen.getContext("2d", { willReadFrequently: true })!;

  const duration = video.duration;
  const step = Math.max(0.05, Number(timeGridInput.value));
  const darkThreshold = mapSensitivity(darkSensitivityInput.value);
  const brightThreshold = mapSensitivity(brightSensitivityInput.value);
  const grid = Math.max(1, Number(gridInput.value));
  analysisMeta = {
    grid,
    darkThreshold,
    brightThreshold,
    step,
    trimStart,
    trimEnd,
    baselineStart,
    baselineEnd
  };

  const baselineRange = Math.max(0, baselineEnd - baselineStart);
  const baselineSamples = Math.max(1, Math.round(baselineRange / step));
  let baselineMean: number[] | null = null;
  let baselineM2: number[] | null = null;
  let baselineSd: number[] | null = null;
  let baselineCount = 0;
  let currentSpan: { start: number; end: number } | null = null;
  activitySpans = [];
  analysisFrames = [];
  let lastDelta: number | null = null;

  if (baselineEnd - baselineStart <= 0.1) {
    setStatus("Baseline window is too small. Adjust the baseline handles.");
    analyzeButton.disabled = false;
    stopButton.disabled = true;
    isAnalyzing = false;
    return;
  }

  setStatus("Calculating baseline...");
  updateControlValues();

  for (let t = baselineStart; t <= baselineEnd; t += step) {
    if (cancelAnalysis) {
      setStatus("Analysis stopped.");
      break;
    }
    await seekTo(t);

    offCtx.drawImage(
      video,
      roiInt.x,
      roiInt.y,
      roiInt.w,
      roiInt.h,
      0,
      0,
      roiInt.w,
      roiInt.h
    );
    const frame = offCtx.getImageData(0, 0, roiInt.w, roiInt.h);
    const luma = gridLuma(frame.data, frame.width, frame.height, grid);
    if (!baselineMean || !baselineM2) {
      baselineMean = new Array(luma.length).fill(0);
      baselineM2 = new Array(luma.length).fill(0);
    }
    baselineCount += 1;
    for (let i = 0; i < luma.length; i++) {
      const delta = luma[i] - baselineMean[i];
      baselineMean[i] += delta / baselineCount;
      const delta2 = luma[i] - baselineMean[i];
      baselineM2[i] += delta * delta2;
    }
    setStatus(`Calculating baseline... (${baselineCount}/${baselineSamples})`);
    updateControlValues();
  }

  if (cancelAnalysis) {
    analyzeButton.disabled = false;
    stopButton.disabled = true;
    isAnalyzing = false;
    return;
  }

  if (baselineMean && baselineM2) {
    baselineSd = baselineMean.map((_value, index) => {
      if (baselineCount <= 1) return 0;
      return Math.sqrt(baselineM2[index] / (baselineCount - 1));
    });
  }

  setStatus("Baseline ready. Starting analysis...");

  for (let t = trimStart; t <= trimEnd; t += step) {
    if (cancelAnalysis) {
      setStatus("Analysis stopped.");
      break;
    }
    await seekTo(t);

    offCtx.drawImage(
      video,
      roiInt.x,
      roiInt.y,
      roiInt.w,
      roiInt.h,
      0,
      0,
      roiInt.w,
      roiInt.h
    );
    const frame = offCtx.getImageData(0, 0, roiInt.w, roiInt.h);
    const luma = gridLuma(frame.data, frame.width, frame.height, grid);
    let activeTiles = new Array(luma.length).fill(false);

    analysisFrames.push({ time: t, values: luma, activeTiles });

    if (baselineMean && baselineSd) {
      const inBaselineWindow = t >= baselineStart && t <= baselineEnd;
      if (inBaselineWindow) {
        setStatus(`Analyzing... ${formatTime(t)} / ${formatTime(duration)}`);
        updateControlValues();
        continue;
      }
      const sdFloor = 2;
      const minAbsDelta = 2;
      let maxDelta = 0;
      for (let i = 0; i < luma.length; i++) {
        const delta = luma[i] - baselineMean[i];
        const absDelta = Math.abs(delta);
        if (absDelta > maxDelta) maxDelta = absDelta;
        const sd = Math.max(sdFloor, baselineSd[i]);
        if (
          absDelta >= minAbsDelta &&
          (delta <= -darkThreshold * sd || delta >= brightThreshold * sd)
        ) {
          activeTiles[i] = true;
        }
      }
      lastDelta = maxDelta;
      lastActiveTiles = activeTiles;
      lastGridSize = grid;
      drawRoi();
      const hasActivity = activeTiles.some(Boolean);
      if (hasActivity) {
        if (!currentSpan) {
          currentSpan = { start: t, end: t };
        } else {
          currentSpan.end = t;
        }
      } else if (currentSpan) {
        activitySpans.push(currentSpan);
        currentSpan = null;
      }
    }

    setStatus(`Analyzing... ${formatTime(t)} / ${formatTime(duration)}`);
    updateControlValues();
  }

  if (currentSpan) {
    activitySpans.push(currentSpan);
  }

  if (!cancelAnalysis) {
    setStatus(activitySpans.length ? "Activity detected. Review the timeline." : "No activity detected with current sensitivity.");
  }
  analyzeButton.disabled = false;
  stopButton.disabled = true;
  exportButton.disabled = analysisFrames.length === 0;
  polishButton.disabled = analysisFrames.length === 0;
  trackButton.disabled = analysisFrames.length === 0;
  isAnalyzing = false;
  lastActiveTiles = null;
  updateControlValues();
  drawTimeline();
  drawRoi();
  updatePlaybackHighlights(video.currentTime);

  const totalFrames = analysisFrames.length;
  const activeFrames = analysisFrames.filter((frame) => frame.activeTiles.some(Boolean)).length;
  const activeRatio = totalFrames > 0 ? activeFrames / totalFrames : 0;
  metricActiveTime.textContent = `${(activeRatio * 100).toFixed(1)}%`;

  const gridSize = analysisMeta?.grid ?? Math.max(1, Number(gridInput.value));
  if (analysisFrames.length && gridSize > 0) {
    const everActive = new Array(gridSize * gridSize).fill(false);
    analysisFrames.forEach((frame) => {
      frame.activeTiles.forEach((active, index) => {
        if (active) everActive[index] = true;
      });
    });
    const activeTiles = everActive.filter(Boolean).length;
    const tilesRatio = activeTiles / (gridSize * gridSize);
    metricActiveTiles.textContent = `${(tilesRatio * 100).toFixed(1)}%`;
  } else {
    metricActiveTiles.textContent = "—";
  }
}

analyzeButton.addEventListener("click", () => {
  analyzeVideo();
});

stopButton.addEventListener("click", () => {
  if (!isAnalyzing) return;
  cancelAnalysis = true;
});

polishButton.addEventListener("click", () => {
  applyPolishResults();
});

trackButton.addEventListener("click", () => {
  buildTrack();
});

playButton.addEventListener("click", () => {
  video.play();
});

pauseButton.addEventListener("click", () => {
  video.pause();
});

playbackRateSelect.addEventListener("change", () => {
  const rate = Number(playbackRateSelect.value);
  video.playbackRate = Number.isFinite(rate) ? rate : 1;
});

resetButton.addEventListener("click", () => {
  if (!video.src) return;
  roi = null;
  activitySpans = [];
  analysisFrames = [];
  analysisMeta = null;
  lastActiveTiles = null;
  trackPoints = [];
  cancelAnalysis = false;
  isAnalyzing = false;
  drawRoi();
  drawTimeline();
  updatePlaybackHighlights(video.currentTime);
  resetMetrics();
  exportButton.disabled = true;
  polishButton.disabled = true;
  trackButton.disabled = true;
  updateRoiCoordinates();
  setStatus("ROI reset. Draw a new selection to analyze.");
});

roiPersist.addEventListener("change", () => {
  if (roiPersist.checked) {
    saveRoiPreference();
  } else {
    localStorage.removeItem("actitrack.roi");
  }
});

exportButton.addEventListener("click", async () => {
  if (!analysisFrames.length) return;
  if (!actitrack?.saveCsv) {
    setStatus("CSV export is unavailable.");
    return;
  }
  const name = videoName ? videoName.replace(/\.[^/.]+$/, "") : "actitrack";
  const stripUnits = (value: string | null) =>
    (value ?? "").toString().replace(/[^0-9.\-]/g, "");
  const baseName = videoName ? videoName.replace(/\.[^/.]+$/, "") : "unknown";
  const content = [
    "video,active_time_pct,tiles_triggered_pct,track_distance_tiles",
    `"${baseName}",${stripUnits(metricActiveTime.textContent)},${stripUnits(metricActiveTiles.textContent)},${stripUnits(metricTrackDistance.textContent)}`
  ].join("\n");
  const defaultPath = `${name}.csv`;
  try {
    const result = await actitrack.saveCsv({ content, defaultPath });
    if (!result.canceled) {
      setStatus(`CSV saved to ${result.filePath ?? "file"}.`);
    }
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : "Unknown error exporting CSV.";
    setStatus(`CSV export failed. ${message} Restart the app if needed.`);
  }
});

darkSensitivityInput.addEventListener("input", () => {
  updateControlValues();
});

brightSensitivityInput.addEventListener("input", () => {
  updateControlValues();
});

gridInput.addEventListener("input", () => {
  updateControlValues();
  drawRoi();
});

timeGridInput.addEventListener("input", () => {
  updateControlValues();
});

polishMaxActiveInput.addEventListener("input", () => {
  updateControlValues();
});

polishMaxBlinkInput.addEventListener("input", () => {
  updateControlValues();
});

polishAdjRadiusInput.addEventListener("input", () => {
  updateControlValues();
});

polishAdjWindowInput.addEventListener("input", () => {
  updateControlValues();
});

updateControlValues();
