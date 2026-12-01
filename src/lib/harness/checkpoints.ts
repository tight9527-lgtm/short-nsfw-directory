import fs from "fs/promises";
import path from "path";
import type { DramaProject, WorkflowNode } from "@/types/workflow";
import type {
  CheckpointDiff,
  CheckpointDiffItem,
  ProjectCheckpoint,
  ProjectCheckpointSummary,
} from "@/types/harness";
import { saveProject } from "@/lib/storage/projects";

const CHECKPOINTS_ROOT = path.join(process.cwd(), "data", "checkpoints");

function safeId(input: string): string {
  return input.replace(/[^a-zA-Z0-9_-]/g, "") || "default";
}

async function projectCkptDir(projectId: string): Promise<string> {
  const dir = path.join(CHECKPOINTS_ROOT, safeId(projectId));
  await fs.mkdir(dir, { recursive: true });
  return dir;
}

export async function createCheckpoint(
  project: DramaProject,
  opts: { tag: string; note?: string; episodeId?: string }
): Promise<ProjectCheckpoint> {
  const dir = await projectCkptDir(project.id);
  const checkpointId = `ckpt_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const now = new Date().toISOString();

  const record: ProjectCheckpoint = {
    checkpointId,
    projectId: project.id,
    episodeId: opts.episodeId ?? project.activeEpisodeId ?? "ep_01",
    tag: opts.tag.trim() || "manual",
    note: opts.note?.trim() || "",
    createdAt: now,
    nodeCount: project.nodes?.length ?? 0,
    assetCount: project.assets?.length ?? 0,
    snapshot: structuredClone(project),
  };

  const filePath = path.join(dir, `${checkpointId}.json`);
  const tmpPath = `${filePath}.${Date.now()}.tmp`;
  await fs.writeFile(tmpPath, JSON.stringify(record, null, 2), "utf-8");
  await fs.rename(tmpPath, filePath);

  return record;
}

export async function listCheckpoints(
  projectId: string
): Promise<ProjectCheckpointSummary[]> {
  const dir = await projectCkptDir(projectId);
  const files = (await fs.readdir(dir)).filter((f) => f.endsWith(".json"));
  const items: ProjectCheckpointSummary[] = [];

  for (const file of files) {
    try {
      const raw = await fs.readFile(path.join(dir, file), "utf-8");
      const parsed = JSON.parse(raw) as ProjectCheckpoint;
      items.push({
        checkpointId: parsed.checkpointId,
        projectId: parsed.projectId,
        episodeId: parsed.episodeId,
        tag: parsed.tag,
        note: parsed.note,
        createdAt: parsed.createdAt,
        nodeCount: parsed.nodeCount,
        assetCount: parsed.assetCount,
      });
    } catch {
      // Ignore corrupt checkpoint files
    }
  }

  return items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function loadCheckpoint(
  projectId: string,
  checkpointId: string
): Promise<ProjectCheckpoint | null> {
  const dir = await projectCkptDir(projectId);
  const filePath = path.join(dir, `${safeId(checkpointId)}.json`);
  try {
    const raw = await fs.readFile(filePath, "utf-8");
    return JSON.parse(raw) as ProjectCheckpoint;
  } catch {
    return null;
  }
}

function getInspectableFields(node: WorkflowNode): Record<string, string> {
  const d = node.data as Record<string, unknown>;
  const fields: Record<string, string> = {};
  for (const key of [
    "label",
    "prompt",
    "storyInput",
    "dialogue",
    "seed",
    "steps",
    "model",
    "cameraMove",
    "durationSec",
    "useLightningLora",
    "threshold",
  ]) {
    if (d[key] !== undefined) {
      fields[key] = String(d[key]);
    }
  }
  return fields;
}

export function diffCheckpoints(
  fromCkpt: ProjectCheckpoint,
  toCkpt: ProjectCheckpoint
): CheckpointDiff {
  const fromNodes = new Map(fromCkpt.snapshot.nodes.map((n) => [n.id, n]));
  const toNodes = new Map(toCkpt.snapshot.nodes.map((n) => [n.id, n]));

  const addedNodes: string[] = [];
  const removedNodes: string[] = [];
  const changes: CheckpointDiffItem[] = [];

  for (const [id, node] of toNodes.entries()) {
    const prev = fromNodes.get(id);
    if (!prev) {
      addedNodes.push(`${node.data.label} (${id})`);
      continue;
    }
    const prevFields = getInspectableFields(prev);
    const nextFields = getInspectableFields(node);
    const keys = new Set([...Object.keys(prevFields), ...Object.keys(nextFields)]);
    for (const k of keys) {
      if ((prevFields[k] ?? "") !== (nextFields[k] ?? "")) {
        changes.push({
          scope: "node",
          targetId: id,
          label: node.data.label,
          field: k,
          before: prevFields[k] ?? "",
          after: nextFields[k] ?? "",
        });
      }
    }
  }

  for (const [id, node] of fromNodes.entries()) {
    if (!toNodes.has(id)) {
      removedNodes.push(`${node.data.label} (${id})`);
    }
  }

  // WorldContext & Master Director diff
  const wcA = fromCkpt.snapshot.worldContext;
  const wcB = toCkpt.snapshot.worldContext;
  if (wcA || wcB) {
    const keys = [
      "directorStyleId",
      "directorStyleName",
      "era",
      "atmosphere",
      "visualStyle",
      "colorPalette",
      "narrativeTone",
      "dialogueStyle",
      "soundscape",
    ] as const;
    for (const k of keys) {
      const aVal = wcA?.[k] ?? "";
      const bVal = wcB?.[k] ?? "";
      if (aVal !== bVal) {
        changes.push({
          scope: "worldContext",
          targetId: "worldContext",
          label: "全局环境语境",
          field: k,
          before: aVal,
          after: bVal,
        });
      }
    }
  }

  // Character Bible diff
  const charsA = new Map((fromCkpt.snapshot.assets ?? []).map((c) => [c.id, c]));
  const charsB = new Map((toCkpt.snapshot.assets ?? []).map((c) => [c.id, c]));
  for (const [id, charB] of charsB.entries()) {
    const charA = charsA.get(id);
    if (!charA) {
      changes.push({
        scope: "character",
        targetId: id,
        label: `@${charB.alias}`,
        field: "added",
        before: "",
        after: `${charB.name} (${charB.role})`,
      });
      continue;
    }
    for (const k of ["role", "appearance", "outfit", "voiceId", "loraName"] as const) {
      const aVal = charA[k] ?? "";
      const bVal = charB[k] ?? "";
      if (aVal !== bVal) {
        changes.push({
          scope: "character",
          targetId: id,
          label: `@${charB.alias}`,
          field: k,
          before: aVal,
          after: bVal,
        });
      }
    }
  }
  for (const [id, charA] of charsA.entries()) {
    if (!charsB.has(id)) {
      changes.push({
        scope: "character",
        targetId: id,
        label: `@${charA.alias}`,
        field: "removed",
        before: `${charA.name} (${charA.role})`,
        after: "",
      });
    }
  }

  // Scene Bible diff
  const scenesA = new Map((fromCkpt.snapshot.scenes ?? []).map((s) => [s.id, s]));
  const scenesB = new Map((toCkpt.snapshot.scenes ?? []).map((s) => [s.id, s]));
  for (const [id, scB] of scenesB.entries()) {
    const scA = scenesA.get(id);
    if (!scA) {
      changes.push({
        scope: "scene",
        targetId: id,
        label: `#${scB.alias}`,
        field: "added",
        before: "",
        after: scB.environment,
      });
      continue;
    }
    for (const k of ["environment", "lighting", "cameraNotes"] as const) {
      const aVal = scA[k] ?? "";
      const bVal = scB[k] ?? "";
      if (aVal !== bVal) {
        changes.push({
          scope: "scene",
          targetId: id,
          label: `#${scB.alias}`,
          field: k,
          before: aVal,
          after: bVal,
        });
      }
    }
  }
  for (const [id, scA] of scenesA.entries()) {
    if (!scenesB.has(id)) {
      changes.push({
        scope: "scene",
        targetId: id,
        label: `#${scA.alias}`,
        field: "removed",
        before: scA.environment,
        after: "",
      });
    }
  }

  return {
    fromCheckpointId: fromCkpt.checkpointId,
    toCheckpointId: toCkpt.checkpointId,
    fromTag: fromCkpt.tag,
    toTag: toCkpt.tag,
    addedNodes,
    removedNodes,
    changes,
  };
}

export async function restoreCheckpoint(
  projectId: string,
  checkpointId: string
): Promise<DramaProject> {
  const ckpt = await loadCheckpoint(projectId, checkpointId);
  if (!ckpt) {
    throw new Error(`未找到快照 (${checkpointId})`);
  }
  return saveProject({
    ...ckpt.snapshot,
    id: projectId,
    updatedAt: new Date().toISOString(),
  });
}
