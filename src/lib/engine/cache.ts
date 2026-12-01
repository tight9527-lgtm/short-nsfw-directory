import fs from "fs/promises";
import path from "path";
import type { NodeOutputPayload } from "@/types/workflow";

const CACHE_DIR = path.join(process.cwd(), "data", "cache");
const GENERATED_DIR = path.join(process.cwd(), "public", "generated");

interface CacheEntry {
  contentHash: string;
  output: NodeOutputPayload;
  createdAt: string;
}

export function resolveLocalMediaPath(url?: string): string | null {
  if (!url) return null;
  if (url.startsWith("/api/media/")) {
    const rel = decodeURIComponent(url.slice("/api/media/".length));
    return path.join(GENERATED_DIR, rel);
  }
  if (url.startsWith("/generated/")) {
    const rel = decodeURIComponent(url.slice("/generated/".length));
    return path.join(GENERATED_DIR, rel);
  }
  return null;
}

async function assetUrlExists(url?: string): Promise<boolean> {
  const localPath = resolveLocalMediaPath(url);
  if (!localPath) return true;
  try {
    await fs.access(localPath);
    return true;
  } catch {
    return false;
  }
}

/**
 * Race-free content-addressable cache: one immutable JSON file per SHA-256 hash.
 * Safe under high-concurrency Promise.all DAG waves.
 */
export async function getCachedOutput(
  contentHash: string
): Promise<NodeOutputPayload | null> {
  const safeHash = contentHash.replace(/[^a-f0-9]/gi, "");
  const entryPath = path.join(CACHE_DIR, `${safeHash}.json`);
  try {
    const raw = await fs.readFile(entryPath, "utf-8");
    const entry = JSON.parse(raw) as CacheEntry;
    const urls = [
      entry.output.imageUrl,
      entry.output.posterUrl,
      entry.output.videoUrl,
      entry.output.audioUrl,
    ];
    for (const url of urls) {
      if (!(await assetUrlExists(url))) {
        return null;
      }
    }
    return entry.output;
  } catch {
    return null;
  }
}

export async function setCachedOutput(
  contentHash: string,
  output: NodeOutputPayload
): Promise<void> {
  await fs.mkdir(CACHE_DIR, { recursive: true });
  const safeHash = contentHash.replace(/[^a-f0-9]/gi, "");
  const entryPath = path.join(CACHE_DIR, `${safeHash}.json`);
  const tmpPath = `${entryPath}.${process.pid}.${Date.now()}.tmp`;
  const entry: CacheEntry = {
    contentHash: safeHash,
    output,
    createdAt: new Date().toISOString(),
  };
  await fs.writeFile(tmpPath, JSON.stringify(entry, null, 2), "utf-8");
  await fs.rename(tmpPath, entryPath);
}
