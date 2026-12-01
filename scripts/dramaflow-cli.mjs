#!/usr/bin/env node
import fs from "node:fs/promises";
import path from "node:path";

const BASE_URL = (process.env.DRAMAFLOW_URL || "http://127.0.0.1:3000").replace(
  /\/$/,
  ""
);

function parseArgs(argv) {
  const args = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (token.startsWith("--")) {
      const key = token.slice(2);
      const next = argv[i + 1];
      if (next && !next.startsWith("--")) {
        args[key] = next;
        i++;
      } else {
        args[key] = true;
      }
    } else {
      args._.push(token);
    }
  }
  return args;
}

async function apiJson(endpoint, opts = {}) {
  const res = await fetch(`${BASE_URL}${endpoint}`, {
    ...opts,
    headers: {
      "Content-Type": "application/json",
      ...(opts.headers || {}),
    },
  });
  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error(`HTTP ${res.status}: ${text.slice(0, 200)}`);
  }
  if (!res.ok) {
    throw new Error(json.error || `HTTP ${res.status}`);
  }
  return json;
}

function printUsage() {
  console.log(`DramaFlow Harness CLI v0.30 (server: ${BASE_URL})

Usage:
  pnpm harness projects
  pnpm harness adapt --novel <file.txt> [--title <name>] [--genre <genre>] [--director <id>] [--duration 60] [--aspect 9:16|16:9]
  pnpm harness dry-run --project <id> [--season season_01] [--episodes all|S01E01] [--tier draft|hero] [--director <id>] [--budget-cny 3.0]
  pnpm harness run --project <id> [--season season_01] [--episodes all|S01E01] [--tier draft|hero] [--director <id>] [--color-grade director_auto] [--aspect 9:16|16:9] [--idempotency-key <key>] [--pass-score 82] [--budget-cny 3.0] [--max-iter 3] [--gates keyframe_lock]
  pnpm harness resume --run <runId>
  pnpm harness compare --a <runIdA> --b <runIdB>
  pnpm harness eval --project <id> [--episode ep_01] [--pass-score 82]
  pnpm harness checkpoints --project <id> [--create <tag>] [--restore <ckptId>]
  pnpm harness trace --run <runId>
  pnpm harness library [--query <keyword>]
  pnpm harness season-bundle --project <id> [--season season_01] [--out ./season.zip]
`);
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const cmd = args._[0];

  if (!cmd || cmd === "help" || args.help) {
    printUsage();
    return;
  }

  if (cmd === "projects") {
    const data = await apiJson("/api/projects?list=1");
    console.log(JSON.stringify(data.projects, null, 2));
    return;
  }

  if (cmd === "adapt") {
    if (typeof args.novel === "string") {
      const resolved = path.resolve(args.novel);
      const rawBuf = await fs.readFile(resolved);
      const utf8Sample = new TextDecoder("utf-8", { fatal: false }).decode(
        rawBuf.subarray(0, Math.min(rawBuf.byteLength, 32768))
      );
      const needsBookImporter =
        rawBuf.byteLength > 150_000 || utf8Sample.includes("\uFFFD");

      if (needsBookImporter) {
        const form = new FormData();
        form.append(
          "file",
          new Blob([rawBuf], { type: "text/plain" }),
          path.basename(resolved)
        );
        if (typeof args.title === "string") form.append("title", args.title);
        form.append(
          "genre",
          typeof args.genre === "string" ? args.genre : "都市动作悬疑微短剧"
        );
        form.append("targetEpisodeDurationSec", String(Number(args.duration) || 60));
        if (args.episodes) form.append("episodeCount", String(Number(args.episodes)));
        if (args.shots) form.append("shotsPerEpisode", String(Number(args.shots)));
        form.append("aspectRatio", args.aspect === "16:9" ? "16:9" : "9:16");
        form.append("enableLipSync", args.lipsync === "false" ? "false" : "true");
        form.append("enableUpscale", args.upscale ? "true" : "false");

        const httpRes = await fetch(`${BASE_URL}/api/agent/import-book`, {
          method: "POST",
          body: form,
        });
        const res = await httpRes.json();
        if (!httpRes.ok) {
          throw new Error(res.error || `HTTP ${httpRes.status}`);
        }
        console.log(
          JSON.stringify(
            {
              projectId: res.project.id,
              name: res.project.name,
              mode: res.mode,
              bookIndex: res.bookIndex,
              summary: res.summary,
              characters: (res.project.assets || []).map((c) => `@${c.alias}(${c.role})`),
              scenes: (res.project.scenes || []).map((s) => `#${s.alias}`),
            },
            null,
            2
          )
        );
        return;
      }
    }

    let novelText = typeof args.text === "string" ? args.text : "";
    if (typeof args.novel === "string") {
      novelText = await fs.readFile(path.resolve(args.novel), "utf-8");
    }
    if (!novelText.trim()) {
      throw new Error("请通过 --novel <path> 或 --text <string> 提供小说内容");
    }
    const res = await apiJson("/api/agent/adapt-novel", {
      method: "POST",
      body: JSON.stringify({
        title: typeof args.title === "string" ? args.title : undefined,
        novelText,
        genre: typeof args.genre === "string" ? args.genre : "都市悬疑情感微短剧",
        directorStyleId:
          typeof args.director === "string" ? args.director : undefined,
        targetEpisodeDurationSec: Number(args.duration) || 60,
        episodeCount: args.episodes ? Number(args.episodes) : undefined,
        shotsPerEpisode: args.shots ? Number(args.shots) : undefined,
        aspectRatio: args.aspect === "16:9" ? "16:9" : "9:16",
        enableLipSync: Boolean(args.lipsync),
        enableUpscale: Boolean(args.upscale),
      }),
    });
    console.log(
      JSON.stringify(
        {
          projectId: res.project.id,
          name: res.project.name,
          mode: res.mode,
          summary: res.summary,
        },
        null,
        2
      )
    );
    return;
  }

  if (cmd === "season-bundle") {
    if (!args.project) throw new Error("缺少 --project <projectId>");
    const res = await fetch(`${BASE_URL}/api/export/season-bundle`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        projectId: String(args.project),
        seasonId: typeof args.season === "string" ? args.season : undefined,
      }),
    });
    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`HTTP ${res.status}: ${errText.slice(0, 200)}`);
    }
    const buf = Buffer.from(await res.arrayBuffer());
    const outPath = path.resolve(
      typeof args.out === "string"
        ? args.out
        : `public/generated/${String(args.project)}_season_bundle.zip`
    );
    await fs.mkdir(path.dirname(outPath), { recursive: true });
    await fs.writeFile(outPath, buf);
    console.log(
      JSON.stringify(
        {
          ok: true,
          outPath,
          bytes: buf.byteLength,
        },
        null,
        2
      )
    );
    return;
  }

  if (cmd === "eval") {
    if (!args.project) throw new Error("缺少 --project <projectId>");
    const res = await apiJson("/api/harness/eval", {
      method: "POST",
      body: JSON.stringify({
        projectId: String(args.project),
        episodeId: typeof args.episode === "string" ? args.episode : undefined,
        passScore: Number(args["pass-score"]) || 82,
      }),
    });
    console.log(JSON.stringify(res.report, null, 2));
    if (!res.report.passed) {
      process.exitCode = 2;
    }
    return;
  }

  if (cmd === "checkpoints") {
    if (!args.project) throw new Error("缺少 --project <projectId>");
    if (typeof args.create === "string") {
      const res = await apiJson("/api/harness/checkpoints", {
        method: "POST",
        body: JSON.stringify({
          action: "create",
          projectId: String(args.project),
          tag: args.create,
          note: typeof args.note === "string" ? args.note : "CLI 手动快照",
        }),
      });
      console.log(JSON.stringify(res.checkpoint, null, 2));
      return;
    }
    if (typeof args.restore === "string") {
      const res = await apiJson("/api/harness/checkpoints", {
        method: "POST",
        body: JSON.stringify({
          action: "restore",
          projectId: String(args.project),
          checkpointId: args.restore,
        }),
      });
      console.log(`已回滚项目 ${res.project.id} 至快照 ${args.restore}`);
      return;
    }
    const res = await apiJson(
      `/api/harness/checkpoints?projectId=${encodeURIComponent(String(args.project))}`
    );
    console.log(JSON.stringify(res.checkpoints, null, 2));
    return;
  }

  if (cmd === "trace") {
    if (!args.run) throw new Error("缺少 --run <runId>");
    const res = await apiJson(
      `/api/harness/runs/${encodeURIComponent(String(args.run))}?trace=1`
    );
    console.log(JSON.stringify(res.events, null, 2));
    return;
  }

  if (cmd === "library") {
    const q =
      typeof args.query === "string"
        ? `?q=${encodeURIComponent(args.query)}`
        : "";
    const res = await apiJson(`/api/library${q}`);
    console.log(JSON.stringify(res.library, null, 2));
    return;
  }

  if (cmd === "dry-run") {
    if (!args.project) throw new Error("缺少 --project <projectId>");
    const episodes =
      args.episodes === "all"
        ? "all"
        : typeof args.episodes === "string"
          ? args.episodes.split(",").map((s) => s.trim())
          : undefined;
    const res = await apiJson("/api/harness/runs", {
      method: "POST",
      body: JSON.stringify({
        projectId: String(args.project),
        seasonId: typeof args.season === "string" ? args.season : undefined,
        episodeIds: episodes,
        dryRun: true,
        recipe: {
          tier: args.tier === "hero" ? "hero" : "draft",
          directorStyleId:
            typeof args.director === "string" ? args.director : undefined,
          aspectRatio:
            args.aspect === "16:9"
              ? "16:9"
              : args.aspect === "9:16"
                ? "9:16"
                : undefined,
          colorGrade:
            typeof args["color-grade"] === "string"
              ? args["color-grade"]
              : "director_auto",
          budget: {
            maxCostCny: Number(args["budget-cny"]) || 3.0,
          },
        },
      }),
    });
    console.log(JSON.stringify(res.dryRun, null, 2));
    return;
  }

  if (cmd === "resume") {
    if (!args.run) throw new Error("缺少 --run <runId>");
    const res = await apiJson(
      `/api/harness/runs/${encodeURIComponent(String(args.run))}`,
      {
        method: "POST",
        body: JSON.stringify({ action: "resume" }),
      }
    );
    console.log(JSON.stringify(res.record, null, 2));
    return;
  }

  if (cmd === "compare") {
    if (!args.a || !args.b) throw new Error("缺少 --a <runIdA> --b <runIdB>");
    const res = await apiJson(
      `/api/harness/runs?compareA=${encodeURIComponent(String(args.a))}&compareB=${encodeURIComponent(String(args.b))}`
    );
    console.log(JSON.stringify(res.comparison, null, 2));
    return;
  }

  if (cmd === "run") {
    if (!args.project) throw new Error("缺少 --project <projectId>");
    let recipeOverride = {};
    if (typeof args.recipe === "string") {
      const raw = await fs.readFile(path.resolve(args.recipe), "utf-8");
      recipeOverride = JSON.parse(raw);
    }

    const gates =
      typeof args.gates === "string"
        ? args.gates
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean)
        : recipeOverride.gates ?? [];

    const episodes =
      args.episodes === "all"
        ? "all"
        : typeof args.episodes === "string"
          ? args.episodes.split(",").map((s) => s.trim())
          : undefined;

    const started = await apiJson("/api/harness/runs", {
      method: "POST",
      body: JSON.stringify({
        projectId: String(args.project),
        seasonId: typeof args.season === "string" ? args.season : undefined,
        episodeIds: episodes,
        idempotencyKey:
          typeof args["idempotency-key"] === "string"
            ? args["idempotency-key"]
            : undefined,
        recipe: {
          ...recipeOverride,
          tier: args.tier === "hero" ? "hero" : recipeOverride.tier ?? "draft",
          directorStyleId:
            typeof args.director === "string"
              ? args.director
              : recipeOverride.directorStyleId,
          aspectRatio:
            args.aspect === "16:9"
              ? "16:9"
              : args.aspect === "9:16"
                ? "9:16"
                : recipeOverride.aspectRatio,
          colorGrade:
            typeof args["color-grade"] === "string"
              ? args["color-grade"]
              : recipeOverride.colorGrade ?? "director_auto",
          passScore: Number(args["pass-score"]) || recipeOverride.passScore || 82,
          gates,
          budget: {
            ...(recipeOverride.budget || {}),
            maxCostCny:
              Number(args["budget-cny"]) ||
              recipeOverride.budget?.maxCostCny ||
              3.0,
            maxIterations:
              Number(args["max-iter"]) ||
              recipeOverride.budget?.maxIterations ||
              3,
          },
        },
      }),
    });

    console.error(`[Harness] 已启动任务 ${started.runId}，正在流式追踪…`);

    const streamRes = await fetch(
      `${BASE_URL}/api/harness/runs/${encodeURIComponent(started.runId)}?stream=1`
    );
    if (!streamRes.ok || !streamRes.body) {
      throw new Error(`无法连接事件流 (${streamRes.status})`);
    }
    const reader = streamRes.body.getReader();
    const decoder = new TextDecoder();
    let buf = "";
    let finalRecord = started.record;

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      const frames = buf.split("\n\n");
      buf = frames.pop() ?? "";
      for (const frame of frames) {
        const line = frame.trim();
        if (!line.startsWith("data:")) continue;
        const payload = JSON.parse(line.slice(5).trim());
        if (payload.record) finalRecord = payload.record;
        if (payload.trace) {
          console.error(
            `[${payload.trace.stage}] ${payload.trace.message}`
          );
        }
        if (
          payload.record?.status === "waiting_gate" ||
          payload.record?.status === "paused_budget"
        ) {
          console.error(
            `[Harness] 任务暂停于 ${payload.record.status}，请通过 UI 或 MCP/API 放行。`
          );
          console.log(JSON.stringify(finalRecord, null, 2));
          return;
        }
      }
    }

    console.log(JSON.stringify(finalRecord, null, 2));
    if (finalRecord.status === "failed") process.exitCode = 1;
    return;
  }

  throw new Error(`未知命令: ${cmd}（运行 pnpm harness help 查看用法）`);
}

main().catch((err) => {
  console.error(`[DramaFlow CLI Error] ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
