/**
 * TinyBatch — 100% Client-Side Batch Image Compressor, Resizer & Converter
 * Pure ES6 JavaScript using native HTML5 Canvas API and JSZip.
 */

export const SUPPORTED_MIMES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/avif',
  'image/svg+xml',
]);

const EXT_TO_MIME = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  avif: 'image/avif',
  svg: 'image/svg+xml',
};

const MIME_TO_EXT = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/avif': 'avif',
  'image/svg+xml': 'svg',
};

const MIME_TO_LABEL = {
  'image/jpeg': 'JPEG',
  'image/png': 'PNG',
  'image/webp': 'WebP',
  'image/avif': 'AVIF',
  'image/svg+xml': 'SVG',
};

const THEME_STORAGE_KEY = 'tinybatch-theme';
const VIEW_STORAGE_KEY = 'tinybatch-view';
const SETTINGS_STORAGE_KEY = 'tinybatch-settings';

export const DEFAULT_SETTINGS = Object.freeze({
  mode: 'quality',
  quality: 80,
  targetKB: 200,
  format: 'original',
  maxWidth: null,
  maxHeight: null,
  resizeMode: 'fit',
  padFill: 'white',
  filenamePattern: '{name}',
  srcsetEnabled: false,
  srcsetWidths: '480, 960, 1600',
});

const ALLOWED_FORMATS = new Set(['original', 'image/webp', 'image/avif', 'image/jpeg', 'image/png']);
const ALLOWED_OUTPUT_MIMES = new Set(['image/webp', 'image/avif', 'image/jpeg', 'image/png']);
const ALLOWED_RESIZE_MODES = new Set(['fit', 'crop', 'pad']);
const ALLOWED_PAD_FILLS = new Set(['white', 'transparent', 'black']);

/**
 * Sanitize a relative file path from webkitRelativePath or entry.fullPath.
 */
export function sanitizeRelativePath(rawPath) {
  if (!rawPath || typeof rawPath !== 'string') return '';
  const normalized = rawPath.replace(/\\/g, '/').replace(/^\/+/, '');
  const safeParts = normalized
    .split('/')
    .map((part) => part.trim())
    .filter((part) => part.length > 0 && part !== '.' && part !== '..');
  return safeParts.join('/');
}

/**
 * Extract directory portion from a sanitized relative path (without trailing slash).
 */
export function extractRelativeDir(rawPath) {
  const safe = sanitizeRelativePath(rawPath);
  const lastSlash = safe.lastIndexOf('/');
  return lastSlash > 0 ? safe.slice(0, lastSlash) : '';
}

/**
 * Combine an item's relative directory with its processed output filename for ZIP export.
 */
export function buildOutputZipPath(outputName, relativeDir) {
  const safeDir = sanitizeRelativePath(relativeDir);
  const safeName = sanitizeRelativePath(outputName) || 'image';
  if (!safeDir) return safeName;
  const baseName = safeName.split('/').pop() || safeName;
  return `${safeDir}/${baseName}`;
}

/**
 * Normalize and validate stored compression settings from localStorage.
 */
export function normalizeStoredSettings(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const mode = src.mode === 'size' ? 'size' : DEFAULT_SETTINGS.mode;
  const rawQuality = Number(src.quality);
  const quality =
    Number.isFinite(rawQuality) && rawQuality >= 1 && rawQuality <= 100
      ? Math.round(rawQuality)
      : DEFAULT_SETTINGS.quality;
  const parsedKB = parseTargetSizeKB(src.targetKB);
  const targetKB = parsedKB !== null ? parsedKB : DEFAULT_SETTINGS.targetKB;
  const format = ALLOWED_FORMATS.has(src.format) ? src.format : DEFAULT_SETTINGS.format;
  const maxWidth = parseDimensionLimit(src.maxWidth);
  const maxHeight = parseDimensionLimit(src.maxHeight);
  const resizeMode = ALLOWED_RESIZE_MODES.has(src.resizeMode)
    ? src.resizeMode
    : DEFAULT_SETTINGS.resizeMode;
  const padFill = ALLOWED_PAD_FILLS.has(src.padFill) ? src.padFill : DEFAULT_SETTINGS.padFill;
  const rawPattern =
    typeof src.filenamePattern === 'string' ? src.filenamePattern.trim().slice(0, 120) : '';
  const filenamePattern = rawPattern || DEFAULT_SETTINGS.filenamePattern;
  const srcsetEnabled = Boolean(src.srcsetEnabled);
  const rawWidths =
    typeof src.srcsetWidths === 'string' ? src.srcsetWidths.trim().slice(0, 120) : '';
  const srcsetWidths = rawWidths || DEFAULT_SETTINGS.srcsetWidths;
  return {
    mode,
    quality,
    targetKB,
    format,
    maxWidth,
    maxHeight,
    resizeMode,
    padFill,
    filenamePattern,
    srcsetEnabled,
    srcsetWidths,
  };
}

/**
 * Return true when any persisted compression setting differs from defaults.
 */
export function settingsDifferFromDefaults(settings) {
  if (!settings || typeof settings !== 'object') return false;
  return (
    settings.mode !== DEFAULT_SETTINGS.mode ||
    settings.quality !== DEFAULT_SETTINGS.quality ||
    settings.targetKB !== DEFAULT_SETTINGS.targetKB ||
    settings.format !== DEFAULT_SETTINGS.format ||
    settings.maxWidth !== DEFAULT_SETTINGS.maxWidth ||
    settings.maxHeight !== DEFAULT_SETTINGS.maxHeight ||
    settings.resizeMode !== DEFAULT_SETTINGS.resizeMode ||
    settings.padFill !== DEFAULT_SETTINGS.padFill ||
    (settings.filenamePattern || DEFAULT_SETTINGS.filenamePattern) !==
      DEFAULT_SETTINGS.filenamePattern ||
    Boolean(settings.srcsetEnabled) !== DEFAULT_SETTINGS.srcsetEnabled ||
    (settings.srcsetWidths || DEFAULT_SETTINGS.srcsetWidths) !== DEFAULT_SETTINGS.srcsetWidths
  );
}

/**
 * Format byte count into a concise human-readable string.
 */
export function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  const units = ['KB', 'MB', 'GB'];
  let value = bytes / 1024;
  let unitIndex = 0;
  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }
  const decimals = value >= 100 ? 0 : value >= 10 ? 1 : 2;
  return `${value.toFixed(decimals)} ${units[unitIndex]}`;
}

/**
 * Normalize a file's MIME type using extension fallback for browsers that omit file.type.
 */
export function detectImageMime(file) {
  if (file && SUPPORTED_MIMES.has(file.type)) {
    return file.type;
  }
  const name = file && typeof file.name === 'string' ? file.name : '';
  const dotIdx = name.lastIndexOf('.');
  if (dotIdx !== -1) {
    const ext = name.slice(dotIdx + 1).toLowerCase();
    if (EXT_TO_MIME[ext]) return EXT_TO_MIME[ext];
  }
  return '';
}

/**
 * Resolve desired output MIME type given input MIME, format setting, and AVIF capability.
 * Canvas cannot encode SVG, so SVG in Keep Original defaults to lossless PNG.
 */
export function resolveOutputMime(inputMime, formatSetting, avifSupported = true) {
  if (formatSetting === 'image/avif' && !avifSupported) {
    return 'image/webp';
  }
  if (formatSetting === 'original' || !ALLOWED_OUTPUT_MIMES.has(formatSetting)) {
    if (inputMime === 'image/svg+xml') {
      return 'image/png';
    }
    if (inputMime === 'image/avif' && !avifSupported) {
      return 'image/webp';
    }
    return ALLOWED_OUTPUT_MIMES.has(inputMime) ? inputMime : 'image/jpeg';
  }
  return formatSetting;
}

/**
 * Parse an optional positive integer dimension from an input string.
 */
export function parseDimensionLimit(rawValue) {
  if (rawValue === null || rawValue === undefined || String(rawValue).trim() === '') {
    return null;
  }
  const num = Number(rawValue);
  if (!Number.isFinite(num) || num <= 0) {
    return null;
  }
  return Math.max(1, Math.min(16384, Math.floor(num)));
}

/**
 * Compute target width/height preserving aspect ratio.
 * Never upscales raster images unless allowUpscale is true (e.g. vector SVG).
 */
export function computeTargetDimensions(
  srcWidth,
  srcHeight,
  maxWidth,
  maxHeight,
  allowUpscale = false
) {
  const safeW = Math.max(1, Math.round(srcWidth));
  const safeH = Math.max(1, Math.round(srcHeight));
  const limitW = parseDimensionLimit(maxWidth);
  const limitH = parseDimensionLimit(maxHeight);

  if (limitW === null && limitH === null) {
    return { width: safeW, height: safeH, resized: false };
  }

  let scale = 1;
  if (allowUpscale) {
    if (limitW !== null && limitH !== null) {
      scale = Math.min(limitW / safeW, limitH / safeH);
    } else if (limitW !== null) {
      scale = limitW / safeW;
    } else if (limitH !== null) {
      scale = limitH / safeH;
    }
  } else {
    if (limitW !== null && safeW > limitW) {
      scale = Math.min(scale, limitW / safeW);
    }
    if (limitH !== null && safeH > limitH) {
      scale = Math.min(scale, limitH / safeH);
    }
    if (scale >= 1) {
      return { width: safeW, height: safeH, resized: false };
    }
  }

  const width = Math.max(1, Math.round(safeW * scale));
  const height = Math.max(1, Math.round(safeH * scale));
  return { width, height, resized: width !== safeW || height !== safeH };
}

/**
 * Compute Canvas source/destination rectangles for Fit, Crop, or Pad resize modes.
 * Crop and Pad activate only when both maxWidth and maxHeight are specified.
 */
export function computeResizeLayout(
  srcWidth,
  srcHeight,
  maxWidth,
  maxHeight,
  resizeMode = 'fit',
  allowUpscale = false
) {
  const safeW = Math.max(1, Math.round(srcWidth));
  const safeH = Math.max(1, Math.round(srcHeight));
  const limitW = parseDimensionLimit(maxWidth);
  const limitH = parseDimensionLimit(maxHeight);
  const mode = ALLOWED_RESIZE_MODES.has(resizeMode) ? resizeMode : 'fit';

  if (limitW !== null && limitH !== null && mode === 'crop') {
    const srcRatio = safeW / safeH;
    const targetRatio = limitW / limitH;
    let sx = 0;
    let sy = 0;
    let sw = safeW;
    let sh = safeH;

    if (srcRatio > targetRatio) {
      sw = Math.max(1, Math.min(safeW, Math.round(safeH * targetRatio)));
      sx = Math.round((safeW - sw) / 2);
    } else if (srcRatio < targetRatio) {
      sh = Math.max(1, Math.min(safeH, Math.round(safeW / targetRatio)));
      sy = Math.round((safeH - sh) / 2);
    }

    const resized =
      limitW !== safeW ||
      limitH !== safeH ||
      sx !== 0 ||
      sy !== 0 ||
      sw !== safeW ||
      sh !== safeH;

    return {
      width: limitW,
      height: limitH,
      sx,
      sy,
      sw,
      sh,
      dx: 0,
      dy: 0,
      dw: limitW,
      dh: limitH,
      resized,
      exactBounds: true,
    };
  }

  if (limitW !== null && limitH !== null && mode === 'pad') {
    const scale = allowUpscale
      ? Math.min(limitW / safeW, limitH / safeH)
      : Math.min(1, limitW / safeW, limitH / safeH);
    const dw = Math.max(1, Math.round(safeW * scale));
    const dh = Math.max(1, Math.round(safeH * scale));
    const dx = Math.round((limitW - dw) / 2);
    const dy = Math.round((limitH - dh) / 2);
    const resized = limitW !== safeW || limitH !== safeH || dx !== 0 || dy !== 0;

    return {
      width: limitW,
      height: limitH,
      sx: 0,
      sy: 0,
      sw: safeW,
      sh: safeH,
      dx,
      dy,
      dw,
      dh,
      resized,
      exactBounds: true,
    };
  }

  const fit = computeTargetDimensions(safeW, safeH, limitW, limitH, allowUpscale);
  return {
    width: fit.width,
    height: fit.height,
    sx: 0,
    sy: 0,
    sw: safeW,
    sh: safeH,
    dx: 0,
    dy: 0,
    dw: fit.width,
    dh: fit.height,
    resized: fit.resized,
    exactBounds: false,
  };
}

/**
 * Strip characters that are invalid in cross-platform filenames and ZIP entries.
 */
function sanitizeFilenameStem(rawStem) {
  return String(rawStem || '')
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '-')
    .replace(/\s+/g, ' ')
    .replace(/^[.\s]+|[.\s]+$/g, '');
}

/**
 * Build output filename matching the chosen MIME type and optional naming pattern.
 * Supported tokens: {name}, {n} (zero-padded index), {w}x{h}.
 */
export function buildOutputFilename(
  originalName,
  outputMime,
  originalMime,
  keptOriginal,
  options = {}
) {
  const safeOriginal = typeof originalName === 'string' && originalName ? originalName : 'image';
  const lastDot = safeOriginal.lastIndexOf('.');
  const baseName = lastDot > 0 ? safeOriginal.slice(0, lastDot) : safeOriginal;
  const targetExt = MIME_TO_EXT[outputMime] || 'jpg';
  const rawPattern =
    options && typeof options.pattern === 'string' ? options.pattern.trim() : '';

  if (!rawPattern || rawPattern === '{name}') {
    if (keptOriginal && outputMime === originalMime) {
      return safeOriginal;
    }
    if (outputMime === originalMime && lastDot > 0) {
      return safeOriginal;
    }
    return `${baseName}.${targetExt}`;
  }

  const total = Math.max(1, Math.floor(Number(options.total) || 1));
  const index = Math.max(1, Math.floor(Number(options.index) || 1));
  const digits = Math.max(2, String(total).length);
  const seq = String(index).padStart(digits, '0');
  const width = Number(options.width) || 0;
  const height = Number(options.height) || 0;
  const dims = width > 0 && height > 0 ? `${Math.round(width)}x${Math.round(height)}` : '';

  const expanded = rawPattern
    .replace(/\{name\}/g, () => baseName)
    .replace(/\{n\}/g, () => seq)
    .replace(/\{w\}x\{h\}/gi, () => dims);

  const cleaned = sanitizeFilenameStem(expanded) || sanitizeFilenameStem(baseName) || 'image';
  const finalExt =
    outputMime === originalMime && lastDot > 0 ? safeOriginal.slice(lastDot + 1) : targetExt;
  return `${cleaned}.${finalExt}`;
}

/**
 * Decide whether to keep the original file when re-encoding does not improve size
 * and neither format nor dimensions changed.
 */
export function evaluateCompressionResult({
  originalSize,
  encodedSize,
  inputMime,
  outputMime,
  srcWidth,
  srcHeight,
  targetWidth,
  targetHeight,
}) {
  const formatUnchanged = inputMime === outputMime;
  const dimensionsUnchanged = srcWidth === targetWidth && srcHeight === targetHeight;
  const didNotShrink = encodedSize >= originalSize;

  if (formatUnchanged && dimensionsUnchanged && didNotShrink) {
    return { keepOriginal: true, finalSize: originalSize };
  }
  return { keepOriginal: false, finalSize: encodedSize };
}

/**
 * Calculate byte and percentage delta between original and output sizes.
 */
export function calculateSavings(originalSize, finalSize) {
  if (!Number.isFinite(originalSize) || originalSize <= 0) {
    return { bytesSaved: 0, percent: 0 };
  }
  const bytesSaved = originalSize - finalSize;
  const percent = Math.round((bytesSaved / originalSize) * 100);
  return { bytesSaved, percent };
}

/**
 * Ensure unique filenames inside a ZIP archive.
 */
export function deduplicateFilename(filename, usedNames) {
  if (!usedNames.has(filename)) {
    usedNames.add(filename);
    return filename;
  }
  const lastSlash = filename.lastIndexOf('/');
  const lastDot = filename.lastIndexOf('.');
  const hasExt = lastDot > lastSlash + 1;
  const base = hasExt ? filename.slice(0, lastDot) : filename;
  const ext = hasExt ? filename.slice(lastDot) : '';
  let counter = 2;
  let candidate = `${base}-${counter}${ext}`;
  while (usedNames.has(candidate)) {
    counter += 1;
    candidate = `${base}-${counter}${ext}`;
  }
  usedNames.add(candidate);
  return candidate;
}

/**
 * Format human label for a MIME type.
 */
export function formatMimeLabel(mime) {
  return MIME_TO_LABEL[mime] || mime.replace('image/', '').toUpperCase();
}

/**
 * Parse a target file size limit in kilobytes (1 KB to 51200 KB).
 */
export function parseTargetSizeKB(rawValue) {
  if (rawValue === null || rawValue === undefined || String(rawValue).trim() === '') {
    return null;
  }
  const num = Number(rawValue);
  if (!Number.isFinite(num) || num <= 0) {
    return null;
  }
  return Math.max(1, Math.min(51200, Math.round(num)));
}

/**
 * Scale dimensions down by a factor (default 15% step) while preserving aspect ratio.
 */
export function computeDownscaledDimensions(width, height, factor = 0.85, minSide = 16) {
  const safeW = Math.max(1, Math.round(width));
  const safeH = Math.max(1, Math.round(height));
  if (safeW <= minSide && safeH <= minSide) {
    return { width: safeW, height: safeH, changed: false };
  }
  const nextW = Math.max(1, Math.min(safeW - (safeW > minSide ? 1 : 0), Math.round(safeW * factor)));
  const nextH = Math.max(1, Math.min(safeH - (safeH > minSide ? 1 : 0), Math.round(safeH * factor)));
  return {
    width: nextW,
    height: nextH,
    changed: nextW !== safeW || nextH !== safeH,
  };
}

/**
 * Determine output MIME type in Exact Size Mode, automatically converting PNG to WebP
 * because native Canvas PNG encoding ignores the quality parameter.
 */
export function resolveExactSizeFormat(inputMime, formatSetting, avifSupported = true) {
  const desired = resolveOutputMime(inputMime, formatSetting, avifSupported);
  if (desired === 'image/png') {
    return { outputMime: 'image/webp', convertedForSizeLimit: true };
  }
  return { outputMime: desired, convertedForSizeLimit: false };
}

/**
 * Binary-search over [minQuality, maxQuality] to find the highest encoding quality
 * whose resulting blob size is strictly less than or equal to targetBytes.
 */
export async function searchQualityForTargetSize({
  targetBytes,
  encodeAtQuality,
  minQuality = 0.05,
  maxQuality = 1.0,
  iterations = 8,
  shouldAbort = () => false,
}) {
  if (shouldAbort()) return { aborted: true };

  // Fast path: check maximum quality first
  const highBlob = await encodeAtQuality(maxQuality);
  if (shouldAbort()) return { aborted: true };
  if (highBlob.size <= targetBytes) {
    return { aborted: false, fitted: true, blob: highBlob, quality: maxQuality, steps: 1 };
  }

  // Fast bailout: if minimum quality exceeds target, caller should downscale
  const lowBlob = await encodeAtQuality(minQuality);
  if (shouldAbort()) return { aborted: true };
  if (lowBlob.size > targetBytes) {
    return { aborted: false, fitted: false, blob: lowBlob, quality: minQuality, steps: 2 };
  }

  let low = minQuality;
  let high = maxQuality;
  let bestBlob = lowBlob;
  let bestQuality = minQuality;
  let steps = 2;

  for (let i = 0; i < iterations; i += 1) {
    if (shouldAbort()) return { aborted: true };
    const mid = (low + high) / 2;
    const midBlob = await encodeAtQuality(mid);
    steps += 1;
    if (midBlob.size <= targetBytes) {
      bestBlob = midBlob;
      bestQuality = mid;
      low = mid;
    } else {
      high = mid;
    }
  }

  return { aborted: false, fitted: true, blob: bestBlob, quality: bestQuality, steps };
}

/**
 * Generate a clean filename for an image pasted from the clipboard.
 */
export function buildPastedFilename(mime, index) {
  const safeIndex = Math.max(1, Math.floor(Number(index) || 1));
  const ext = MIME_TO_EXT[mime] || 'png';
  return `pasted-image-${safeIndex}.${ext}`;
}

/**
 * Clamp comparison slider split percentage within [0, 100].
 */
export function clampSplitPercent(value) {
  if (!Number.isFinite(value)) return 50;
  return Math.max(0, Math.min(100, value));
}

function parseSvgLength(rawValue) {
  if (!rawValue || typeof rawValue !== 'string') return null;
  const trimmed = rawValue.trim();
  if (!trimmed || trimmed.endsWith('%')) return null;
  const match = /^([+-]?(?:\d+\.?\d*|\.\d+))(px|pt|pc|in|cm|mm)?$/i.exec(trimmed);
  if (!match) return null;
  const num = Number(match[1]);
  if (!Number.isFinite(num) || num <= 0) return null;
  const unit = (match[2] || 'px').toLowerCase();
  const unitScale = {
    px: 1,
    pt: 96 / 72,
    pc: 16,
    in: 96,
    cm: 96 / 2.54,
    mm: 96 / 25.4,
  };
  return num * (unitScale[unit] || 1);
}

function extractTagAttr(attrText, attrName) {
  const regex = new RegExp(`\\b${attrName}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i');
  const match = regex.exec(attrText);
  if (!match) return null;
  return match[1] !== undefined ? match[1] : match[2];
}

/**
 * Parse intrinsic dimensions and viewBox metadata from raw SVG markup.
 */
export function parseSvgMetadata(svgText) {
  const fallback = { width: 300, height: 150, viewBox: null };
  if (!svgText || typeof svgText !== 'string') return fallback;
  const openTagMatch = /<svg\b([^>]*)>/i.exec(svgText);
  if (!openTagMatch) return fallback;

  const attrs = openTagMatch[1] || '';
  const rawW = extractTagAttr(attrs, 'width');
  const rawH = extractTagAttr(attrs, 'height');
  const rawViewBox = extractTagAttr(attrs, 'viewBox');

  let viewBox = null;
  if (rawViewBox) {
    const parts = rawViewBox
      .trim()
      .split(/[\s,]+/)
      .map((n) => Number(n));
    if (
      parts.length === 4 &&
      parts.every((n) => Number.isFinite(n)) &&
      parts[2] > 0 &&
      parts[3] > 0
    ) {
      viewBox = { x: parts[0], y: parts[1], width: parts[2], height: parts[3] };
    }
  }

  const parsedW = parseSvgLength(rawW);
  const parsedH = parseSvgLength(rawH);

  let width = parsedW;
  let height = parsedH;

  if (width !== null && height !== null) {
    // Use explicit intrinsic dimensions
  } else if (viewBox) {
    if (width !== null) {
      height = width * (viewBox.height / viewBox.width);
    } else if (height !== null) {
      width = height * (viewBox.width / viewBox.height);
    } else {
      width = viewBox.width;
      height = viewBox.height;
    }
  } else if (width !== null) {
    height = width * 0.5;
  } else if (height !== null) {
    width = height * 2;
  } else {
    width = 300;
    height = 150;
  }

  return {
    width: Math.max(1, Math.min(16384, Math.round(width))),
    height: Math.max(1, Math.min(16384, Math.round(height))),
    viewBox,
  };
}

/**
 * Rewrite root <svg> width/height (and synthesize viewBox/xmlns if missing) so
 * rasterizing at any scale produces crisp vector output without bitmap blur.
 */
export function buildSizedSvgMarkup(svgText, targetWidth, targetHeight, intrinsicMeta = null) {
  const meta = intrinsicMeta || parseSvgMetadata(svgText);
  const safeW = Math.max(1, Math.round(targetWidth));
  const safeH = Math.max(1, Math.round(targetHeight));
  return String(svgText || '').replace(/<svg\b([^>]*)>/i, (_full, rawAttrs) => {
    let attrs = rawAttrs || '';
    attrs = attrs.replace(/\s+\bwidth\s*=\s*(?:"[^"]*"|'[^']*')/gi, '');
    attrs = attrs.replace(/\s+\bheight\s*=\s*(?:"[^"]*"|'[^']*')/gi, '');
    if (!/\bxmlns\s*=/i.test(attrs)) {
      attrs += ' xmlns="http://www.w3.org/2000/svg"';
    }
    if (!/\bviewBox\s*=/i.test(attrs)) {
      attrs += ` viewBox="0 0 ${meta.width} ${meta.height}"`;
    }
    return `<svg${attrs} width="${safeW}" height="${safeH}">`;
  });
}

/**
 * Parse comma/space-separated srcset width integers, sorted ascending and deduplicated.
 */
export function parseSrcsetWidths(rawInput) {
  if (!rawInput || typeof rawInput !== 'string') {
    return [480, 960, 1600];
  }
  const seen = new Set();
  for (const token of rawInput.split(/[\s,;]+/)) {
    if (!token) continue;
    const parsed = Number(token.replace(/px$/i, ''));
    if (!Number.isFinite(parsed) || parsed <= 0) continue;
    const clamped = Math.max(16, Math.min(16384, Math.round(parsed)));
    seen.add(clamped);
  }
  if (seen.size === 0) {
    return [480, 960, 1600];
  }
  return Array.from(seen).sort((a, b) => a - b);
}

/**
 * Select target srcset widths for an image without ever upscaling raster sources.
 */
export function selectSrcsetWidthsForItem(requestedWidths, srcWidth, isSvg = false) {
  const safeSrcW = Math.max(1, Math.round(srcWidth || 1));
  const clean = Array.isArray(requestedWidths) && requestedWidths.length > 0
    ? requestedWidths
    : [480, 960, 1600];
  if (isSvg) {
    return [...clean];
  }
  const allowed = clean.filter((w) => w <= safeSrcW);
  return allowed.length > 0 ? allowed : [safeSrcW];
}

/**
 * Build an individual width-suffixed filename for srcset ZIP export (e.g. hero-480w.webp).
 */
export function buildSrcsetVariantFilename(
  originalName,
  variantWidth,
  outputMime,
  originalMime,
  options = {}
) {
  const baseFormatted = buildOutputFilename(originalName, outputMime, originalMime, false, options);
  const dotIdx = baseFormatted.lastIndexOf('.');
  const stem = dotIdx > 0 ? baseFormatted.slice(0, dotIdx) : baseFormatted;
  const ext = dotIdx > 0 ? baseFormatted.slice(dotIdx) : `.${MIME_TO_EXT[outputMime] || 'webp'}`;
  return `${stem}-${Math.round(variantWidth)}w${ext}`;
}

function escapeHtmlAttr(value) {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/**
 * Generate ready-to-paste <img srcset="..." sizes="100vw"> HTML snippets for srcset.txt.
 */
export function buildSrcsetHtmlSnippets(entries) {
  if (!Array.isArray(entries) || entries.length === 0) return '';
  return entries
    .map((entry) => {
      const variants = (entry.variants || [])
        .slice()
        .sort((a, b) => a.width - b.width);
      if (variants.length === 0) return '';
      const fallbackSrc = variants[variants.length - 1].zipPath;
      const srcsetAttr = variants
        .map((v) => `${v.zipPath} ${Math.round(v.width)}w`)
        .join(', ');
      const altText = entry.alt || 'image';
      return `<img\n  src="${escapeHtmlAttr(fallbackSrc)}"\n  srcset="${escapeHtmlAttr(srcsetAttr)}"\n  sizes="100vw"\n  alt="${escapeHtmlAttr(altText)}"\n/>`;
    })
    .filter(Boolean)
    .join('\n\n');
}

// ---------------------------------------------------------------------------
// Browser Application
// ---------------------------------------------------------------------------

function createSvgElement(tag, attrs, children = []) {
  const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [key, value] of Object.entries(attrs)) {
    el.setAttribute(key, value);
  }
  for (const child of children) {
    el.appendChild(child);
  }
  return el;
}

function createDownloadIcon() {
  return createSvgElement(
    'svg',
    {
      width: '13',
      height: '13',
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: 'currentColor',
      'stroke-width': '2',
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
      'aria-hidden': 'true',
    },
    [
      createSvgElement('path', { d: 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4' }),
      createSvgElement('polyline', { points: '7 10 12 15 17 10' }),
      createSvgElement('line', { x1: '12', y1: '15', x2: '12', y2: '3' }),
    ]
  );
}

function createCloseIcon() {
  return createSvgElement(
    'svg',
    {
      width: '14',
      height: '14',
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: 'currentColor',
      'stroke-width': '2',
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
      'aria-hidden': 'true',
    },
    [
      createSvgElement('line', { x1: '18', y1: '6', x2: '6', y2: '18' }),
      createSvgElement('line', { x1: '6', y1: '6', x2: '18', y2: '18' }),
    ]
  );
}

function createCompareIcon() {
  return createSvgElement(
    'svg',
    {
      width: '13',
      height: '13',
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: 'currentColor',
      'stroke-width': '2',
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
      'aria-hidden': 'true',
    },
    [
      createSvgElement('line', { x1: '12', y1: '3', x2: '12', y2: '21' }),
      createSvgElement('polyline', { points: '8 8 4 12 8 16' }),
      createSvgElement('polyline', { points: '16 8 20 12 16 16' }),
    ]
  );
}

function loadSvgImageFromMarkup(svgMarkup) {
  return new Promise((resolve, reject) => {
    const svgBlob = new Blob([svgMarkup], { type: 'image/svg+xml;charset=utf-8' });
    const objectUrl = URL.createObjectURL(svgBlob);
    const img = new Image();
    img.onload = () => {
      resolve({
        img,
        cleanup: () => URL.revokeObjectURL(objectUrl),
      });
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Could not decode SVG graphic'));
    };
    img.src = objectUrl;
  });
}

async function decodeSvgFile(file) {
  const svgText = await file.text();
  const svgMeta = parseSvgMetadata(svgText);
  return {
    isSvg: true,
    svgText,
    svgMeta,
    width: svgMeta.width,
    height: svgMeta.height,
    cleanup: () => {},
  };
}

function decodeImageFile(file, mimeHint = '') {
  const mime = mimeHint || detectImageMime(file);
  if (mime === 'image/svg+xml') {
    return decodeSvgFile(file);
  }
  if (typeof createImageBitmap === 'function') {
    return createImageBitmap(file, { imageOrientation: 'from-image' })
      .then((bitmap) => ({
        isSvg: false,
        source: bitmap,
        width: bitmap.width,
        height: bitmap.height,
        cleanup: () => {
          if (typeof bitmap.close === 'function') bitmap.close();
        },
      }))
      .catch(() => decodeWithImageElement(file));
  }
  return decodeWithImageElement(file);
}

function decodeWithImageElement(file) {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      resolve({
        isSvg: false,
        source: img,
        width: img.naturalWidth,
        height: img.naturalHeight,
        cleanup: () => URL.revokeObjectURL(objectUrl),
      });
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Could not decode image'));
    };
    img.src = objectUrl;
  });
}

function detectAvifEncodeSupport() {
  return new Promise((resolve) => {
    try {
      const canvas = document.createElement('canvas');
      canvas.width = 1;
      canvas.height = 1;
      canvas.toBlob(
        (blob) => {
          resolve(Boolean(blob && blob.type === 'image/avif'));
        },
        'image/avif',
        0.8
      );
    } catch {
      resolve(false);
    }
  });
}

function canvasToBlobAsync(canvas, mime, quality) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error('Canvas encoding returned empty output'));
          return;
        }
        resolve(blob);
      },
      mime,
      mime === 'image/png' ? undefined : quality
    );
  });
}

async function readFilesFromDataTransfer(dataTransfer) {
  const collected = [];
  const items = Array.from(dataTransfer.items || []);
  const entries = items
    .map((item) => (typeof item.webkitGetAsEntry === 'function' ? item.webkitGetAsEntry() : null))
    .filter(Boolean);

  if (entries.length === 0) {
    return Array.from(dataTransfer.files || []).map((file) => ({
      file,
      relativePath: sanitizeRelativePath(file.webkitRelativePath || ''),
    }));
  }

  async function walkEntry(entry, parentPath = '') {
    if (entry.isFile) {
      await new Promise((resolve) => {
        entry.file(
          (file) => {
            const full = sanitizeRelativePath(entry.fullPath || (parentPath ? `${parentPath}/${file.name}` : file.name));
            collected.push({ file, relativePath: full });
            resolve();
          },
          () => resolve()
        );
      });
      return;
    }
    if (entry.isDirectory) {
      const dirPath = sanitizeRelativePath(entry.fullPath || (parentPath ? `${parentPath}/${entry.name}` : entry.name));
      const reader = entry.createReader();
      const batch = [];
      let readMore = true;
      while (readMore) {
        const chunk = await new Promise((resolve) => {
          reader.readEntries(
            (results) => resolve(results),
            () => resolve([])
          );
        });
        if (!chunk || chunk.length === 0) {
          readMore = false;
        } else {
          batch.push(...chunk);
        }
      }
      for (const child of batch) {
        await walkEntry(child, dirPath);
      }
    }
  }

  for (const entry of entries) {
    await walkEntry(entry, '');
  }
  return collected;
}

/**
 * Recursively collect files and sanitized relative subfolder paths from a
 * FileSystemDirectoryHandle returned by window.showDirectoryPicker().
 */
export async function readFilesFromDirectoryHandle(dirHandle, parentPath = '') {
  const collected = [];
  if (!dirHandle || typeof dirHandle.values !== 'function') {
    return collected;
  }
  for await (const entry of dirHandle.values()) {
    const relativePath = sanitizeRelativePath(
      parentPath ? `${parentPath}/${entry.name}` : entry.name
    );
    if (entry.kind === 'file' && typeof entry.getFile === 'function') {
      const file = await entry.getFile();
      collected.push({ file, relativePath });
    } else if (entry.kind === 'directory') {
      const nested = await readFilesFromDirectoryHandle(entry, relativePath);
      collected.push(...nested);
    }
  }
  return collected;
}

function triggerBlobDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function initApp() {
  const state = {
    items: [],
    mode: 'quality',
    quality: 80,
    targetKB: 200,
    format: 'original',
    maxWidth: null,
    maxHeight: null,
    resizeMode: 'fit',
    padFill: 'white',
    filenamePattern: '{name}',
    srcsetEnabled: false,
    srcsetWidths: '480, 960, 1600',
    avifSupported: false,
    view: 'list',
    processingGen: 0,
    nextId: 1,
    pastedCount: 0,
    isZipping: false,
    resizeTimer: null,
    sizeTimer: null,
    toastTimer: null,
    compareItemId: null,
    compareZoom: 'fit',
    compareSplit: 50,
    lastCompareTrigger: null,
  };

  // DOM references
  const root = document.documentElement;
  const themeToggle = document.getElementById('theme-toggle');
  const themeLabel = document.getElementById('theme-label');
  const dropZone = document.getElementById('drop-zone');
  const fileInput = document.getElementById('file-input');
  const folderInput = document.getElementById('folder-input');
  const selectFilesBtn = document.getElementById('select-files-btn');
  const selectFolderBtn = document.getElementById('select-folder-btn');
  const modeQualityBtn = document.getElementById('mode-quality-btn');
  const modeSizeBtn = document.getElementById('mode-size-btn');
  const qualityModePanel = document.getElementById('quality-mode-panel');
  const sizeModePanel = document.getElementById('size-mode-panel');
  const qualitySlider = document.getElementById('quality-slider');
  const qualityValue = document.getElementById('quality-value');
  const qualityHint = document.getElementById('quality-hint');
  const targetSizeInput = document.getElementById('target-size-kb');
  const sizeHint = document.getElementById('size-hint');
  const presetButtons = Array.from(document.querySelectorAll('.preset-btn[data-kb]'));
  const formatAvifBtn = document.getElementById('format-avif-btn');
  const formatButtons = Array.from(document.querySelectorAll('.seg-btn[data-format]'));
  const maxWidthInput = document.getElementById('max-width');
  const maxHeightInput = document.getElementById('max-height');
  const dimPresetButtons = Array.from(document.querySelectorAll('.preset-btn[data-dim]'));
  const clearDimsBtn = document.getElementById('clear-dims-btn');
  const resizeModeRow = document.getElementById('resize-mode-row');
  const resizeModeButtons = Array.from(document.querySelectorAll('.mode-btn[data-resize-mode]'));
  const padFillGroup = document.getElementById('pad-fill-group');
  const padFillButtons = Array.from(document.querySelectorAll('.pad-swatch[data-pad-fill]'));
  const resizeHint = document.getElementById('resize-hint');
  const resetDefaultsBtn = document.getElementById('reset-defaults-btn');
  const noticeBanner = document.getElementById('notice-banner');
  const queueEmpty = document.getElementById('queue-empty');
  const queueToolbar = document.getElementById('queue-toolbar');
  const namingToggleBtn = document.getElementById('naming-toggle-btn');
  const namingBar = document.getElementById('naming-bar');
  const filenamePatternInput = document.getElementById('filename-pattern-input');
  const tokenButtons = Array.from(document.querySelectorAll('.token-btn[data-token]'));
  const namingPresetButtons = Array.from(document.querySelectorAll('.preset-btn[data-pattern]'));
  const namingPreview = document.getElementById('naming-preview');
  const srcsetToggleBtn = document.getElementById('srcset-toggle-btn');
  const srcsetBar = document.getElementById('srcset-bar');
  const srcsetEnableToggle = document.getElementById('srcset-enable-toggle');
  const srcsetWidthsInput = document.getElementById('srcset-widths-input');
  const srcsetPresetButtons = Array.from(
    document.querySelectorAll('.srcset-preset-btn[data-srcset-preset]')
  );
  const srcsetPreview = document.getElementById('srcset-preview');
  const queueList = document.getElementById('queue-list');
  const summaryCount = document.getElementById('summary-count');
  const summarySizes = document.getElementById('summary-sizes');
  const summarySaved = document.getElementById('summary-saved');
  const summaryProgress = document.getElementById('summary-progress');
  const viewListBtn = document.getElementById('view-list-btn');
  const viewGridBtn = document.getElementById('view-grid-btn');
  const clearAllBtn = document.getElementById('clear-all-btn');
  const downloadZipBtn = document.getElementById('download-zip-btn');
  const compareModal = document.getElementById('compare-modal');
  const compareTitle = document.getElementById('compare-title');
  const comparePrevBtn = document.getElementById('compare-prev-btn');
  const compareNextBtn = document.getElementById('compare-next-btn');
  const compareIndex = document.getElementById('compare-index');
  const compareStage = document.getElementById('compare-stage');
  const compareFrame = document.getElementById('compare-frame');
  const compareBeforeImg = document.getElementById('compare-before-img');
  const compareAfterImg = document.getElementById('compare-after-img');
  const compareHandle = document.getElementById('compare-handle');
  const compareOrigMeta = document.getElementById('compare-orig-meta');
  const compareNewMeta = document.getElementById('compare-new-meta');
  const compareDelta = document.getElementById('compare-delta');
  const zoomFitBtn = document.getElementById('zoom-fit-btn');
  const zoomActualBtn = document.getElementById('zoom-actual-btn');
  const compareCloseBtn = document.getElementById('compare-close-btn');
  const installSep = document.getElementById('install-sep');
  const installAppBtn = document.getElementById('install-app-btn');
  const toastEl = document.getElementById('toast');

  // Theme setup
  function applyTheme(theme) {
    const resolved = theme === 'light' ? 'light' : 'dark';
    root.setAttribute('data-theme', resolved);
    if (themeLabel) {
      themeLabel.textContent = resolved === 'dark' ? 'Light mode' : 'Dark mode';
    }
    themeToggle.setAttribute(
      'aria-label',
      resolved === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'
    );
    try {
      localStorage.setItem(THEME_STORAGE_KEY, resolved);
    } catch {
      // Ignore storage restrictions
    }
  }

  let initialTheme = 'dark';
  try {
    const savedTheme = localStorage.getItem(THEME_STORAGE_KEY);
    if (savedTheme === 'light' || savedTheme === 'dark') {
      initialTheme = savedTheme;
    }
  } catch {
    initialTheme = 'dark';
  }
  applyTheme(initialTheme);

  // View mode setup
  function applyView(view) {
    state.view = view === 'grid' ? 'grid' : 'list';
    queueList.classList.toggle('view-list', state.view === 'list');
    queueList.classList.toggle('view-grid', state.view === 'grid');
    viewListBtn.classList.toggle('is-active', state.view === 'list');
    viewGridBtn.classList.toggle('is-active', state.view === 'grid');
    viewListBtn.setAttribute('aria-pressed', String(state.view === 'list'));
    viewGridBtn.setAttribute('aria-pressed', String(state.view === 'grid'));
    try {
      localStorage.setItem(VIEW_STORAGE_KEY, state.view);
    } catch {
      // Ignore storage restrictions
    }
  }

  try {
    const savedView = localStorage.getItem(VIEW_STORAGE_KEY);
    if (savedView === 'grid' || savedView === 'list') {
      applyView(savedView);
    }
  } catch {
    applyView('list');
  }

  function showNotice(message, tone = 'info') {
    if (!message) {
      noticeBanner.hidden = true;
      noticeBanner.replaceChildren();
      noticeBanner.className = 'notice-banner';
      return;
    }
    const text = document.createElement('span');
    text.textContent = message;
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'notice-dismiss';
    closeBtn.setAttribute('aria-label', 'Dismiss notice');
    closeBtn.title = 'Dismiss';
    closeBtn.appendChild(createCloseIcon());
    closeBtn.addEventListener('click', () => showNotice(''));
    noticeBanner.replaceChildren(text, closeBtn);
    noticeBanner.className = `notice-banner${tone === 'warning' ? ' is-warning' : tone === 'error' ? ' is-error' : ''}`;
    noticeBanner.hidden = false;
  }

  function showToast(message, durationMs = 2600) {
    if (!toastEl || !message) return;
    clearTimeout(state.toastTimer);
    toastEl.textContent = message;
    toastEl.hidden = false;
    state.toastTimer = setTimeout(() => {
      toastEl.hidden = true;
    }, durationMs);
  }

  function revokeItemUrls(item) {
    if (item.thumbUrl) {
      URL.revokeObjectURL(item.thumbUrl);
      item.thumbUrl = null;
    }
    if (item.outputUrl) {
      URL.revokeObjectURL(item.outputUrl);
      item.outputUrl = null;
    }
  }

  function updateSummary() {
    const total = state.items.length;
    if (total === 0) {
      queueEmpty.hidden = false;
      queueToolbar.hidden = true;
      if (namingBar) namingBar.hidden = true;
      if (namingToggleBtn) namingToggleBtn.setAttribute('aria-expanded', 'false');
      if (srcsetBar) srcsetBar.hidden = true;
      if (srcsetToggleBtn) srcsetToggleBtn.setAttribute('aria-expanded', 'false');
      queueList.hidden = true;
      return;
    }

    queueEmpty.hidden = true;
    queueToolbar.hidden = false;
    queueList.hidden = false;

    let originalTotal = 0;
    let finalTotal = 0;
    let doneCount = 0;
    let processingCount = 0;
    let errorCount = 0;

    for (const item of state.items) {
      if (item.status === 'done') {
        doneCount += 1;
        originalTotal += item.originalSize;
        finalTotal += item.finalSize;
      } else if (item.status === 'error') {
        errorCount += 1;
      } else {
        processingCount += 1;
        originalTotal += item.originalSize;
      }
    }

    summaryCount.textContent = `${total} ${total === 1 ? 'file' : 'files'}`;

    if (doneCount > 0) {
      const doneOrig = state.items
        .filter((i) => i.status === 'done')
        .reduce((sum, i) => sum + i.originalSize, 0);
      const doneFinal = state.items
        .filter((i) => i.status === 'done')
        .reduce((sum, i) => sum + i.finalSize, 0);
      const { percent } = calculateSavings(doneOrig, doneFinal);

      summarySizes.textContent = `${formatBytes(doneOrig)} → ${formatBytes(doneFinal)}`;
      summarySaved.className = 'mono-value summary-saved';
      if (percent > 0) {
        summarySaved.textContent = `-${percent}% saved`;
      } else if (percent < 0) {
        summarySaved.textContent = `+${Math.abs(percent)}% larger`;
        summarySaved.classList.add('is-larger');
      } else {
        summarySaved.textContent = '0% change';
        summarySaved.classList.add('is-neutral');
      }
    } else {
      summarySizes.textContent = formatBytes(originalTotal);
      summarySaved.className = 'mono-value summary-saved is-neutral';
      summarySaved.textContent = errorCount === total ? 'Failed' : 'Pending';
    }

    if (processingCount > 0) {
      summaryProgress.hidden = false;
      summaryProgress.textContent = `Processing ${doneCount + errorCount}/${total}...`;
    } else {
      summaryProgress.hidden = true;
      summaryProgress.textContent = '';
    }

    downloadZipBtn.disabled = doneCount === 0 || state.isZipping;
    const zipLabel = downloadZipBtn.querySelector('span');
    if (zipLabel) {
      if (state.isZipping) {
        zipLabel.textContent = state.srcsetEnabled ? 'Building srcset ZIP...' : 'Creating ZIP...';
      } else {
        zipLabel.textContent = state.srcsetEnabled ? 'Download srcset ZIP' : 'Download All as ZIP';
      }
    }
  }

  function renderItemElement(item) {
    const row = document.createElement('article');
    row.className = 'queue-item';
    row.dataset.id = String(item.id);
    row.dataset.status = item.status;

    // Thumbnail (clickable to open comparison modal once processed)
    const thumbWrap = document.createElement('div');
    thumbWrap.className = 'thumb-wrap';
    if (item.thumbUrl) {
      const thumbBtn = document.createElement('button');
      thumbBtn.type = 'button';
      thumbBtn.className = 'thumb-btn';
      thumbBtn.disabled = item.status !== 'done' || !item.outputUrl;
      thumbBtn.setAttribute('aria-label', `Compare ${item.originalName}`);
      thumbBtn.title = item.status === 'done' ? 'Click to compare before & after' : item.originalName;
      const img = document.createElement('img');
      img.src = item.thumbUrl;
      img.alt = item.originalName;
      img.loading = 'lazy';
      thumbBtn.appendChild(img);
      thumbBtn.addEventListener('click', () => openCompareModal(item.id, thumbBtn));
      thumbWrap.appendChild(thumbBtn);
    } else {
      const fallback = document.createElement('span');
      fallback.className = 'thumb-fallback';
      fallback.textContent = formatMimeLabel(item.inputMime);
      thumbWrap.appendChild(fallback);
    }

    // Filename & dimensions/format metadata
    const info = document.createElement('div');
    info.className = 'item-info';

    const nameEl = document.createElement('div');
    nameEl.className = 'item-name';
    nameEl.textContent = item.originalName;
    nameEl.title = item.relativeDir ? `${item.relativeDir}/${item.originalName}` : item.originalName;
    info.appendChild(nameEl);

    const meta = document.createElement('div');
    meta.className = 'item-meta';

    const parts = [];
    if (item.relativeDir) {
      parts.push(item.relativeDir);
    }
    if (item.srcWidth && item.srcHeight) {
      if (item.targetWidth && item.targetHeight && (item.targetWidth !== item.srcWidth || item.targetHeight !== item.srcHeight)) {
        parts.push(`${item.srcWidth}×${item.srcHeight} → ${item.targetWidth}×${item.targetHeight}`);
      } else {
        parts.push(`${item.srcWidth}×${item.srcHeight}`);
      }
    }
    const outMime =
      item.outputMime || resolveOutputMime(item.inputMime, state.format, state.avifSupported);
    if (item.inputMime !== outMime) {
      parts.push(`${formatMimeLabel(item.inputMime)} → ${formatMimeLabel(outMime)}`);
    } else {
      parts.push(formatMimeLabel(item.inputMime));
    }

    parts.forEach((text, index) => {
      if (index > 0) {
        const sep = document.createElement('span');
        sep.setAttribute('aria-hidden', 'true');
        sep.textContent = '·';
        meta.appendChild(sep);
      }
      const span = document.createElement('span');
      span.textContent = text;
      meta.appendChild(span);
    });
    info.appendChild(meta);

    if (item.status === 'error' && item.errorMessage) {
      const errNote = document.createElement('div');
      errNote.className = 'item-error-note';
      errNote.textContent = item.errorMessage;
      info.appendChild(errNote);
    }

    // Original / New sizes
    const sizes = document.createElement('div');
    sizes.className = 'item-sizes';

    const origSpan = document.createElement('span');
    origSpan.className = 'size-orig';
    origSpan.textContent = formatBytes(item.originalSize);
    sizes.appendChild(origSpan);

    const newSpan = document.createElement('span');
    newSpan.className = 'size-new';
    newSpan.textContent = item.status === 'done' ? formatBytes(item.finalSize) : item.status === 'error' ? '—' : '...';
    sizes.appendChild(newSpan);

    if (item.status === 'done' && item.achievedQuality !== null && !item.keptOriginal) {
      const qSpan = document.createElement('span');
      qSpan.className = 'size-quality';
      qSpan.textContent = item.autoDownscaled ? `Q ${item.achievedQuality}% · downscaled` : `Q ${item.achievedQuality}%`;
      sizes.appendChild(qSpan);
    }

    // Status & delta
    const statusCol = document.createElement('div');
    statusCol.className = 'item-status';

    const delta = document.createElement('span');
    delta.className = 'delta-value';

    if (item.status === 'done') {
      const { percent } = calculateSavings(item.originalSize, item.finalSize);
      if (item.keptOriginal) {
        delta.textContent = '0%';
        delta.classList.add('is-neutral');
        statusCol.appendChild(delta);

        const badge = document.createElement('span');
        badge.className = 'optimal-badge';
        badge.textContent = item.underLimit ? 'Already under limit' : 'Original kept (already optimal)';
        statusCol.appendChild(badge);
      } else {
        if (percent > 0) {
          delta.textContent = `-${percent}%`;
          delta.classList.add('is-saved');
        } else if (percent < 0) {
          delta.textContent = `+${Math.abs(percent)}%`;
          delta.classList.add('is-larger');
        } else {
          delta.textContent = '0%';
          delta.classList.add('is-neutral');
        }
        statusCol.appendChild(delta);

        if (item.convertedForSizeLimit) {
          const convBadge = document.createElement('span');
          convBadge.className = 'optimal-badge is-converted';
          convBadge.textContent = 'Converted to WebP to meet KB limit';
          statusCol.appendChild(convBadge);
        }

        if (item.limitExceeded) {
          const warnBadge = document.createElement('span');
          warnBadge.className = 'optimal-badge is-warning';
          warnBadge.textContent = 'Smallest achievable size';
          statusCol.appendChild(warnBadge);
        }
      }
    } else if (item.status === 'error') {
      delta.textContent = 'Error';
      delta.classList.add('is-error');
      statusCol.appendChild(delta);
    } else {
      delta.textContent = 'Processing';
      delta.classList.add('is-pending');
      statusCol.appendChild(delta);
    }

    // Actions
    const actions = document.createElement('div');
    actions.className = 'item-actions';

    const compareBtn = document.createElement('button');
    compareBtn.type = 'button';
    compareBtn.className = 'row-compare';
    compareBtn.disabled = item.status !== 'done' || !item.outputUrl;
    compareBtn.setAttribute('aria-label', `Compare ${item.originalName}`);
    compareBtn.title = 'Compare original and compressed';
    compareBtn.appendChild(createCompareIcon());
    const cmpText = document.createElement('span');
    cmpText.textContent = 'Compare';
    compareBtn.appendChild(cmpText);
    compareBtn.addEventListener('click', () => openCompareModal(item.id, compareBtn));

    const downloadBtn = document.createElement('button');
    downloadBtn.type = 'button';
    downloadBtn.className = 'row-download';
    downloadBtn.disabled = item.status !== 'done' || !item.outputBlob;
    const downloadName = item.outputName || item.originalName;
    downloadBtn.setAttribute('aria-label', `Download ${downloadName}`);
    downloadBtn.title = `Download as ${downloadName}`;
    downloadBtn.appendChild(createDownloadIcon());
    const dlText = document.createElement('span');
    dlText.textContent = 'Download';
    downloadBtn.appendChild(dlText);
    downloadBtn.addEventListener('click', () => {
      if (item.outputBlob) {
        triggerBlobDownload(item.outputBlob, item.outputName || item.originalName);
      }
    });

    const removeBtn = document.createElement('button');
    removeBtn.type = 'button';
    removeBtn.className = 'row-remove';
    removeBtn.setAttribute('aria-label', `Remove ${item.originalName}`);
    removeBtn.title = `Remove ${item.originalName}`;
    removeBtn.appendChild(createCloseIcon());
    removeBtn.addEventListener('click', () => removeItem(item.id));

    actions.appendChild(compareBtn);
    actions.appendChild(downloadBtn);
    actions.appendChild(removeBtn);

    row.appendChild(thumbWrap);
    row.appendChild(info);
    row.appendChild(sizes);
    row.appendChild(statusCol);
    row.appendChild(actions);

    return row;
  }

  function renderQueue() {
    const fragment = document.createDocumentFragment();
    for (const item of state.items) {
      fragment.appendChild(renderItemElement(item));
    }
    queueList.replaceChildren(fragment);
    updateSummary();
  }

  function updateSingleRow(item) {
    const existing = queueList.querySelector(`[data-id="${item.id}"]`);
    if (existing) {
      existing.replaceWith(renderItemElement(item));
    } else {
      queueList.appendChild(renderItemElement(item));
    }
    if (state.compareItemId === item.id && item.status === 'done' && !compareModal.hidden) {
      populateCompareModal(item);
    }
    updateSummary();
  }

  function removeItem(id) {
    if (state.compareItemId === id) {
      closeCompareModal();
    }
    const index = state.items.findIndex((item) => item.id === id);
    if (index === -1) return;
    const [removed] = state.items.splice(index, 1);
    revokeItemUrls(removed);
    const el = queueList.querySelector(`[data-id="${id}"]`);
    if (el) el.remove();
    refreshOutputNames();
    updateSummary();
    if (state.items.length === 0) {
      showNotice('');
    }
  }

  function clearAll() {
    closeCompareModal();
    state.processingGen += 1;
    for (const item of state.items) {
      revokeItemUrls(item);
    }
    state.items = [];
    queueList.replaceChildren();
    showNotice('');
    updateSummary();
  }

  function setCompareSplit(percent) {
    const clamped = clampSplitPercent(percent);
    state.compareSplit = clamped;
    compareFrame.style.setProperty('--split', `${clamped}%`);
    compareHandle.setAttribute('aria-valuenow', String(Math.round(clamped)));
  }

  function getReadyCompareItems() {
    return state.items.filter((item) => item.status === 'done' && item.outputUrl);
  }

  function syncCompareNav(itemId) {
    const ready = getReadyCompareItems();
    const idx = ready.findIndex((i) => i.id === itemId);
    if (compareIndex) {
      compareIndex.textContent = ready.length > 0 && idx !== -1 ? `${idx + 1} / ${ready.length}` : '0 / 0';
    }
    if (comparePrevBtn) {
      comparePrevBtn.disabled = idx <= 0;
    }
    if (compareNextBtn) {
      compareNextBtn.disabled = idx === -1 || idx >= ready.length - 1;
    }
  }

  function stepCompareModal(delta) {
    if (compareModal.hidden || state.compareItemId === null) return;
    const ready = getReadyCompareItems();
    const idx = ready.findIndex((i) => i.id === state.compareItemId);
    if (idx === -1) return;
    const nextItem = ready[idx + delta];
    if (!nextItem) return;
    state.compareItemId = nextItem.id;
    populateCompareModal(nextItem);
  }

  function syncCompareZoomUI(item) {
    const isActual = state.compareZoom === 'actual';
    compareStage.classList.toggle('is-actual', isActual);
    compareStage.classList.toggle('is-fit', !isActual);
    zoomFitBtn.setAttribute('aria-checked', String(!isActual));
    zoomActualBtn.setAttribute('aria-checked', String(isActual));

    const itemMode = item && item.resizeMode ? item.resizeMode : 'fit';
    compareFrame.dataset.resizeMode = itemMode;

    if (isActual && item && item.srcWidth && item.srcHeight) {
      if (itemMode !== 'fit' && item.targetWidth && item.targetHeight) {
        compareAfterImg.style.width = `${item.targetWidth}px`;
        compareAfterImg.style.height = `${item.targetHeight}px`;
      } else {
        // Align compressed preview to original pixel dimensions for 1:1 artifact inspection
        compareAfterImg.style.width = `${item.srcWidth}px`;
        compareAfterImg.style.height = `${item.srcHeight}px`;
      }
    } else {
      compareAfterImg.style.width = '';
      compareAfterImg.style.height = '';
    }
  }

  function setCompareZoom(zoomMode) {
    state.compareZoom = zoomMode === 'actual' ? 'actual' : 'fit';
    const item = state.items.find((i) => i.id === state.compareItemId) || null;
    syncCompareZoomUI(item);
  }

  function populateCompareModal(item) {
    compareTitle.textContent = item.originalName;
    compareBeforeImg.src = item.thumbUrl || '';
    compareAfterImg.src = item.outputUrl || item.thumbUrl || '';

    const origDims = item.srcWidth && item.srcHeight ? `${item.srcWidth}×${item.srcHeight}` : '—';
    const newDims = item.targetWidth && item.targetHeight ? `${item.targetWidth}×${item.targetHeight}` : origDims;
    compareOrigMeta.textContent = `${formatMimeLabel(item.inputMime)} · ${origDims} · ${formatBytes(item.originalSize)}`;

    const qNote = item.achievedQuality !== null && !item.keptOriginal ? ` · Q ${item.achievedQuality}%` : '';
    compareNewMeta.textContent = `${formatMimeLabel(item.outputMime)} · ${newDims} · ${formatBytes(item.finalSize)}${qNote}`;

    const { percent } = calculateSavings(item.originalSize, item.finalSize);
    compareDelta.className = 'mono-value meta-delta';
    if (item.keptOriginal) {
      compareDelta.textContent = item.underLimit ? 'Already under limit' : 'Original kept';
      compareDelta.classList.add('is-neutral');
    } else if (percent > 0) {
      compareDelta.textContent = `-${percent}% saved`;
    } else if (percent < 0) {
      compareDelta.textContent = `+${Math.abs(percent)}% larger`;
      compareDelta.classList.add('is-larger');
    } else {
      compareDelta.textContent = '0% change';
      compareDelta.classList.add('is-neutral');
    }

    syncCompareNav(item.id);
    syncCompareZoomUI(item);
  }

  function openCompareModal(itemId, triggerEl) {
    const item = state.items.find((i) => i.id === itemId);
    if (!item || item.status !== 'done' || !item.outputUrl) return;
    state.compareItemId = item.id;
    state.lastCompareTrigger = triggerEl || null;
    state.compareZoom = 'fit';
    setCompareSplit(50);
    populateCompareModal(item);
    compareModal.hidden = false;
    document.body.classList.add('modal-open');
    compareCloseBtn.focus();
  }

  function closeCompareModal() {
    if (compareModal.hidden) return;
    compareModal.hidden = true;
    document.body.classList.remove('modal-open');
    compareBeforeImg.removeAttribute('src');
    compareAfterImg.removeAttribute('src');
    compareAfterImg.style.width = '';
    compareAfterImg.style.height = '';
    compareFrame.dataset.resizeMode = 'fit';
    state.compareItemId = null;
    if (state.lastCompareTrigger && typeof state.lastCompareTrigger.focus === 'function') {
      state.lastCompareTrigger.focus();
    }
    state.lastCompareTrigger = null;
  }

  function drawSourceToCanvas(source, layout, outputMime, padFill = 'white', usePadFill = false, srcRect = null) {
    const canvas = document.createElement('canvas');
    canvas.width = layout.width;
    canvas.height = layout.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Canvas 2D context unavailable');
    }
    if (outputMime === 'image/jpeg') {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, layout.width, layout.height);
    } else if (usePadFill) {
      if (padFill === 'white') {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, layout.width, layout.height);
      } else if (padFill === 'black') {
        ctx.fillStyle = '#000000';
        ctx.fillRect(0, 0, layout.width, layout.height);
      }
    }
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    const sx = srcRect ? srcRect.sx : layout.sx;
    const sy = srcRect ? srcRect.sy : layout.sy;
    const sw = srcRect ? srcRect.sw : layout.sw;
    const sh = srcRect ? srcRect.sh : layout.sh;
    ctx.drawImage(
      source,
      sx,
      sy,
      sw,
      sh,
      layout.dx,
      layout.dy,
      layout.dw,
      layout.dh
    );
    return canvas;
  }

  async function renderDecodedToCanvas(decoded, layout, outputMime, padFill = 'white', usePadFill = false) {
    if (!decoded.isSvg) {
      return drawSourceToCanvas(decoded.source, layout, outputMime, padFill, usePadFill);
    }
    // Scale the vector SVG markup to exact target raster density so curves remain sharp
    const scaleX = layout.dw / Math.max(1, layout.sw);
    const scaleY = layout.dh / Math.max(1, layout.sh);
    const rasterW = Math.max(1, Math.round(decoded.width * scaleX));
    const rasterH = Math.max(1, Math.round(decoded.height * scaleY));
    const sizedMarkup = buildSizedSvgMarkup(decoded.svgText, rasterW, rasterH, decoded.svgMeta);
    const loaded = await loadSvgImageFromMarkup(sizedMarkup);
    try {
      const srcRect = {
        sx: Math.round(layout.sx * scaleX),
        sy: Math.round(layout.sy * scaleY),
        sw: Math.max(1, Math.round(layout.sw * scaleX)),
        sh: Math.max(1, Math.round(layout.sh * scaleY)),
      };
      return drawSourceToCanvas(loaded.img, layout, outputMime, padFill, usePadFill, srcRect);
    } finally {
      loaded.cleanup();
    }
  }

  async function processItem(item, generation) {
    const isExactSizeMode = state.mode === 'size' && state.targetKB !== null;
    const targetBytes = isExactSizeMode ? state.targetKB * 1024 : null;

    let decoded = null;
    try {
      decoded = await decodeImageFile(item.file, item.inputMime);
      if (generation !== state.processingGen) {
        decoded.cleanup();
        return;
      }

      if (!item.srcWidth || !item.srcHeight) {
        item.srcWidth = decoded.width;
        item.srcHeight = decoded.height;
      }

      const allowUpscale = Boolean(decoded.isSvg);
      const effectiveMode =
        state.maxWidth !== null && state.maxHeight !== null ? state.resizeMode : 'fit';
      const initialLayout = computeResizeLayout(
        decoded.width,
        decoded.height,
        state.maxWidth,
        state.maxHeight,
        effectiveMode,
        allowUpscale
      );
      const usePadFill = initialLayout.exactBounds && effectiveMode === 'pad';

      let outputMime;
      let convertedForSizeLimit = false;
      let autoDownscaled = false;
      let achievedQuality = null;
      let keptOriginal = false;
      let underLimit = false;
      let limitExceeded = false;
      let targetWidth = initialLayout.width;
      let targetHeight = initialLayout.height;
      let finalBlob = null;

      if (isExactSizeMode) {
        const desiredMime = resolveOutputMime(item.inputMime, state.format, state.avifSupported);
        const dimensionsUnchanged = !initialLayout.resized && !initialLayout.exactBounds;
        const formatUnchanged = desiredMime === item.inputMime;

        // Already under limit check (keeps original raster untouched, including PNG under limit)
        if (
          !decoded.isSvg &&
          item.originalSize <= targetBytes &&
          formatUnchanged &&
          dimensionsUnchanged
        ) {
          decoded.cleanup();
          decoded = null;
          outputMime = item.inputMime;
          finalBlob = item.file;
          keptOriginal = true;
          underLimit = true;
        } else {
          const resolved = resolveExactSizeFormat(
            item.inputMime,
            state.format,
            state.avifSupported
          );
          outputMime = resolved.outputMime;
          convertedForSizeLimit = resolved.convertedForSizeLimit && item.inputMime === 'image/png';

          let currentW = initialLayout.width;
          let currentH = initialLayout.height;
          let attempts = 0;
          const maxDownscaleSteps = 12;

          while (attempts <= maxDownscaleSteps) {
            if (generation !== state.processingGen) {
              decoded.cleanup();
              return;
            }
            const stepLayout = computeResizeLayout(
              decoded.width,
              decoded.height,
              currentW,
              currentH,
              effectiveMode,
              allowUpscale
            );
            const canvas = await renderDecodedToCanvas(
              decoded,
              stepLayout,
              outputMime,
              state.padFill,
              usePadFill
            );
            if (generation !== state.processingGen) {
              decoded.cleanup();
              return;
            }
            const searchResult = await searchQualityForTargetSize({
              targetBytes,
              encodeAtQuality: (q) => canvasToBlobAsync(canvas, outputMime, q),
              minQuality: 0.05,
              maxQuality: 1.0,
              iterations: 8,
              shouldAbort: () => generation !== state.processingGen,
            });

            if (searchResult.aborted || generation !== state.processingGen) {
              decoded.cleanup();
              return;
            }

            finalBlob = searchResult.blob;
            achievedQuality = Math.round(searchResult.quality * 100);
            targetWidth = stepLayout.width;
            targetHeight = stepLayout.height;

            if (searchResult.fitted) {
              break;
            }

            const nextDims = computeDownscaledDimensions(currentW, currentH, 0.85, 16);
            if (!nextDims.changed || attempts === maxDownscaleSteps) {
              limitExceeded = true;
              break;
            }
            currentW = nextDims.width;
            currentH = nextDims.height;
            autoDownscaled = true;
            attempts += 1;
          }

          decoded.cleanup();
          decoded = null;
        }
      } else {
        outputMime = resolveOutputMime(item.inputMime, state.format, state.avifSupported);
        const qualityRatio = Math.max(0.01, Math.min(1, state.quality / 100));
        const canvas = await renderDecodedToCanvas(
          decoded,
          initialLayout,
          outputMime,
          state.padFill,
          usePadFill
        );
        const isSvgInput = decoded.isSvg;
        decoded.cleanup();
        decoded = null;

        if (generation !== state.processingGen) {
          return;
        }

        const encodedBlob = await canvasToBlobAsync(canvas, outputMime, qualityRatio);
        if (generation !== state.processingGen) {
          return;
        }

        const evaluation =
          initialLayout.exactBounds || isSvgInput
            ? { keepOriginal: false, finalSize: encodedBlob.size }
            : evaluateCompressionResult({
                originalSize: item.originalSize,
                encodedSize: encodedBlob.size,
                inputMime: item.inputMime,
                outputMime,
                srcWidth: item.srcWidth || targetWidth,
                srcHeight: item.srcHeight || targetHeight,
                targetWidth,
                targetHeight,
              });

        finalBlob = evaluation.keepOriginal ? item.file : encodedBlob;
        keptOriginal = evaluation.keepOriginal;
      }

      const itemIndex = Math.max(1, state.items.indexOf(item) + 1);
      const finalName = buildOutputFilename(
        item.originalName,
        outputMime,
        item.inputMime,
        keptOriginal,
        {
          pattern: state.filenamePattern,
          index: itemIndex,
          total: state.items.length,
          width: targetWidth,
          height: targetHeight,
        }
      );

      if (item.outputUrl) {
        URL.revokeObjectURL(item.outputUrl);
      }

      item.targetWidth = targetWidth;
      item.targetHeight = targetHeight;
      item.resizeMode = effectiveMode;
      item.outputMime = outputMime;
      item.outputBlob = finalBlob;
      item.outputUrl = URL.createObjectURL(finalBlob);
      item.outputName = finalName;
      item.finalSize = finalBlob.size;
      item.keptOriginal = keptOriginal;
      item.underLimit = underLimit;
      item.convertedForSizeLimit = convertedForSizeLimit;
      item.autoDownscaled = autoDownscaled;
      item.achievedQuality = achievedQuality;
      item.limitExceeded = limitExceeded;
      item.status = 'done';
      item.errorMessage = '';

      updateSingleRow(item);
      updateNamingPreview();
      updateSrcsetPreview();
    } catch (err) {
      if (decoded) decoded.cleanup();
      if (generation !== state.processingGen) return;
      item.status = 'error';
      item.errorMessage = err instanceof Error ? err.message : 'Processing failed';
      item.outputBlob = null;
      item.finalSize = 0;
      item.keptOriginal = false;
      item.underLimit = false;
      item.convertedForSizeLimit = false;
      item.autoDownscaled = false;
      item.achievedQuality = null;
      item.limitExceeded = false;
      updateSingleRow(item);
    }
  }

  async function processQueue(itemsToProcess) {
    const generation = state.processingGen;
    for (const item of itemsToProcess) {
      if (generation !== state.processingGen) return;
      if (!state.items.includes(item)) continue;
      await processItem(item, generation);
      // Yield to browser paint loop between items for responsive large batches
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  }

  function reprocessAll() {
    if (state.items.length === 0) return;
    state.processingGen += 1;
    for (const item of state.items) {
      if (item.outputUrl) {
        URL.revokeObjectURL(item.outputUrl);
        item.outputUrl = null;
      }
      item.outputBlob = null;
      item.status = 'pending';
      item.keptOriginal = false;
      item.underLimit = false;
      item.convertedForSizeLimit = false;
      item.autoDownscaled = false;
      item.achievedQuality = null;
      item.limitExceeded = false;
      item.errorMessage = '';
    }
    renderQueue();
    processQueue([...state.items]);
  }

  function addFiles(rawFiles) {
    const fileList = Array.from(rawFiles || []);
    if (fileList.length === 0) return;

    const accepted = [];
    let skippedCount = 0;

    for (const entry of fileList) {
      const isWrapped = entry && typeof entry === 'object' && 'file' in entry && entry.file;
      const file = isWrapped ? entry.file : entry;
      const rawRelativePath = isWrapped ? entry.relativePath : file?.webkitRelativePath || '';
      const relativeDir = extractRelativeDir(rawRelativePath);

      const mime = detectImageMime(file);
      if (!mime) {
        skippedCount += 1;
        continue;
      }
      const item = {
        id: state.nextId++,
        file,
        originalName: file.name,
        relativeDir,
        inputMime: mime,
        outputMime: resolveOutputMime(mime, state.format, state.avifSupported),
        originalSize: file.size,
        finalSize: 0,
        srcWidth: 0,
        srcHeight: 0,
        targetWidth: 0,
        targetHeight: 0,
        thumbUrl: URL.createObjectURL(file),
        outputUrl: null,
        outputBlob: null,
        outputName: file.name,
        resizeMode: 'fit',
        keptOriginal: false,
        underLimit: false,
        convertedForSizeLimit: false,
        autoDownscaled: false,
        achievedQuality: null,
        limitExceeded: false,
        status: 'pending',
        errorMessage: '',
      };
      state.items.push(item);
      accepted.push(item);
    }

    if (skippedCount > 0) {
      showNotice(
        `Skipped ${skippedCount} unsupported ${skippedCount === 1 ? 'file' : 'files'}. Only JPG, PNG, WebP, AVIF, and SVG images are supported.`,
        'warning'
      );
    } else {
      showNotice('');
    }

    if (accepted.length === 0) return;

    refreshOutputNames();
    renderQueue();
    processQueue(accepted);
  }

  async function encodeSrcsetVariant(decoded, item, variantWidth, outMime) {
    const layout = computeResizeLayout(
      decoded.width,
      decoded.height,
      variantWidth,
      null,
      'fit',
      Boolean(decoded.isSvg)
    );
    const canvas = await renderDecodedToCanvas(decoded, layout, outMime, state.padFill, false);
    if (state.mode === 'size' && state.targetKB !== null) {
      const targetBytes = state.targetKB * 1024;
      const searchResult = await searchQualityForTargetSize({
        targetBytes,
        encodeAtQuality: (q) => canvasToBlobAsync(canvas, outMime, q),
        minQuality: 0.05,
        maxQuality: 1.0,
        iterations: 8,
      });
      return { blob: searchResult.blob, width: layout.width, height: layout.height };
    }
    const qualityRatio = Math.max(0.01, Math.min(1, state.quality / 100));
    const blob = await canvasToBlobAsync(canvas, outMime, qualityRatio);
    return { blob, width: layout.width, height: layout.height };
  }

  async function downloadAllAsZip() {
    const readyItems = state.items.filter((item) => item.status === 'done' && item.outputBlob);
    if (readyItems.length === 0 || state.isZipping) return;

    const JSZipCtor = window.JSZip;
    if (typeof JSZipCtor !== 'function') {
      showNotice(
        'JSZip is unavailable. Refresh the page or download files individually.',
        'error'
      );
      return;
    }

    state.isZipping = true;
    updateSummary();

    try {
      refreshOutputNames();
      const zip = new JSZipCtor();
      const usedNames = new Set();

      if (state.srcsetEnabled) {
        const requestedWidths = parseSrcsetWidths(state.srcsetWidths);
        const snippetEntries = [];
        const total = state.items.length;

        for (const item of readyItems) {
          let decoded = null;
          try {
            decoded = await decodeImageFile(item.file, item.inputMime);
            const itemIndex = Math.max(1, state.items.indexOf(item) + 1);
            const outMime =
              state.mode === 'size' && state.targetKB !== null
                ? resolveExactSizeFormat(item.inputMime, state.format, state.avifSupported)
                    .outputMime
                : resolveOutputMime(item.inputMime, state.format, state.avifSupported);
            const widths = selectSrcsetWidthsForItem(
              requestedWidths,
              decoded.width,
              decoded.isSvg
            );
            const variants = [];

            for (const targetW of widths) {
              const encoded = await encodeSrcsetVariant(decoded, item, targetW, outMime);
              const variantName = buildSrcsetVariantFilename(
                item.originalName,
                encoded.width,
                outMime,
                item.inputMime,
                {
                  pattern: state.filenamePattern,
                  index: itemIndex,
                  total,
                  width: encoded.width,
                  height: encoded.height,
                }
              );
              const targetPath = buildOutputZipPath(variantName, item.relativeDir);
              const safePath = deduplicateFilename(targetPath, usedNames);
              zip.file(safePath, encoded.blob);
              variants.push({ zipPath: safePath, width: encoded.width });
            }

            const dotIdx = item.originalName.lastIndexOf('.');
            const altStem =
              dotIdx > 0 ? item.originalName.slice(0, dotIdx) : item.originalName;
            snippetEntries.push({
              alt: altStem.replace(/[-_]+/g, ' ').trim() || 'image',
              variants,
            });
          } finally {
            if (decoded) decoded.cleanup();
          }
        }

        const safeSnippetName = deduplicateFilename('srcset.txt', usedNames);
        zip.file(safeSnippetName, buildSrcsetHtmlSnippets(snippetEntries));
      } else {
        for (const item of readyItems) {
          const targetPath = buildOutputZipPath(
            item.outputName || item.originalName,
            item.relativeDir
          );
          const safePath = deduplicateFilename(targetPath, usedNames);
          zip.file(safePath, item.outputBlob);
        }
      }

      const zipBlob = await zip.generateAsync({
        type: 'blob',
        compression: 'STORE',
      });
      triggerBlobDownload(zipBlob, 'tinybatch-compressed.zip');
    } catch (err) {
      showNotice(
        `Could not create ZIP archive: ${err instanceof Error ? err.message : 'Unknown error'}`,
        'error'
      );
    } finally {
      state.isZipping = false;
      updateSummary();
    }
  }

  function updateQualityHint() {
    if (state.format === 'image/png') {
      qualityHint.textContent = 'Lossless PNG ignores quality (applies to JPEG/WebP)';
      sizeHint.textContent = 'Oversized PNGs auto-convert to WebP to meet KB limit';
    } else if (state.format === 'image/avif') {
      qualityHint.textContent = 'Applies quality curve to AVIF encoding';
      sizeHint.textContent = 'Finds highest AVIF quality under limit; downscales if needed';
    } else if (state.format === 'original') {
      qualityHint.textContent = state.avifSupported
        ? 'Applies to JPEG, WebP, and AVIF encoding'
        : 'Applies to JPEG and WebP encoding';
      sizeHint.textContent = 'Finds highest quality under limit; oversized PNGs use WebP';
    } else {
      qualityHint.textContent = state.avifSupported
        ? 'Applies to JPEG, WebP, and AVIF encoding'
        : 'Applies to JPEG and WebP encoding';
      sizeHint.textContent = 'Finds highest quality under limit; downscales if needed';
    }
  }

  function computeItemOutputName(item, index, total) {
    const outMime =
      item.outputMime || resolveOutputMime(item.inputMime, state.format, state.avifSupported);
    return buildOutputFilename(item.originalName, outMime, item.inputMime, item.keptOriginal, {
      pattern: state.filenamePattern,
      index,
      total,
      width: item.targetWidth || item.srcWidth || 0,
      height: item.targetHeight || item.srcHeight || 0,
    });
  }

  function syncNamingPresetButtons() {
    const activePattern = (state.filenamePattern || '').trim() || '{name}';
    namingPresetButtons.forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.pattern === activePattern);
    });
  }

  function updateNamingPreview() {
    if (!namingPreview) return;
    if (state.items.length > 0) {
      const first = state.items[0];
      const outName = computeItemOutputName(first, 1, state.items.length);
      namingPreview.textContent = `${first.originalName} → ${outName}`;
      return;
    }
    const sampleOutMime =
      state.format === 'original'
        ? 'image/jpeg'
        : resolveOutputMime('image/jpeg', state.format, state.avifSupported);
    const sampleName = buildOutputFilename('photo.jpg', sampleOutMime, 'image/jpeg', false, {
      pattern: state.filenamePattern,
      index: 1,
      total: 1,
      width: state.maxWidth || 1200,
      height: state.maxHeight || 800,
    });
    namingPreview.textContent = `photo.jpg → ${sampleName}`;
  }

  function syncSrcsetUI() {
    if (srcsetToggleBtn) {
      srcsetToggleBtn.dataset.active = String(state.srcsetEnabled);
    }
    if (srcsetEnableToggle) {
      srcsetEnableToggle.checked = state.srcsetEnabled;
    }
    const parsedWidths = parseSrcsetWidths(state.srcsetWidths);
    const normalizedText = formatSrcsetWidthsText(parsedWidths);
    srcsetPresetButtons.forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.srcsetPreset === normalizedText);
    });
    updateSrcsetPreview();
    updateSummary();
  }

  function formatSrcsetWidthsText(widths) {
    return widths.join(', ');
  }

  function updateSrcsetPreview() {
    if (!srcsetPreview) return;
    const requested = parseSrcsetWidths(state.srcsetWidths);
    const sampleItem = state.items[0] || null;
    const sampleName = sampleItem ? sampleItem.originalName : 'photo.jpg';
    const sampleInputMime = sampleItem ? sampleItem.inputMime : 'image/jpeg';
    const sampleOutMime = sampleItem
      ? sampleItem.outputMime ||
        resolveOutputMime(sampleItem.inputMime, state.format, state.avifSupported)
      : resolveOutputMime('image/jpeg', state.format, state.avifSupported);
    const sampleSrcWidth = sampleItem && sampleItem.srcWidth ? sampleItem.srcWidth : 1920;
    const sampleIsSvg = sampleInputMime === 'image/svg+xml';
    const effectiveWidths = selectSrcsetWidthsForItem(requested, sampleSrcWidth, sampleIsSvg);
    const variantNames = effectiveWidths.map((w) =>
      buildSrcsetVariantFilename(sampleName, w, sampleOutMime, sampleInputMime, {
        pattern: state.filenamePattern,
        index: 1,
        total: Math.max(1, state.items.length),
        width: w,
        height:
          sampleItem && sampleItem.srcWidth && sampleItem.srcHeight
            ? Math.max(1, Math.round((w * sampleItem.srcHeight) / sampleItem.srcWidth))
            : Math.round(w * 0.67),
      })
    );
    const statePrefix = state.srcsetEnabled ? '' : 'Disabled · ';
    srcsetPreview.textContent = `${statePrefix}${sampleName} → ${variantNames.join(', ')} + srcset.txt`;
  }

  function refreshOutputNames() {
    const total = state.items.length;
    state.items.forEach((item, idx) => {
      const nextName = computeItemOutputName(item, idx + 1, total);
      item.outputName = nextName;
      const dlBtn = queueList.querySelector(`[data-id="${item.id}"] .row-download`);
      if (dlBtn) {
        dlBtn.setAttribute('aria-label', `Download ${nextName}`);
        dlBtn.title = `Download as ${nextName}`;
      }
    });
    syncNamingPresetButtons();
    updateNamingPreview();
    updateSrcsetPreview();
  }

  function syncResizeModeUI() {
    const hasBoth = state.maxWidth !== null && state.maxHeight !== null;
    if (resizeModeRow) {
      resizeModeRow.dataset.enabled = String(hasBoth);
    }
    resizeModeButtons.forEach((btn) => {
      const btnMode = btn.dataset.resizeMode || 'fit';
      btn.disabled = !hasBoth;
      btn.setAttribute('aria-checked', String(btnMode === state.resizeMode));
    });
    if (padFillGroup) {
      padFillGroup.hidden = !(hasBoth && state.resizeMode === 'pad');
    }
    padFillButtons.forEach((btn) => {
      const btnFill = btn.dataset.padFill || 'white';
      btn.setAttribute('aria-checked', String(btnFill === state.padFill));
    });
    if (resizeHint) {
      if (!hasBoth) {
        resizeHint.textContent = 'Preserves aspect ratio; never upscales';
      } else if (state.resizeMode === 'crop') {
        resizeHint.textContent = 'Center-crops to exact W × H without stretching';
      } else if (state.resizeMode === 'pad') {
        if (state.padFill === 'transparent' && state.format === 'image/jpeg') {
          resizeHint.textContent = 'Pads exact W × H (JPEG fills transparent with white)';
        } else if (state.padFill === 'transparent') {
          resizeHint.textContent = 'Pads exact W × H (transparent; white for JPEG)';
        } else if (state.padFill === 'black') {
          resizeHint.textContent = 'Pads exact W × H with black background';
        } else {
          resizeHint.textContent = 'Pads exact W × H with white background';
        }
      } else {
        resizeHint.textContent = 'Fits inside W × H; preserves aspect ratio';
      }
    }
  }

  function saveSettings() {
    try {
      localStorage.setItem(
        SETTINGS_STORAGE_KEY,
        JSON.stringify({
          mode: state.mode,
          quality: state.quality,
          targetKB: state.targetKB,
          format: state.format,
          maxWidth: state.maxWidth,
          maxHeight: state.maxHeight,
          resizeMode: state.resizeMode,
          padFill: state.padFill,
          filenamePattern: state.filenamePattern,
          srcsetEnabled: state.srcsetEnabled,
          srcsetWidths: state.srcsetWidths,
        })
      );
    } catch {
      // Ignore storage restrictions
    }
    syncResetButton();
  }

  function syncResetButton() {
    if (!resetDefaultsBtn) return;
    resetDefaultsBtn.hidden = !settingsDifferFromDefaults(state);
  }

  function syncPresetButtons() {
    presetButtons.forEach((btn) => {
      const kb = Number(btn.dataset.kb);
      btn.classList.toggle('is-active', state.targetKB === kb);
    });
  }

  function syncDimPresetButtons() {
    dimPresetButtons.forEach((btn) => {
      const dim = Number(btn.dataset.dim);
      btn.classList.toggle('is-active', state.maxWidth === dim && state.maxHeight === null);
    });
  }

  function applySettingsToUI() {
    modeQualityBtn.setAttribute('aria-checked', String(state.mode === 'quality'));
    modeSizeBtn.setAttribute('aria-checked', String(state.mode === 'size'));
    qualityModePanel.hidden = state.mode !== 'quality';
    sizeModePanel.hidden = state.mode !== 'size';

    qualitySlider.value = String(state.quality);
    qualityValue.textContent = `${state.quality}%`;

    targetSizeInput.value = String(state.targetKB);
    syncPresetButtons();

    formatButtons.forEach((btn) => {
      const btnFmt = btn.dataset.format || 'original';
      btn.setAttribute('aria-checked', String(btnFmt === state.format));
    });

    maxWidthInput.value = state.maxWidth !== null ? String(state.maxWidth) : '';
    maxHeightInput.value = state.maxHeight !== null ? String(state.maxHeight) : '';
    syncDimPresetButtons();
    syncResizeModeUI();

    if (filenamePatternInput) {
      filenamePatternInput.value = state.filenamePattern || '{name}';
    }
    if (srcsetWidthsInput) {
      srcsetWidthsInput.value = state.srcsetWidths || DEFAULT_SETTINGS.srcsetWidths;
    }
    syncSrcsetUI();
    refreshOutputNames();

    updateQualityHint();
    syncResetButton();
  }

  // Restore saved compression settings on boot
  try {
    const rawSettings = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (rawSettings) {
      const parsed = normalizeStoredSettings(JSON.parse(rawSettings));
      Object.assign(state, parsed);
    }
  } catch {
    Object.assign(state, DEFAULT_SETTINGS);
  }
  applySettingsToUI();

  // Feature-detect native browser Canvas AVIF encoding
  detectAvifEncodeSupport().then((supported) => {
    state.avifSupported = supported;
    if (formatAvifBtn) {
      formatAvifBtn.hidden = !supported;
    }
    if (!supported && state.format === 'image/avif') {
      state.format = 'original';
      applySettingsToUI();
      saveSettings();
      reprocessAll();
      return;
    }
    updateQualityHint();
    updateSrcsetPreview();
  });

  function setCompressionMode(nextMode) {
    const resolved = nextMode === 'size' ? 'size' : 'quality';
    if (resolved === state.mode) return;
    state.mode = resolved;
    modeQualityBtn.setAttribute('aria-checked', String(resolved === 'quality'));
    modeSizeBtn.setAttribute('aria-checked', String(resolved === 'size'));
    qualityModePanel.hidden = resolved !== 'quality';
    sizeModePanel.hidden = resolved !== 'size';
    updateQualityHint();
    saveSettings();
    reprocessAll();
  }

  // Event listeners
  themeToggle.addEventListener('click', () => {
    const current = root.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
    applyTheme(current === 'dark' ? 'light' : 'dark');
  });

  function handleFolderEntries(entries) {
    const hasSupported = entries.some((entry) => {
      const file = entry && typeof entry === 'object' && 'file' in entry && entry.file ? entry.file : entry;
      return Boolean(detectImageMime(file));
    });
    if (entries.length === 0 || !hasSupported) {
      showNotice(
        'No supported JPG, PNG, WebP, AVIF, or SVG images found in selected folder.',
        'warning'
      );
      showToast('No supported images found in folder');
      return;
    }
    if (toastEl) {
      clearTimeout(state.toastTimer);
      toastEl.hidden = true;
    }
    addFiles(entries);
  }

  // Prevent programmatic clicks on hidden inputs from bubbling back to dropZone
  fileInput.addEventListener('click', (event) => {
    event.stopPropagation();
  });

  folderInput.addEventListener('click', (event) => {
    event.stopPropagation();
  });

  selectFilesBtn.addEventListener('click', (event) => {
    event.stopPropagation();
    fileInput.click();
  });

  selectFolderBtn.addEventListener('click', async (event) => {
    event.stopPropagation();
    if (typeof window.showDirectoryPicker === 'function') {
      try {
        const dirHandle = await window.showDirectoryPicker({ mode: 'read' });
        const entries = await readFilesFromDirectoryHandle(dirHandle);
        handleFolderEntries(entries);
      } catch (err) {
        if (err && err.name === 'AbortError') {
          return;
        }
        if (err && err.name === 'SecurityError') {
          folderInput.click();
          return;
        }
        showNotice('Could not open the selected folder.', 'error');
      }
      return;
    }
    folderInput.click();
  });

  dropZone.addEventListener('click', () => {
    fileInput.click();
  });

  dropZone.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      fileInput.click();
    }
  });

  fileInput.addEventListener('change', () => {
    addFiles(fileInput.files);
    fileInput.value = '';
  });

  folderInput.addEventListener('change', () => {
    const files = Array.from(folderInput.files || []);
    folderInput.value = '';
    handleFolderEntries(files);
  });

  ['dragenter', 'dragover'].forEach((evtName) => {
    dropZone.addEventListener(evtName, (event) => {
      event.preventDefault();
      event.stopPropagation();
      dropZone.classList.add('is-dragover');
    });
  });

  ['dragleave', 'drop'].forEach((evtName) => {
    dropZone.addEventListener(evtName, (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (evtName === 'dragleave' && dropZone.contains(event.relatedTarget)) {
        return;
      }
      dropZone.classList.remove('is-dragover');
    });
  });

  dropZone.addEventListener('drop', async (event) => {
    if (!event.dataTransfer) return;
    const files = await readFilesFromDataTransfer(event.dataTransfer);
    addFiles(files);
  });

  modeQualityBtn.addEventListener('click', () => setCompressionMode('quality'));
  modeSizeBtn.addEventListener('click', () => setCompressionMode('size'));

  qualitySlider.addEventListener('input', () => {
    const value = Number(qualitySlider.value);
    state.quality = value;
    qualityValue.textContent = `${value}%`;
    saveSettings();
  });

  qualitySlider.addEventListener('change', () => {
    saveSettings();
    reprocessAll();
  });

  function applyTargetKB(rawValue, immediate = false) {
    clearTimeout(state.sizeTimer);
    const run = () => {
      const nextKB = parseTargetSizeKB(rawValue);
      if (nextKB === null) return;
      const changed = nextKB !== state.targetKB;
      state.targetKB = nextKB;
      syncPresetButtons();
      saveSettings();
      if (changed && state.mode === 'size') {
        reprocessAll();
      }
    };
    if (immediate) {
      run();
    } else {
      state.sizeTimer = setTimeout(run, 260);
    }
  }

  targetSizeInput.addEventListener('input', () => {
    applyTargetKB(targetSizeInput.value, false);
  });

  targetSizeInput.addEventListener('change', () => {
    applyTargetKB(targetSizeInput.value, true);
  });

  presetButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      const kb = Number(btn.dataset.kb);
      if (!Number.isFinite(kb) || kb <= 0) return;
      targetSizeInput.value = String(kb);
      applyTargetKB(kb, true);
    });
  });

  formatButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      const nextFormat = btn.dataset.format || 'original';
      if (nextFormat === state.format) return;
      state.format = nextFormat;
      formatButtons.forEach((other) => {
        other.setAttribute('aria-checked', String(other === btn));
      });
      updateQualityHint();
      syncResizeModeUI();
      refreshOutputNames();
      saveSettings();
      reprocessAll();
    });
  });

  function applyDimensions(nextW, nextH) {
    clearTimeout(state.resizeTimer);
    const changed = nextW !== state.maxWidth || nextH !== state.maxHeight;
    state.maxWidth = nextW;
    state.maxHeight = nextH;
    syncDimPresetButtons();
    syncResizeModeUI();
    saveSettings();
    if (changed) {
      reprocessAll();
    }
  }

  function scheduleDimensionReprocess() {
    clearTimeout(state.resizeTimer);
    state.resizeTimer = setTimeout(() => {
      const nextW = parseDimensionLimit(maxWidthInput.value);
      const nextH = parseDimensionLimit(maxHeightInput.value);
      applyDimensions(nextW, nextH);
    }, 220);
  }

  maxWidthInput.addEventListener('input', scheduleDimensionReprocess);
  maxHeightInput.addEventListener('input', scheduleDimensionReprocess);
  maxWidthInput.addEventListener('change', scheduleDimensionReprocess);
  maxHeightInput.addEventListener('change', scheduleDimensionReprocess);

  dimPresetButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      const dim = Number(btn.dataset.dim);
      if (!Number.isFinite(dim) || dim <= 0) return;
      maxWidthInput.value = String(dim);
      maxHeightInput.value = '';
      applyDimensions(dim, null);
    });
  });

  if (clearDimsBtn) {
    clearDimsBtn.addEventListener('click', () => {
      maxWidthInput.value = '';
      maxHeightInput.value = '';
      applyDimensions(null, null);
    });
  }

  resizeModeButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      if (btn.disabled) return;
      const nextMode = btn.dataset.resizeMode || 'fit';
      if (!ALLOWED_RESIZE_MODES.has(nextMode) || nextMode === state.resizeMode) return;
      state.resizeMode = nextMode;
      syncResizeModeUI();
      saveSettings();
      if (state.maxWidth !== null && state.maxHeight !== null) {
        reprocessAll();
      }
    });
  });

  padFillButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      const nextFill = btn.dataset.padFill || 'white';
      if (!ALLOWED_PAD_FILLS.has(nextFill) || nextFill === state.padFill) return;
      state.padFill = nextFill;
      syncResizeModeUI();
      saveSettings();
      if (state.maxWidth !== null && state.maxHeight !== null && state.resizeMode === 'pad') {
        reprocessAll();
      }
    });
  });

  if (namingToggleBtn && namingBar) {
    namingToggleBtn.addEventListener('click', () => {
      const willOpen = namingBar.hidden;
      namingBar.hidden = !willOpen;
      namingToggleBtn.setAttribute('aria-expanded', String(willOpen));
      if (willOpen && filenamePatternInput) {
        updateNamingPreview();
        filenamePatternInput.focus();
      }
    });
  }

  function applyFilenamePattern(rawPattern) {
    const nextPattern = String(rawPattern || '').trim().slice(0, 120) || '{name}';
    state.filenamePattern = nextPattern;
    saveSettings();
    refreshOutputNames();
  }

  if (filenamePatternInput) {
    filenamePatternInput.addEventListener('input', () => {
      applyFilenamePattern(filenamePatternInput.value);
    });
    filenamePatternInput.addEventListener('change', () => {
      const normalized = filenamePatternInput.value.trim().slice(0, 120) || '{name}';
      filenamePatternInput.value = normalized;
      applyFilenamePattern(normalized);
    });
  }

  tokenButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      const token = btn.dataset.token || '';
      if (!token || !filenamePatternInput) return;
      const start = filenamePatternInput.selectionStart;
      const end = filenamePatternInput.selectionEnd;
      const current = filenamePatternInput.value;
      if (typeof start === 'number' && typeof end === 'number') {
        filenamePatternInput.value = `${current.slice(0, start)}${token}${current.slice(end)}`;
        const caret = start + token.length;
        filenamePatternInput.focus();
        filenamePatternInput.setSelectionRange(caret, caret);
      } else {
        filenamePatternInput.value = `${current}${token}`;
        filenamePatternInput.focus();
      }
      applyFilenamePattern(filenamePatternInput.value);
    });
  });

  namingPresetButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      const pattern = btn.dataset.pattern || '{name}';
      if (filenamePatternInput) {
        filenamePatternInput.value = pattern;
      }
      applyFilenamePattern(pattern);
    });
  });

  if (srcsetToggleBtn && srcsetBar) {
    srcsetToggleBtn.addEventListener('click', () => {
      const willOpen = srcsetBar.hidden;
      srcsetBar.hidden = !willOpen;
      srcsetToggleBtn.setAttribute('aria-expanded', String(willOpen));
      if (willOpen) {
        syncSrcsetUI();
        if (srcsetWidthsInput) srcsetWidthsInput.focus();
      }
    });
  }

  if (srcsetEnableToggle) {
    srcsetEnableToggle.addEventListener('change', () => {
      state.srcsetEnabled = srcsetEnableToggle.checked;
      syncSrcsetUI();
      saveSettings();
    });
  }

  if (srcsetWidthsInput) {
    srcsetWidthsInput.addEventListener('input', () => {
      state.srcsetWidths = srcsetWidthsInput.value.trim().slice(0, 120) || DEFAULT_SETTINGS.srcsetWidths;
      syncSrcsetUI();
      saveSettings();
    });
    srcsetWidthsInput.addEventListener('change', () => {
      const normalized = formatSrcsetWidthsText(parseSrcsetWidths(srcsetWidthsInput.value));
      srcsetWidthsInput.value = normalized;
      state.srcsetWidths = normalized;
      syncSrcsetUI();
      saveSettings();
    });
  }

  srcsetPresetButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      const preset = btn.dataset.srcsetPreset || DEFAULT_SETTINGS.srcsetWidths;
      if (srcsetWidthsInput) {
        srcsetWidthsInput.value = preset;
      }
      state.srcsetWidths = preset;
      state.srcsetEnabled = true;
      syncSrcsetUI();
      saveSettings();
    });
  });

  if (resetDefaultsBtn) {
    resetDefaultsBtn.addEventListener('click', () => {
      clearTimeout(state.resizeTimer);
      clearTimeout(state.sizeTimer);
      Object.assign(state, DEFAULT_SETTINGS);
      applySettingsToUI();
      try {
        localStorage.removeItem(SETTINGS_STORAGE_KEY);
      } catch {
        // Ignore storage restrictions
      }
      reprocessAll();
    });
  }

  viewListBtn.addEventListener('click', () => applyView('list'));
  viewGridBtn.addEventListener('click', () => applyView('grid'));
  clearAllBtn.addEventListener('click', clearAll);
  downloadZipBtn.addEventListener('click', downloadAllAsZip);

  // Comparison modal interactions (mouse, touch, keyboard, Escape, batch stepping, backdrop)
  if (comparePrevBtn) {
    comparePrevBtn.addEventListener('click', () => stepCompareModal(-1));
  }
  if (compareNextBtn) {
    compareNextBtn.addEventListener('click', () => stepCompareModal(1));
  }
  zoomFitBtn.addEventListener('click', () => setCompareZoom('fit'));
  zoomActualBtn.addEventListener('click', () => setCompareZoom('actual'));
  compareCloseBtn.addEventListener('click', closeCompareModal);
  compareModal.addEventListener('click', (event) => {
    if (event.target === compareModal) {
      closeCompareModal();
    }
  });

  window.addEventListener('keydown', (event) => {
    if (compareModal.hidden) return;
    if (event.key === 'Escape') {
      closeCompareModal();
      return;
    }
    const targetTag = event.target && event.target.tagName ? event.target.tagName.toLowerCase() : '';
    if (targetTag === 'input' || targetTag === 'textarea' || event.metaKey || event.ctrlKey || event.altKey) {
      return;
    }
    if (event.key === '[' || event.key === 'PageUp') {
      event.preventDefault();
      stepCompareModal(-1);
    } else if (event.key === ']' || event.key === 'PageDown') {
      event.preventDefault();
      stepCompareModal(1);
    }
  });

  let isDraggingSplit = false;
  function updateSplitFromClientX(clientX) {
    const rect = compareFrame.getBoundingClientRect();
    if (!rect.width) return;
    const percent = ((clientX - rect.left) / rect.width) * 100;
    setCompareSplit(percent);
  }

  compareFrame.addEventListener('pointerdown', (event) => {
    if (event.button !== undefined && event.button !== 0 && event.pointerType === 'mouse') {
      return;
    }
    isDraggingSplit = true;
    compareFrame.setPointerCapture(event.pointerId);
    updateSplitFromClientX(event.clientX);
  });

  compareFrame.addEventListener('pointermove', (event) => {
    if (!isDraggingSplit) return;
    updateSplitFromClientX(event.clientX);
  });

  function stopSplitDrag(event) {
    if (!isDraggingSplit) return;
    isDraggingSplit = false;
    if (event && event.pointerId !== undefined && compareFrame.hasPointerCapture(event.pointerId)) {
      compareFrame.releasePointerCapture(event.pointerId);
    }
  }

  compareFrame.addEventListener('pointerup', stopSplitDrag);
  compareFrame.addEventListener('pointercancel', stopSplitDrag);

  compareHandle.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      setCompareSplit(state.compareSplit - (event.shiftKey ? 10 : 2));
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      setCompareSplit(state.compareSplit + (event.shiftKey ? 10 : 2));
    } else if (event.key === 'Home') {
      event.preventDefault();
      setCompareSplit(0);
    } else if (event.key === 'End') {
      event.preventDefault();
      setCompareSplit(100);
    }
  });

  // Global clipboard paste support (Ctrl+V / Cmd+V)
  window.addEventListener('paste', (event) => {
    if (!event.clipboardData) return;

    const extracted = [];
    const items = Array.from(event.clipboardData.items || []);
    for (const entry of items) {
      if (entry.kind === 'file' && entry.type.startsWith('image/')) {
        const blob = entry.getAsFile();
        if (blob) extracted.push(blob);
      }
    }

    if (extracted.length === 0) {
      const files = Array.from(event.clipboardData.files || []);
      for (const file of files) {
        if (detectImageMime(file)) {
          extracted.push(file);
        }
      }
    }

    if (extracted.length === 0) return;

    event.preventDefault();
    const namedFiles = [];

    for (const blob of extracted) {
      const mime = detectImageMime(blob);
      if (!mime) continue;
      state.pastedCount += 1;
      const filename = buildPastedFilename(mime, state.pastedCount);
      const wrapped = new File([blob], filename, { type: mime, lastModified: Date.now() });
      namedFiles.push(wrapped);
    }

    if (namedFiles.length > 0) {
      addFiles(namedFiles);
      const msg =
        namedFiles.length === 1
          ? 'Added 1 image from clipboard'
          : `Added ${namedFiles.length} images from clipboard`;
      showToast(msg);
    }
  });

  // Revoke object URLs when leaving the page
  window.addEventListener('beforeunload', () => {
    for (const item of state.items) {
      revokeItemUrls(item);
    }
  });

  // Subtle PWA install trigger (only revealed on beforeinstallprompt, hidden in standalone)
  let deferredInstallPrompt = null;
  const isStandalone =
    (typeof window.matchMedia === 'function' && window.matchMedia('(display-mode: standalone)').matches) ||
    window.navigator.standalone === true;

  function setInstallVisible(visible) {
    if (!installAppBtn || !installSep) return;
    const show = visible && !isStandalone;
    installAppBtn.hidden = !show;
    installSep.hidden = !show;
  }

  if (!isStandalone && installAppBtn) {
    window.addEventListener('beforeinstallprompt', (event) => {
      event.preventDefault();
      deferredInstallPrompt = event;
      setInstallVisible(true);
    });

    window.addEventListener('appinstalled', () => {
      deferredInstallPrompt = null;
      setInstallVisible(false);
    });

    installAppBtn.addEventListener('click', async () => {
      if (!deferredInstallPrompt) return;
      deferredInstallPrompt.prompt();
      try {
        await deferredInstallPrompt.userChoice;
      } catch {
        // Ignore user dismissal errors
      }
      deferredInstallPrompt = null;
      setInstallVisible(false);
    });
  }

  // Register offline Service Worker
  if ('serviceWorker' in navigator && window.location.protocol !== 'file:') {
    navigator.serviceWorker.register('./sw.js', { scope: './' }).catch(() => {
      // Service worker registration skipped if unsupported by host environment
    });
  }

  updateSummary();
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initApp);
  } else {
    initApp();
  }
}
