import fs from "fs/promises";
import path from "path";
import { NextResponse } from "next/server";

export const runtime = "nodejs";

const CACHE_DIR = path.join(process.cwd(), "data", "cache");
const GENERATED_DIR = path.join(process.cwd(), "public", "generated");

async function dirStats(dir: string): Promise<{ files: number; bytes: number }> {
  let files = 0;
  let bytes = 0;
  try {
    const entries = await fs.readdir(dir, { withFileTypes: true });
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        const sub = await dirStats(full);
        files += sub.files;
        bytes += sub.bytes;
      } else if (entry.isFile()) {
        const st = await fs.stat(full);
        files++;
        bytes += st.size;
      }
    }
  } catch {
    // directory not created yet
  }
  return { files, bytes };
}

export async function GET() {
  const cacheStat = await dirStats(CACHE_DIR);
  const mediaStat = await dirStats(GENERATED_DIR);
  return NextResponse.json({
    cacheEntries: cacheStat.files,
    mediaFiles: mediaStat.files,
    totalSizeMb: Number(((cacheStat.bytes + mediaStat.bytes) / (1024 * 1024)).toFixed(2)),
  });
}

export async function DELETE() {
  try {
    await fs.rm(CACHE_DIR, { recursive: true, force: true });
    return NextResponse.json({
      ok: true,
      message: "已清空全部 SHA-256 节点内容缓存索引",
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "清理缓存失败" },
      { status: 500 }
    );
  }
}
