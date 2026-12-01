import { NextRequest, NextResponse } from "next/server";
import { createHash } from "crypto";
import fs from "fs/promises";
import path from "path";
import type {
  CharacterAsset,
  PropAsset,
  RuntimeSettings,
  SceneAsset,
  SceneCameraAngleVariant,
  WorldContextBible,
} from "@/types/workflow";
import { getDirectorPreset } from "@/lib/directors/presets";
import { runSandboxCharacter } from "@/lib/engine/adapters/sandbox";
import {
  buildQwenImageEditMultiRefWorkflow,
  buildQwenMultiangleReshootWorkflow,
  canUseQwenEdit8StepLora,
  canUseQwenImage2512,
  canUseQwenImageEditMultiRef,
  canUseQwenMultiangle,
  executeComfyWorkflow,
  FLUX_T2I_COMFY_TEMPLATE,
  getComfyInventory,
  injectComfyTemplate,
  parseCustomComfyTemplate,
  QWEN_IMAGE_2512_T2I_COMFY_TEMPLATE,
  uploadImageToComfyUI,
} from "@/lib/engine/adapters/comfyui";
import {
  compileCharacterPortraitPromptForFlux,
  compileCharacterPortraitPromptForQwenImage,
  compileMultiCharacterEditPrompt,
  compilePropStudioTurnaroundPrompt,
  compileSceneConceptPromptForFlux,
  compileSceneConceptPromptForQwenImage,
} from "@/lib/engine/fluxPromptCompiler";
import { evaluateSafetyGuardrail } from "@/lib/engine/guardrail";

export const runtime = "nodejs";

const GENERATED_DIR = path.join(process.cwd(), "public", "generated");

function escapeXml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

async function generateSandboxSceneConceptSvg(
  scene: SceneAsset,
  worldContext: WorldContextBible | null | undefined,
  hash: string
): Promise<string> {
  await fs.mkdir(GENERATED_DIR, { recursive: true });
  const fileName = `scene_concept_${hash.slice(0, 12)}.svg`;
  const filePath = path.join(GENERATED_DIR, fileName);
  const accent = scene.accentColor || "#06B6D4";
  const directorName = worldContext?.directorStyleName || "写实电影美术";
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="576" viewBox="0 0 1024 576">
  <defs>
    <linearGradient id="sky" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#0b1020"/>
      <stop offset="52%" stop-color="${escapeXml(accent)}" stop-opacity="0.34"/>
      <stop offset="100%" stop-color="#090b12"/>
    </linearGradient>
    <radialGradient id="keylight" cx="28%" cy="32%" r="55%">
      <stop offset="0%" stop-color="${escapeXml(accent)}" stop-opacity="0.52"/>
      <stop offset="100%" stop-color="#090b12" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="1024" height="576" fill="url(#sky)"/>
  <rect width="1024" height="576" fill="url(#keylight)"/>
  <g opacity="0.22" stroke="${escapeXml(accent)}" fill="none" stroke-width="1.2">
    <line x1="0" y1="360" x2="1024" y2="360"/>
    <line x1="512" y1="360" x2="80" y2="576"/>
    <line x1="512" y1="360" x2="944" y2="576"/>
    <rect x="64" y="56" width="896" height="464" rx="14"/>
  </g>
  <rect x="52" y="42" width="188" height="32" rx="16" fill="#0f172a" fill-opacity="0.86" stroke="${escapeXml(accent)}" stroke-opacity="0.7"/>
  <text x="146" y="63" text-anchor="middle" fill="#e2e8f0" font-family="sans-serif" font-size="13" font-weight="700">SCENE CONCEPT · #${escapeXml(scene.alias)}</text>
  <text x="56" y="138" fill="#ffffff" font-family="sans-serif" font-size="34" font-weight="800">${escapeXml(scene.name)}</text>
  <text x="56" y="176" fill="#94a3b8" font-family="sans-serif" font-size="16">导演美学：${escapeXml(directorName.slice(0, 38))}</text>
  <rect x="56" y="214" width="912" height="122" rx="12" fill="#0b0f1c" fill-opacity="0.8" stroke="#ffffff" stroke-opacity="0.12"/>
  <text x="76" y="246" fill="#38bdf8" font-family="sans-serif" font-size="14" font-weight="700">空间环境与陈设</text>
  <text x="76" y="274" fill="#e2e8f0" font-family="sans-serif" font-size="15">${escapeXml(scene.environment.slice(0, 62))}</text>
  <text x="76" y="302" fill="#cbd5e1" font-family="sans-serif" font-size="14">${escapeXml(scene.environment.slice(62, 126))}</text>
  <rect x="56" y="356" width="912" height="114" rx="12" fill="#0b0f1c" fill-opacity="0.8" stroke="#ffffff" stroke-opacity="0.12"/>
  <text x="76" y="388" fill="#fbbf24" font-family="sans-serif" font-size="14" font-weight="700">物理光源与镜头调度</text>
  <text x="76" y="416" fill="#fde68a" font-family="sans-serif" font-size="14">${escapeXml(scene.lighting.slice(0, 66))}</text>
  <text x="76" y="444" fill="#cbd5e1" font-family="sans-serif" font-size="13">${escapeXml(scene.cameraNotes.slice(0, 74))}</text>
  <text x="56" y="514" fill="#64748b" font-family="monospace" font-size="12">DramaFlow Pre-Production Concept Art · ${escapeXml(worldContext?.colorPalette?.slice(0, 56) || "Cinematic Palette")}</text>
</svg>`;
  await fs.writeFile(filePath, svg, "utf-8");
  return `/api/media/${fileName}`;
}

/**
 * Pre-Production Bible Art Generator:
 * One-click batch portrait generation for all @characters OR concept art generation for all #scenes,
 * so directors can inspect and approve cast looks & set lighting BEFORE spending GPU time on I2V video!
 */
export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      kind: "characters" | "scenes" | "outfit_swap" | "props" | "scene_angles";
      characters?: CharacterAsset[];
      scenes?: SceneAsset[];
      props?: PropAsset[];
      scene?: SceneAsset;
      character?: CharacterAsset;
      outfitId?: string;
      worldContext?: WorldContextBible | null;
      force?: boolean;
      settings?: RuntimeSettings;
    };

    const director = getDirectorPreset(body.worldContext?.directorStyleId);
    const useLiveComfy =
      body.settings?.mode === "live" &&
      body.settings.comfyui.enabled &&
      Boolean(body.settings.comfyui.serverUrl);

    // Single-character face-locked outfit try-on via Qwen-Image-Edit 2511 (or Qwen-Image 2512 fallback)
    if (body.kind === "outfit_swap" && body.character && body.outfitId) {
      const c = body.character;
      const targetOutfit = (c.outfits ?? []).find((o) => o.id === body.outfitId);
      if (!targetOutfit) {
        return NextResponse.json({ error: "未找到指定戏服槽位" }, { status: 400 });
      }
      const guard = evaluateSafetyGuardrail([c.name, c.appearance, targetOutfit.description]);
      if (!guard.allowed) {
        return NextResponse.json({ error: guard.reason ?? "触发合规护栏" }, { status: 400 });
      }
      const hash = createHash("sha256")
        .update(`outfit_swap|${c.id}|${targetOutfit.id}|${targetOutfit.description}|${Date.now()}`)
        .digest("hex");

      let imageUrl = "";
      let provider = "sandbox-outfit-swap";

      if (useLiveComfy && body.settings) {
        try {
          const inv = await getComfyInventory(body.settings.comfyui.serverUrl);
          const basePortrait = c.referenceImages?.[0];
          if (
            basePortrait &&
            !/\.svg($|\?)/i.test(basePortrait) &&
            canUseQwenImageEditMultiRef(inv)
          ) {
            const uploadedBase = await uploadImageToComfyUI({
              serverUrl: body.settings.comfyui.serverUrl,
              imageUrl: basePortrait,
            });
            const editPrompt = compileMultiCharacterEditPrompt({
              rawChinesePrompt: `单人半身影视定妆照，自然站姿，清晰展示人物面容与整套【${targetOutfit.name}】穿搭细节`,
              characters: [{ asset: c, outfit: targetOutfit, imageSlot: 1 }],
              worldContext: body.worldContext,
            });
            const use8Step = canUseQwenEdit8StepLora(inv);
            const wf = buildQwenImageEditMultiRefWorkflow({
              image1: uploadedBase,
              prompt: editPrompt.prompt,
              negativePrompt: editPrompt.negativePrompt,
              width: 768,
              height: 1024,
              seed: Math.floor(Math.random() * 800_000_000) + 10_000,
              use8StepLora: use8Step,
              steps: use8Step ? 8 : 4,
            });
            const res = await executeComfyWorkflow({
              serverUrl: body.settings.comfyui.serverUrl,
              workflow: wf,
              contentHash: hash,
              mediaKind: "image",
            });
            imageUrl = res.fileUrl;
            provider = "live:comfyui-qwen-edit-outfit-swap";
          } else if (canUseQwenImage2512(inv)) {
            const qwenCompiled = compileCharacterPortraitPromptForQwenImage({
              character: c,
              outfitOverride: targetOutfit,
              worldContext: body.worldContext,
            });
            const wf = injectComfyTemplate(QWEN_IMAGE_2512_T2I_COMFY_TEMPLATE, {
              PROMPT: qwenCompiled.prompt,
              NEGATIVE_PROMPT: qwenCompiled.negativePrompt,
              SEED: qwenCompiled.distinctSeed + 31,
              STEPS: 8,
              WIDTH: 768,
              HEIGHT: 1024,
            });
            const res = await executeComfyWorkflow({
              serverUrl: body.settings.comfyui.serverUrl,
              workflow: wf,
              contentHash: hash,
              mediaKind: "image",
            });
            imageUrl = res.fileUrl;
            provider = "live:comfyui-qwen2512-outfit";
          }
        } catch {
          // graceful fallback
        }
      }

      if (!imageUrl) {
        const out = await runSandboxCharacter(
          {
            label: `换装定妆 · @${c.alias}[${targetOutfit.name}]`,
            nodeType: "character",
            status: "idle",
            progress: 0,
            assetId: c.id,
            alias: c.alias,
            name: c.name,
            role: `${c.role} · ${targetOutfit.name}`,
            appearance: c.appearance,
            outfit: targetOutfit.description,
            styleTags: c.styleTags,
            loraName: c.loraName,
            voiceId: c.voiceId,
            accentColor: c.accentColor,
          },
          hash
        );
        imageUrl = out.imageUrl ?? "";
      }

      return NextResponse.json({
        kind: "outfit_swap",
        characterId: c.id,
        outfitId: targetOutfit.id,
        imageUrl,
        provider,
      });
    }

    if (body.kind === "characters") {
      const list = body.characters ?? [];
      if (list.length === 0) {
        return NextResponse.json({ error: "当前项目暂无角色资产" }, { status: 400 });
      }
      const results: Array<{ id: string; alias: string; imageUrl: string; provider: string }> = [];
      const comfyInv =
        useLiveComfy && body.settings
          ? await getComfyInventory(body.settings.comfyui.serverUrl)
          : null;
      const preferQwen2512 =
        !body.settings?.comfyui.customT2iTemplate && canUseQwenImage2512(comfyInv);

      for (let i = 0; i < list.length; i++) {
        const c = list[i];
        if (!body.force && c.referenceImages && c.referenceImages.length > 0) {
          results.push({
            id: c.id,
            alias: c.alias,
            imageUrl: c.referenceImages[0],
            provider: "existing",
          });
          continue;
        }
        const guard = evaluateSafetyGuardrail([c.name, c.appearance, c.outfit]);
        if (!guard.allowed) continue;

        const hash = createHash("sha256")
          .update(`${c.id}|slot:${i}|${c.appearance}|${c.outfit}|${director?.id ?? ""}|${Date.now()}`)
          .digest("hex");

        let imageUrl = "";
        let provider = "sandbox-character";

        if (useLiveComfy && body.settings) {
          try {
            if (preferQwen2512) {
              const qwenChar = compileCharacterPortraitPromptForQwenImage({
                character: { ...c, castIndex: i },
                worldContext: body.worldContext,
              });
              const wf = injectComfyTemplate(QWEN_IMAGE_2512_T2I_COMFY_TEMPLATE, {
                PROMPT: qwenChar.prompt,
                NEGATIVE_PROMPT: qwenChar.negativePrompt,
                SEED: qwenChar.distinctSeed,
                STEPS: 8,
                WIDTH: 768,
                HEIGHT: 1024,
              });
              const res = await executeComfyWorkflow({
                serverUrl: body.settings.comfyui.serverUrl,
                workflow: wf,
                contentHash: hash,
                mediaKind: "image",
              });
              imageUrl = res.fileUrl;
              provider = `live:comfyui-qwen2512-portrait:${qwenChar.gender}`;
            } else {
              const compiledChar = compileCharacterPortraitPromptForFlux({
                character: { ...c, castIndex: i },
                worldContext: body.worldContext,
              });
              const baseTpl = parseCustomComfyTemplate(
                body.settings.comfyui.customT2iTemplate,
                FLUX_T2I_COMFY_TEMPLATE
              );
              const wf = injectComfyTemplate(baseTpl, {
                PROMPT: compiledChar.prompt,
                NEGATIVE_PROMPT: compiledChar.negativePrompt,
                SEED: compiledChar.distinctSeed,
                STEPS: 20,
                WIDTH: 768,
                HEIGHT: 1024,
                LORA_NAME: c.loraName || "none",
                LORA_STRENGTH: 0.75,
              });
              const res = await executeComfyWorkflow({
                serverUrl: body.settings.comfyui.serverUrl,
                workflow: wf,
                contentHash: hash,
                mediaKind: "image",
              });
              imageUrl = res.fileUrl;
              provider = `live:comfyui-flux-portrait:${compiledChar.gender}`;
            }
          } catch {
            // graceful fallback below
          }
        }

        if (!imageUrl) {
          const out = await runSandboxCharacter(
            {
              label: `角色圣经 · @${c.alias}`,
              nodeType: "character",
              status: "idle",
              progress: 0,
              assetId: c.id,
              alias: c.alias,
              name: c.name,
              role: c.role,
              personality: c.personality,
              personalityAnchors: c.personalityAnchors,
              signatureProps: c.signatureProps,
              appearance: c.appearance,
              outfit: c.outfit,
              styleTags: c.styleTags,
              loraName: c.loraName,
              voiceId: c.voiceId,
              accentColor: c.accentColor,
            },
            hash
          );
          imageUrl = out.imageUrl ?? "";
          provider = "sandbox-character";
        }

        if (imageUrl) {
          results.push({ id: c.id, alias: c.alias, imageUrl, provider });
        }
      }

      return NextResponse.json({ kind: "characters", generated: results });
    }

    // Batch studio turnaround reference generation for $props
    if (body.kind === "props") {
      const propList = body.props ?? [];
      if (propList.length === 0) {
        return NextResponse.json({ error: "当前项目暂无道具/产品资产" }, { status: 400 });
      }
      const propResults: Array<{
        id: string;
        alias: string;
        imageUrl: string;
        provider: string;
      }> = [];
      const propComfyInv =
        useLiveComfy && body.settings
          ? await getComfyInventory(body.settings.comfyui.serverUrl)
          : null;
      const preferQwenProp =
        !body.settings?.comfyui.customT2iTemplate &&
        canUseQwenImage2512(propComfyInv);

      for (let i = 0; i < propList.length; i++) {
        const pr = propList[i];
        if (
          !body.force &&
          pr.referenceImages &&
          pr.referenceImages.length > 0 &&
          !/\.svg($|\?)/i.test(pr.referenceImages[0])
        ) {
          propResults.push({
            id: pr.id,
            alias: pr.alias,
            imageUrl: pr.referenceImages[0],
            provider: pr.isRealProductPhoto ? "real-product-photo" : "existing",
          });
          continue;
        }
        const guard = evaluateSafetyGuardrail([pr.name, pr.materialSpec, pr.description]);
        if (!guard.allowed) continue;

        const hash = createHash("sha256")
          .update(`prop|${pr.id}|${pr.materialSpec}|${pr.description}|${Date.now()}`)
          .digest("hex");

        let imageUrl = "";
        let provider = "sandbox-prop-turnaround";

        if (useLiveComfy && body.settings) {
          try {
            const compiledProp = compilePropStudioTurnaroundPrompt({
              prop: pr,
              worldContext: body.worldContext,
            });
            if (preferQwenProp) {
              const wf = injectComfyTemplate(QWEN_IMAGE_2512_T2I_COMFY_TEMPLATE, {
                PROMPT: compiledProp.prompt,
                NEGATIVE_PROMPT: compiledProp.negativePrompt,
                SEED: 520000 + i * 7919,
                STEPS: 8,
                WIDTH: 1024,
                HEIGHT: 1024,
              });
              const res = await executeComfyWorkflow({
                serverUrl: body.settings.comfyui.serverUrl,
                workflow: wf,
                contentHash: hash,
                mediaKind: "image",
              });
              imageUrl = res.fileUrl;
              provider = "live:comfyui-qwen2512-prop";
            } else {
              const baseTpl = parseCustomComfyTemplate(
                body.settings.comfyui.customT2iTemplate,
                FLUX_T2I_COMFY_TEMPLATE
              );
              const wf = injectComfyTemplate(baseTpl, {
                PROMPT: `studio product turnaround sheet on neutral white backdrop, front and 3/4 angle, ${pr.name}, ${pr.materialSpec}`,
                NEGATIVE_PROMPT: "hands, person, face, text, watermark, blurry",
                SEED: 520000 + i * 7919,
                STEPS: 18,
                WIDTH: 1024,
                HEIGHT: 1024,
                LORA_NAME: "none",
                LORA_STRENGTH: 0,
              });
              const res = await executeComfyWorkflow({
                serverUrl: body.settings.comfyui.serverUrl,
                workflow: wf,
                contentHash: hash,
                mediaKind: "image",
              });
              imageUrl = res.fileUrl;
              provider = "live:comfyui-flux-prop";
            }
          } catch {
            // graceful fallback below
          }
        }

        if (!imageUrl) {
          await fs.mkdir(GENERATED_DIR, { recursive: true });
          const fileName = `prop_studio_${hash.slice(0, 12)}.svg`;
          const accent = pr.accentColor || "#F59E0B";
          const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024"><rect width="1024" height="1024" fill="#10131c"/><rect x="64" y="64" width="896" height="896" rx="28" fill="#171c28" stroke="${escapeXml(accent)}" stroke-opacity="0.55" stroke-width="2"/><text x="108" y="138" fill="${escapeXml(accent)}" font-family="sans-serif" font-size="22" font-weight="700">PROP MASTER · $${escapeXml(pr.alias)}</text><text x="108" y="210" fill="#ffffff" font-family="sans-serif" font-size="44" font-weight="800">${escapeXml(pr.name)}</text><text x="108" y="290" fill="#cbd5e1" font-family="sans-serif" font-size="24">${escapeXml(pr.materialSpec.slice(0, 42))}</text><text x="108" y="340" fill="#94a3b8" font-family="sans-serif" font-size="22">${escapeXml(pr.description.slice(0, 46))}</text></svg>`;
          await fs.writeFile(path.join(GENERATED_DIR, fileName), svg, "utf-8");
          imageUrl = `/api/media/${fileName}`;
        }

        propResults.push({ id: pr.id, alias: pr.alias, imageUrl, provider });
      }

      return NextResponse.json({ kind: "props", generated: propResults });
    }

    // Same-source multi-angle scene variants via QwenMultiangleCameraNode + Qwen-Edit 2511
    if (body.kind === "scene_angles" && body.scene) {
      const sc = body.scene;
      if (!sc.referenceImageUrl || /\.svg($|\?)/i.test(sc.referenceImageUrl)) {
        return NextResponse.json(
          { error: "请先为该场景生成实景概念母版图，再派生多机位视角" },
          { status: 400 }
        );
      }

      const angleSpecs = [
        { id: "side_45", label: "45°侧景机位", horizontalAngle: 45, verticalAngle: 0, zoom: 5 },
        { id: "over_shoulder", label: "反打近景机位", horizontalAngle: 145, verticalAngle: 4, zoom: 6.5 },
        { id: "high_angle", label: "俯瞰调度机位", horizontalAngle: 25, verticalAngle: 26, zoom: 4 },
      ];
      const variants: SceneCameraAngleVariant[] = [];

      if (useLiveComfy && body.settings) {
        const inv = await getComfyInventory(body.settings.comfyui.serverUrl);
        if (canUseQwenMultiangle(inv)) {
          const uploadedSrc = await uploadImageToComfyUI({
            serverUrl: body.settings.comfyui.serverUrl,
            imageUrl: sc.referenceImageUrl,
          });
          const use8Step = canUseQwenEdit8StepLora(inv);
          for (let idx = 0; idx < angleSpecs.length; idx++) {
            const spec = angleSpecs[idx];
            const hash = createHash("sha256")
              .update(`scene_angle|${sc.id}|${spec.id}|${Date.now()}`)
              .digest("hex");
            const wf = buildQwenMultiangleReshootWorkflow({
              sourceImage: uploadedSrc,
              prompt: `严格保持原场景「${sc.name}」的墙面陈设、物理光照色温与建筑材质完全一致，无人空镜`,
              horizontalAngle: spec.horizontalAngle,
              verticalAngle: spec.verticalAngle,
              zoom: spec.zoom,
              width: 1024,
              height: 576,
              seed: 610000 + idx * 977,
              use8StepLora: use8Step,
              steps: use8Step ? 8 : 4,
            });
            const res = await executeComfyWorkflow({
              serverUrl: body.settings.comfyui.serverUrl,
              workflow: wf,
              contentHash: hash,
              mediaKind: "image",
            });
            variants.push({
              ...spec,
              imageUrl: res.fileUrl,
            });
          }
        }
      }

      return NextResponse.json({
        kind: "scene_angles",
        sceneId: sc.id,
        variants,
      });
    }

    // Scenes batch concept art
    const scenes = body.scenes ?? [];
    if (scenes.length === 0) {
      return NextResponse.json({ error: "当前项目暂无场景圣经" }, { status: 400 });
    }
    const sceneResults: Array<{
      id: string;
      alias: string;
      imageUrl: string;
      provider: string;
    }> = [];
    const sceneComfyInv =
      useLiveComfy && body.settings
        ? await getComfyInventory(body.settings.comfyui.serverUrl)
        : null;
    const preferQwenScene =
      !body.settings?.comfyui.customT2iTemplate &&
      canUseQwenImage2512(sceneComfyInv);

    for (let i = 0; i < scenes.length; i++) {
      const sc = scenes[i];
      if (
        !body.force &&
        sc.referenceImageUrl &&
        !sc.referenceImageUrl.startsWith("/api/media/generated/") &&
        !/\.svg($|\?)/i.test(sc.referenceImageUrl)
      ) {
        sceneResults.push({
          id: sc.id,
          alias: sc.alias,
          imageUrl: sc.referenceImageUrl,
          provider: "existing",
        });
        continue;
      }
      const guard = evaluateSafetyGuardrail([sc.name, sc.environment, sc.lighting]);
      if (!guard.allowed) continue;

      const hash = createHash("sha256")
        .update(`${sc.id}|${sc.environment}|${sc.lighting}|${director?.id ?? ""}|${Date.now()}`)
        .digest("hex");

      let imageUrl = "";
      let provider = "sandbox-scene-concept";

      if (useLiveComfy && body.settings) {
        try {
          if (preferQwenScene) {
            const qwenScene = compileSceneConceptPromptForQwenImage({
              scene: sc,
              worldContext: body.worldContext,
            });
            const wf = injectComfyTemplate(QWEN_IMAGE_2512_T2I_COMFY_TEMPLATE, {
              PROMPT: qwenScene.prompt,
              NEGATIVE_PROMPT: qwenScene.negativePrompt,
              SEED: 410000 + i * 7919,
              STEPS: 8,
              WIDTH: 1024,
              HEIGHT: 576,
            });
            const res = await executeComfyWorkflow({
              serverUrl: body.settings.comfyui.serverUrl,
              workflow: wf,
              contentHash: hash,
              mediaKind: "image",
            });
            imageUrl = res.fileUrl;
            provider = "live:comfyui-qwen2512-scene";
          } else {
            const prompt = compileSceneConceptPromptForFlux({
              scene: sc,
              worldContext: body.worldContext,
            });
            const baseTpl = parseCustomComfyTemplate(
              body.settings.comfyui.customT2iTemplate,
              FLUX_T2I_COMFY_TEMPLATE
            );
            const wf = injectComfyTemplate(baseTpl, {
              PROMPT: prompt,
              NEGATIVE_PROMPT: "text, watermark, people, person, man, woman, deformed architecture, blurry, lowres",
              SEED: 410000 + i * 7919,
              STEPS: 18,
              WIDTH: 1024,
              HEIGHT: 576,
              LORA_NAME: "none",
              LORA_STRENGTH: 0,
            });
            const res = await executeComfyWorkflow({
              serverUrl: body.settings.comfyui.serverUrl,
              workflow: wf,
              contentHash: hash,
              mediaKind: "image",
            });
            imageUrl = res.fileUrl;
            provider = "live:comfyui-flux-scene";
          }
        } catch {
          // graceful fallback
        }
      }

      if (!imageUrl) {
        imageUrl = await generateSandboxSceneConceptSvg(sc, body.worldContext, hash);
      }
      sceneResults.push({ id: sc.id, alias: sc.alias, imageUrl, provider });
    }

    return NextResponse.json({ kind: "scenes", generated: sceneResults });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "批量生成圣经视觉图失败" },
      { status: 400 }
    );
  }
}
