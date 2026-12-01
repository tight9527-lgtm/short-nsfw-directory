import fs from "fs/promises";
import path from "path";
import { NextRequest, NextResponse } from "next/server";

export const runtime = "nodejs";

const ALLOWED_IMAGE_EXT = new Set([".png", ".jpg", ".jpeg", ".webp"]);
const ALLOWED_AUDIO_EXT = new Set([".mp3", ".wav"]);

export async function POST(req: NextRequest) {
  try {
    const form = await req.formData();
    const file = form.get("file");
    const kind = String(form.get("kind") || "image");

    if (!file || !(file instanceof File)) {
      return NextResponse.json({ error: "未接收到上传文件" }, { status: 400 });
    }

    const ext = path.extname(file.name).toLowerCase();
    const isAudio = kind === "audio";
    const allowed = isAudio ? ALLOWED_AUDIO_EXT : ALLOWED_IMAGE_EXT;
    const maxBytes = isAudio ? 20 * 1024 * 1024 : 10 * 1024 * 1024;

    if (!allowed.has(ext)) {
      return NextResponse.json(
        {
          error: isAudio
            ? "仅支持上传 .mp3 或 .wav 音频文件"
            : "仅支持上传 .png / .jpg / .webp 图片文件",
        },
        { status: 400 }
      );
    }

    if (file.size > maxBytes) {
      return NextResponse.json(
        { error: `文件体积超出上限 (${isAudio ? "20MB" : "10MB"})` },
        { status: 400 }
      );
    }

    const uploadsDir = path.join(process.cwd(), "public", "generated", "uploads");
    await fs.mkdir(uploadsDir, { recursive: true });

    const safeBase =
      path
        .basename(file.name, ext)
        .replace(/[^a-zA-Z0-9_-]/g, "")
        .slice(0, 24) || kind;
    const savedName = `${safeBase}_${Date.now().toString(36)}${ext}`;
    const bytes = Buffer.from(await file.arrayBuffer());
    await fs.writeFile(path.join(uploadsDir, savedName), bytes);

    return NextResponse.json({
      url: `/api/media/uploads/${savedName}`,
      name: file.name,
      size: file.size,
      kind,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "上传失败" },
      { status: 500 }
    );
  }
}
