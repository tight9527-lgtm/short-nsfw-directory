import { NextRequest, NextResponse } from "next/server";
import fs from "fs/promises";
import path from "path";
import { createHash } from "crypto";
import { execFile } from "child_process";
import { promisify } from "util";

export const runtime = "nodejs";

const execFileAsync = promisify(execFile);
const PROPS_DIR = path.join(process.cwd(), "public", "generated", "props");
const ALLOWED_EXTS = new Set([".png", ".jpg", ".jpeg", ".webp"]);
const MAX_BYTES = 20 * 1024 * 1024;

async function probeImageSize(
  filePath: string
): Promise<{ width?: number; height?: number }> {
  try {
    const { stdout } = await execFileAsync(
      "ffprobe",
      [
        "-v",
        "error",
        "-select_streams",
        "v:0",
        "-show_entries",
        "stream=width,height",
        "-of",
        "json",
        filePath,
      ],
      { timeout: 6000, windowsHide: true }
    );
    const parsed = JSON.parse(stdout) as {
      streams?: Array<{ width?: number; height?: number }>;
    };
    const stream = parsed.streams?.[0];
    return {
      width: typeof stream?.width === "number" ? stream.width : undefined,
      height: typeof stream?.height === "number" ? stream.height : undefined,
    };
  } catch {
    return {};
  }
}

/**
 * Commercial Product / Prop Reference Photo Upload API:
 * Saves uploaded PNG/JPG/WEBP into `public/generated/props/` and returns `/api/media/props/...`
 * so Qwen-Image-Edit and Wan VACE can pixel-lock exact real products & brand packaging.
 */
export async function POST(req: NextRequest) {
  try {
    const formData = await req.formData();
    const file = formData.get("file");
    if (!(file instanceof File)) {
      return NextResponse.json({ error: "请上传有效的商品/道具图片文件" }, { status: 400 });
    }
    if (file.size <= 0 || file.size > MAX_BYTES) {
      return NextResponse.json(
        { error: "图片大小必须在 1B 到 20MB 之间" },
        { status: 400 }
      );
    }

    const origExt = path.extname(file.name || "prop.png").toLowerCase();
    const ext = ALLOWED_EXTS.has(origExt) ? origExt : ".png";
    const bytes = Buffer.from(await file.arrayBuffer());
    const hash = createHash("sha256").update(bytes).digest("hex").slice(0, 14);
    const safeFileName = `prop_${hash}_${Date.now().toString(36)}${ext}`;

    await fs.mkdir(PROPS_DIR, { recursive: true });
    const outPath = path.join(PROPS_DIR, safeFileName);
    await fs.writeFile(outPath, bytes);

    const dims = await probeImageSize(outPath);
    return NextResponse.json({
      imageUrl: `/api/media/props/${safeFileName}`,
      fileName: safeFileName,
      sizeBytes: bytes.length,
      width: dims.width,
      height: dims.height,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "上传道具参考图失败" },
      { status: 400 }
    );
  }
}
