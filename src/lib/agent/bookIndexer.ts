import fs from "fs/promises";
import path from "path";

const BOOKS_DIR = path.join(process.cwd(), "data", "books");

export type DetectedNovelEncoding = "utf-8" | "gb18030" | "utf-16le";

export interface IndexedChapterMeta {
  /** 1-based sequential chapter index */
  index: number;
  heading: string;
  title: string;
  volumeTitle?: string;
  startOffset: number;
  endOffset: number;
  charCount: number;
  excerpt: string;
}

export interface BookIndexMeta {
  bookId: string;
  title: string;
  filename?: string;
  encoding: DetectedNovelEncoding;
  byteLength: number;
  totalChars: number;
  totalChapters: number;
  detectedVolumes: number;
  volumeTitles: string[];
  createdAt: string;
  chapters: IndexedChapterMeta[];
}

export interface BookIndexResult extends BookIndexMeta {
  /** Cleaned opening chapters sample (~24k chars) for fast opening adaptation */
  openingSample: string;
  /** Broad multi-chapter sample (~60k chars across opening + mid + late arcs) so cast extraction never misses characters */
  castSample?: string;
}

const VOLUME_PATTERN =
  /^(?:第[一二三四五六七八九十百千0-9]+[卷季篇部](?!分|门|队|落|下|长|属|件|位|首|署)|(?:Volume|Vol\.|Book|Season|Part)\s*\d+)(?:[\s:：·\-—]+.*)?$/i;

const CHAPTER_PATTERN =
  /^(?:第[一二三四五六七八九十百千0-9]+[章节回集]|(?:Chapter|Episode|Ep\.?)\s*\d+)(?:[\s:：·\-—]+.*)?$/i;

const BOILERPLATE_LINE_RE =
  /^(?:[-=_*]{4,}|.*书荒部落.*|.*noveless\.com.*|.*更多精彩.*下载.*|.*本书由.*整理.*|.*声明：本书.*|.*txt\s*电子书.*)$/i;

export function isStrictVolumeHeading(rawLine: string): boolean {
  const line = rawLine.trim();
  if (!line || line.length > 36) return false;
  if (/[。；！？!?]/.test(line)) return false;
  if (/[，、]$/.test(line)) return false;
  return VOLUME_PATTERN.test(line);
}

export function isStrictChapterHeading(rawLine: string): boolean {
  const line = rawLine.trim();
  if (!line || line.length > 46) return false;
  if (/[。；]/.test(line)) return false;
  return CHAPTER_PATTERN.test(line);
}

/**
 * Auto-detects UTF-8, UTF-16LE, or GB18030/GBK encoding from raw bytes
 * and strips common web-novel site watermark headers.
 */
export function decodeNovelBuffer(input: Uint8Array | Buffer): {
  text: string;
  encoding: DetectedNovelEncoding;
} {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  let encoding: DetectedNovelEncoding = "utf-8";
  let decoded = "";

  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    encoding = "utf-16le";
    decoded = new TextDecoder("utf-16le").decode(bytes);
  } else {
    const utf8Text = new TextDecoder("utf-8", { fatal: false }).decode(bytes);
    // Count replacement characters in a representative sample (up to 64 KB of text)
    const sample = utf8Text.slice(0, 65536);
    let badCount = 0;
    for (let i = 0; i < sample.length; i++) {
      if (sample.charCodeAt(i) === 0xfffd) badCount++;
    }
    if (badCount > 5 || (sample.length > 0 && badCount / sample.length > 0.002)) {
      encoding = "gb18030";
      decoded = new TextDecoder("gb18030").decode(bytes);
    } else {
      encoding = "utf-8";
      decoded = utf8Text;
    }
  }

  // Strip BOM and normalize line endings
  decoded = decoded.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  decoded = stripNovelBoilerplate(decoded);

  return { text: decoded, encoding };
}

export function stripNovelBoilerplate(text: string): string {
  const lines = text.split("\n");
  const cleaned: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    // Aggressively strip watermark banners near top/bottom or full-line separator banners
    if (
      (i < 30 || i > lines.length - 20) &&
      BOILERPLATE_LINE_RE.test(trimmed)
    ) {
      continue;
    }
    if (/^[-=]{8,}$/.test(trimmed) || /书荒部落\(noveless\.com\)/i.test(trimmed)) {
      continue;
    }
    cleaned.push(lines[i]);
  }
  return cleaned.join("\n").trim();
}

/**
 * Sanitizes raw novel prose before embedding it into image/video generation prompts so
 * that generated visual prompts stay strictly compliant cinematic drama cinematography.
 */
export function sanitizePromptExcerpt(raw: string): string {
  return raw
    .replace(/书荒部落[^\s]*/gi, "")
    .replace(/(未成年|幼女|幼童|萝莉色情|小学生|初中生|恋童)/gi, "路人")
    .replace(/(真人换脸|明星换脸|偷拍|非自愿私密|真实艺人色情)/gi, "暗中监视")
    .replace(/(裸体|全裸|脱光|脱衣|光着身子|强暴|强奸|性侵|迷奸|春药|发情)/gi, "陷入危机")
    .replace(/\s+/g, " ")
    .trim();
}

function extractChapterTitle(heading: string, index: number): string {
  const stripped = heading
    .replace(
      /^(?:第[一二三四五六七八九十百千0-9]+[章节回集]|(?:Chapter|Episode|Ep\.?)\s*\d+)[\s:：·\-—]*/i,
      ""
    )
    .trim();
  return stripped ? stripped.slice(0, 22) : `第${index}章`;
}

/**
 * Indexes a full-length web novel (from a few KB to 20+ MB / thousands of chapters)
 * into a compact chapter offset table saved under `data/books/<bookId>/`.
 */
export async function indexFullBook(params: {
  buffer?: Uint8Array | Buffer;
  text?: string;
  title?: string;
  filename?: string;
  persist?: boolean;
}): Promise<BookIndexResult> {
  let text = params.text ?? "";
  let encoding: DetectedNovelEncoding = "utf-8";
  let byteLength = Buffer.byteLength(text, "utf-8");

  if (params.buffer) {
    byteLength = params.buffer.byteLength;
    const decoded = decodeNovelBuffer(params.buffer);
    text = decoded.text;
    encoding = decoded.encoding;
  } else {
    text = stripNovelBoilerplate(text.replace(/\r\n/g, "\n").replace(/\r/g, "\n"));
  }

  const bookId = `book_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const chapters: IndexedChapterMeta[] = [];
  const volumeTitles: string[] = [];

  let currentVolume: string | undefined;
  let currentHeading: string | null = null;
  let currentStart = 0;
  let cursor = 0;

  const lines = text.split("\n");
  const flushChapter = (endOffset: number) => {
    if (currentHeading === null && endOffset <= currentStart) return;
    const slice = text.slice(currentStart, endOffset).trim();
    if (!slice) return;
    const idx = chapters.length + 1;
    const heading = currentHeading ?? `第${idx}章`;
    const bodyWithoutHeading = currentHeading
      ? slice.slice(currentHeading.length).trim()
      : slice;
    const excerpt = sanitizePromptExcerpt(bodyWithoutHeading || slice).slice(0, 150);
    chapters.push({
      index: idx,
      heading: heading.slice(0, 48),
      title: extractChapterTitle(heading, idx),
      volumeTitle: currentVolume,
      startOffset: currentStart,
      endOffset,
      charCount: slice.replace(/\s+/g, "").length,
      excerpt,
    });
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const lineStart = cursor;
    cursor += line.length + 1; // +1 for "\n"
    const trimmed = line.trim();
    if (!trimmed) continue;

    if (isStrictVolumeHeading(trimmed)) {
      if (currentHeading !== null || lineStart > currentStart) {
        flushChapter(lineStart);
      }
      currentVolume = trimmed.slice(0, 32);
      volumeTitles.push(currentVolume);
      currentHeading = null;
      currentStart = cursor;
      continue;
    }

    if (isStrictChapterHeading(trimmed)) {
      if (currentHeading !== null || (chapters.length === 0 && lineStart > 200)) {
        flushChapter(lineStart);
      }
      currentHeading = trimmed;
      currentStart = lineStart;
    }
  }

  flushChapter(text.length);

  if (chapters.length === 0) {
    chapters.push({
      index: 1,
      heading: "第1章",
      title: params.title?.trim() || "序章",
      startOffset: 0,
      endOffset: text.length,
      charCount: text.replace(/\s+/g, "").length,
      excerpt: sanitizePromptExcerpt(text).slice(0, 150),
    });
  }

  const derivedTitle =
    params.title?.trim() ||
    params.filename?.replace(/\.(txt|md|markdown)$/i, "").trim() ||
    chapters[0]?.title ||
    "小说改编短剧";

  const totalChars = text.replace(/\s+/g, "").length;
  const openingSample = text.slice(0, Math.min(text.length, 24000));

  // Build a multi-arc cast sample (first 36k chars + 6 evenly distributed chapter slices)
  // so major characters debuting after Chapter 3 are never missed in full-length novels.
  const castChunks: string[] = [text.slice(0, Math.min(text.length, 36000))];
  if (chapters.length > 10 && text.length > 42000) {
    const sampleIndices = [0.08, 0.16, 0.28, 0.45, 0.65, 0.85]
      .map((ratio) => Math.min(chapters.length - 1, Math.floor(chapters.length * ratio)))
      .filter((idx, pos, arr) => idx >= 5 && arr.indexOf(idx) === pos);
    for (const chIdx of sampleIndices) {
      const ch = chapters[chIdx];
      if (!ch) continue;
      castChunks.push(text.slice(ch.startOffset, Math.min(ch.endOffset, ch.startOffset + 4200)));
    }
  }
  const castSample = castChunks.join("\n\n");

  const meta: BookIndexMeta = {
    bookId,
    title: derivedTitle,
    filename: params.filename,
    encoding,
    byteLength,
    totalChars,
    totalChapters: chapters.length,
    detectedVolumes: volumeTitles.length,
    volumeTitles,
    createdAt: new Date().toISOString(),
    chapters,
  };

  if (params.persist !== false) {
    const dir = path.join(BOOKS_DIR, bookId);
    await fs.mkdir(dir, { recursive: true });
    await Promise.all([
      fs.writeFile(path.join(dir, "meta.json"), JSON.stringify(meta, null, 2), "utf-8"),
      fs.writeFile(path.join(dir, "full.txt"), text, "utf-8"),
    ]);
  }

  return {
    ...meta,
    openingSample,
    castSample,
  };
}

export async function loadBookIndexMeta(bookId: string): Promise<BookIndexMeta | null> {
  const safeId = bookId.replace(/[^a-zA-Z0-9_-]/g, "");
  if (!safeId) return null;
  try {
    const raw = await fs.readFile(path.join(BOOKS_DIR, safeId, "meta.json"), "utf-8");
    return JSON.parse(raw) as BookIndexMeta;
  } catch {
    return null;
  }
}

/**
 * Reads the exact normalized text for a 1-based inclusive chapter range `[startChapter, endChapter]`
 * from local book storage, allowing zero-bloat lazy episode materialization across 1,000+ chapters.
 */
export async function readBookChapterRange(
  bookId: string,
  startChapter: number,
  endChapter: number,
  maxChars = 6000
): Promise<string> {
  const safeId = bookId.replace(/[^a-zA-Z0-9_-]/g, "");
  if (!safeId) return "";
  const meta = await loadBookIndexMeta(safeId);
  if (!meta || meta.chapters.length === 0) return "";

  const startIdx = Math.max(1, Math.min(meta.chapters.length, startChapter));
  const endIdx = Math.max(startIdx, Math.min(meta.chapters.length, endChapter));
  const first = meta.chapters[startIdx - 1];
  const last = meta.chapters[endIdx - 1];
  if (!first || !last) return "";

  try {
    const fullText = await fs.readFile(path.join(BOOKS_DIR, safeId, "full.txt"), "utf-8");
    const rawSlice = fullText.slice(first.startOffset, last.endOffset);
    return rawSlice.slice(0, maxChars).trim();
  } catch {
    return meta.chapters
      .slice(startIdx - 1, endIdx)
      .map((c) => `${c.heading}\n${c.excerpt}`)
      .join("\n\n");
  }
}
