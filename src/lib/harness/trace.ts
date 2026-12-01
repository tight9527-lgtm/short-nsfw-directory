import fs from "fs/promises";
import path from "path";
import type { HarnessTraceEvent } from "@/types/harness";

const TRACES_DIR = path.join(process.cwd(), "data", "traces");

function safeRunId(runId: string): string {
  return runId.replace(/[^a-zA-Z0-9_-]/g, "") || "run_unknown";
}

export async function appendTraceEvent(
  runId: string,
  event: HarnessTraceEvent
): Promise<void> {
  await fs.mkdir(TRACES_DIR, { recursive: true });
  const filePath = path.join(TRACES_DIR, `${safeRunId(runId)}.jsonl`);
  await fs.appendFile(filePath, `${JSON.stringify(event)}\n`, "utf-8");
}

export async function readRawTraceJsonl(runId: string): Promise<string> {
  const filePath = path.join(TRACES_DIR, `${safeRunId(runId)}.jsonl`);
  try {
    return await fs.readFile(filePath, "utf-8");
  } catch {
    return "";
  }
}

export async function readTraceEvents(runId: string): Promise<HarnessTraceEvent[]> {
  const raw = await readRawTraceJsonl(runId);
  if (!raw.trim()) return [];
  const events: HarnessTraceEvent[] = [];
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      events.push(JSON.parse(trimmed) as HarnessTraceEvent);
    } catch {
      // Skip malformed line
    }
  }
  return events;
}
