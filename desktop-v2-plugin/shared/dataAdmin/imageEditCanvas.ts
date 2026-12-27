// 纯 canvas 的修图管线：遮罩光栅化 → 擦除/修补 → 旋转/置中/比例/背景合成 → dataUrl。
// 不依赖任何原生模块，插件在渲染进程里即可完成编辑。

export interface Point {
  x: number;
  y: number;
}

/** 归一化坐标（0..1），同一组笔画可以套用到不同尺寸的图片。 */
export interface Stroke {
  mode: 'brush' | 'rect';
  points: Point[];
  size: number;
}

export interface EditOptions {
  background: string;
  transparent: boolean;
  ratio: string;
  customRatio: string;
  size: number;
  rotation: number;
  scale: number;
  center: boolean;
  trim: boolean;
  flipH: boolean;
  flipV: boolean;
  offsetX: number;
  offsetY: number;
  padding: number;
  brightness: number;
  contrast: number;
  saturation: number;
  blur: number;
  grow: number;
  feather: number;
  format: 'image/jpeg' | 'image/png' | 'image/webp';
  quality: number;
}

export const DEFAULT_OPTIONS: EditOptions = {
  background: '#ffffff',
  transparent: false,
  ratio: 'original',
  customRatio: '4:3',
  size: 1280,
  rotation: 0,
  scale: 100,
  center: true,
  trim: false,
  flipH: false,
  flipV: false,
  offsetX: 0,
  offsetY: 0,
  padding: 4,
  brightness: 100,
  contrast: 100,
  saturation: 100,
  blur: 0,
  grow: 1,
  feather: 1,
  format: 'image/jpeg',
  quality: 0.9,
};

export const RATIO_OPTIONS = [
  { value: 'original', label: '原图' },
  { value: '1:1', label: '1:1' },
  { value: '4:3', label: '4:3' },
  { value: '3:4', label: '3:4' },
  { value: '16:9', label: '16:9' },
  { value: '9:16', label: '9:16' },
  { value: '3:2', label: '3:2' },
  { value: '2:3', label: '2:3' },
  { value: 'custom', label: '自订' },
];

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** 目标宽高比 w/h；解析失败就退回原图比例。 */
export function ratioValue(ratio: string, customRatio: string, sourceWidth: number, sourceHeight: number): number {
  const text = ratio === 'custom' ? customRatio : ratio;
  if (text !== 'original') {
    const match = /^(\d+(?:\.\d+)?)\s*[:：]\s*(\d+(?:\.\d+)?)$/.exec(text.trim());
    if (match) {
      const w = Number(match[1]);
      const h = Number(match[2]);
      if (w > 0 && h > 0 && w / h >= 0.05 && w / h <= 20) return w / h;
    }
  }
  return sourceWidth / Math.max(1, sourceHeight);
}

export function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('imageLoadFailed'));
    image.src = src;
  });
}

export function canvasOf(width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  return canvas;
}

function contextOf(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const context = canvas.getContext('2d');
  if (!context) throw new Error('canvasUnsupported');
  return context;
}

export function imageToCanvas(image: HTMLImageElement, width: number, height: number): HTMLCanvasElement {
  const canvas = canvasOf(width, height);
  contextOf(canvas).drawImage(image, 0, 0, width, height);
  return canvas;
}

/** 透明底＋白色笔画；白色（不透明）代表要擦掉/修补的区域。 */
export function makeMask(width: number, height: number, strokes: Stroke[], grow: number, feather: number): HTMLCanvasElement {
  const canvas = canvasOf(width, height);
  const ctx = contextOf(canvas);
  const growPx = (clamp(grow, 0, 20) / 100) * width;
  const featherPx = (clamp(feather, 0, 10) / 100) * width * 0.35;
  if (featherPx >= 0.5) ctx.filter = `blur(${featherPx.toFixed(1)}px)`;
  ctx.fillStyle = '#fff';
  ctx.strokeStyle = '#fff';
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const stroke of strokes) {
    if (stroke.mode === 'rect') {
      if (stroke.points.length < 2) continue;
      const [a, b] = stroke.points;
      const x1 = Math.min(a.x, b.x) * width - growPx;
      const y1 = Math.min(a.y, b.y) * height - growPx;
      const x2 = Math.max(a.x, b.x) * width + growPx;
      const y2 = Math.max(a.y, b.y) * height + growPx;
      ctx.fillRect(x1, y1, Math.max(1, x2 - x1), Math.max(1, y2 - y1));
      continue;
    }
    const lineWidth = Math.max(2, stroke.size * width + growPx * 2);
    ctx.lineWidth = lineWidth;
    const points = stroke.points;
    if (points.length === 1) {
      ctx.beginPath();
      ctx.arc(points[0].x * width, points[0].y * height, lineWidth / 2, 0, Math.PI * 2);
      ctx.fill();
      continue;
    }
    ctx.beginPath();
    ctx.moveTo(points[0].x * width, points[0].y * height);
    for (let i = 1; i < points.length; i += 1) ctx.lineTo(points[i].x * width, points[i].y * height);
    ctx.stroke();
  }
  ctx.filter = 'none';
  return canvas;
}

/** 本机修补服务读灰度遮罩：黑底＋白色笔画，白色（255）代表要修补的区域。 */
export function maskForInpaint(mask: HTMLCanvasElement): string {
  const canvas = canvasOf(mask.width, mask.height);
  const ctx = contextOf(canvas);
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(mask, 0, 0);
  return canvas.toDataURL('image/png');
}

export function hasMaskArea(mask: HTMLCanvasElement): boolean {
  const ctx = contextOf(mask);
  const data = ctx.getImageData(0, 0, mask.width, mask.height).data;
  for (let i = 3; i < data.length; i += 4) {
    if (data[i] > 12) return true;
  }
  return false;
}

/** 不修补时直接把标记区擦成透明，露出后面填的背景色。 */
export function eraseSource(source: HTMLCanvasElement, mask: HTMLCanvasElement): HTMLCanvasElement {
  const canvas = canvasOf(source.width, source.height);
  const ctx = contextOf(canvas);
  ctx.drawImage(source, 0, 0);
  ctx.globalCompositeOperation = 'destination-out';
  ctx.drawImage(mask, 0, 0, canvas.width, canvas.height);
  ctx.globalCompositeOperation = 'source-over';
  return canvas;
}

/** 不连本机模型服务时的快速修补：遮罩区先铺所选背景色，再叠周围颜色的模糊版本。 */
export function localRepair(source: HTMLCanvasElement, mask: HTMLCanvasElement, background: string): HTMLCanvasElement {
  const { width, height } = source;
  const radius = clamp(Math.round(Math.max(width, height) / 70), 4, 48);
  const pad = radius * 2;
  const blurred = canvasOf(width, height);
  const bctx = contextOf(blurred);
  bctx.filter = `blur(${radius}px)`;
  bctx.drawImage(source, -pad, -pad, width + pad * 2, height + pad * 2);
  bctx.filter = 'none';
  bctx.globalCompositeOperation = 'destination-in';
  bctx.drawImage(mask, 0, 0, width, height);

  const out = canvasOf(width, height);
  const ctx = contextOf(out);
  ctx.drawImage(source, 0, 0);
  const tinted = canvasOf(width, height);
  const tctx = contextOf(tinted);
  tctx.fillStyle = background;
  tctx.fillRect(0, 0, width, height);
  tctx.globalCompositeOperation = 'destination-in';
  tctx.drawImage(mask, 0, 0, width, height);
  ctx.drawImage(tinted, 0, 0);
  ctx.globalAlpha = 0.55;
  ctx.drawImage(blurred, 0, 0);
  ctx.globalAlpha = 1;
  return out;
}

/** 依不透明像素取包围盒并裁切；擦掉文字和底色后用来做「置中」。 */
export function trimCanvas(content: HTMLCanvasElement): HTMLCanvasElement {
  const ctx = contextOf(content);
  const { width, height } = content;
  const pixels = ctx.getImageData(0, 0, width, height).data;
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (pixels[(y * width + x) * 4 + 3] <= 12) continue;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  if (maxX < minX || maxY < minY) return content;
  const cropW = maxX - minX + 1;
  const cropH = maxY - minY + 1;
  const out = canvasOf(cropW, cropH);
  contextOf(out).drawImage(content, minX, minY, cropW, cropH, 0, 0, cropW, cropH);
  return out;
}

/** 旋转、缩放、翻转、置中、背景与色彩调整都作用在这张成品画布上。 */
export function compose(content: HTMLCanvasElement, opts: EditOptions): string {
  const source = opts.trim ? trimCanvas(content) : content;
  const sourceRatio = ratioValue(opts.ratio, opts.customRatio, source.width, source.height);
  const longSide = clamp(Math.round(opts.size), 256, 4096);
  let outWidth: number;
  let outHeight: number;
  if (opts.ratio === 'original') {
    outWidth = source.width;
    outHeight = source.height;
  } else if (sourceRatio >= 1) {
    outWidth = longSide;
    outHeight = Math.max(1, Math.round(longSide / sourceRatio));
  } else {
    outHeight = longSide;
    outWidth = Math.max(1, Math.round(longSide * sourceRatio));
  }

  const out = canvasOf(outWidth, outHeight);
  const ctx = contextOf(out);
  const transparent = opts.transparent && opts.format !== 'image/jpeg';
  if (!transparent) {
    ctx.fillStyle = opts.background;
    ctx.fillRect(0, 0, outWidth, outHeight);
  }
  const inset = clamp(opts.padding, 0, 40) / 100;
  const fit =
    Math.min(
      (outWidth * (1 - inset * 2)) / source.width,
      (outHeight * (1 - inset * 2)) / source.height,
    ) * (clamp(opts.scale, 10, 400) / 100);
  const drawW = source.width * fit;
  const drawH = source.height * fit;
  const cx = outWidth / 2 + (opts.center ? 0 : (clamp(opts.offsetX, -100, 100) / 100) * outWidth);
  const cy = outHeight / 2 + (opts.center ? 0 : (clamp(opts.offsetY, -100, 100) / 100) * outHeight);

  const filter = [
    `brightness(${clamp(opts.brightness, 0, 300)}%)`,
    `contrast(${clamp(opts.contrast, 0, 300)}%)`,
    `saturate(${clamp(opts.saturation, 0, 300)}%)`,
    `blur(${clamp(opts.blur, 0, 20)}px)`,
  ].join(' ');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate((clamp(opts.rotation, -360, 360) * Math.PI) / 180);
  ctx.scale(opts.flipH ? -1 : 1, opts.flipV ? -1 : 1);
  ctx.filter = filter;
  ctx.drawImage(source, -drawW / 2, -drawH / 2, drawW, drawH);
  ctx.restore();
  return out.toDataURL(opts.format, clamp(opts.quality, 0.3, 1));
}

/** 一次处理一张图：先把遮罩作用在原图上，再套画面设定。 */
export function processImage(
  source: HTMLCanvasElement,
  opts: EditOptions,
  strokes: Stroke[],
  repair: 'none' | 'local' | 'ai',
  repaired: HTMLImageElement | null,
): string {
  const mask = makeMask(source.width, source.height, strokes, opts.grow, opts.feather);
  let content: HTMLCanvasElement;
  if (repair === 'ai' && repaired) {
    content = imageToCanvas(repaired, source.width, source.height);
  } else if (repair === 'local') {
    content = localRepair(source, mask, opts.background);
  } else if (repair === 'none') {
    content = eraseSource(source, mask);
  } else {
    content = source;
  }
  return compose(content, opts);
}
