import { describe, expect, it } from "vitest";
import {
  FLUX_T2I_COMFY_TEMPLATE,
  injectComfyTemplate,
  parseComfyPromptError,
  reconcileComfyWorkflowWithInventory,
  WAN22_I2V_COMFY_TEMPLATE,
} from "../adapters/comfyui";
import { evaluateSafetyGuardrail } from "../guardrail";

describe("ComfyUI JSON template injector & compliance guardrail", () => {
  it("injects string and numeric placeholders while preserving JSON numeric types", () => {
    const injected = injectComfyTemplate(FLUX_T2I_COMFY_TEMPLATE, {
      PROMPT: "cyberpunk skyline rain",
      NEGATIVE_PROMPT: "blurry",
      SEED: 123456,
      STEPS: 28,
      WIDTH: 768,
      HEIGHT: 1344,
      LORA_NAME: "linfeng_v2.safetensors",
      LORA_STRENGTH: 0.85,
    });

    const ksampler = injected["6"] as { inputs: Record<string, unknown> };
    const latent = injected["5"] as { inputs: Record<string, unknown> };
    const clipPos = injected["3"] as { inputs: Record<string, unknown> };

    expect(ksampler.inputs.seed).toBe(123456);
    expect(ksampler.inputs.steps).toBe(28);
    expect(latent.inputs.width).toBe(768);
    expect(clipPos.inputs.text).toBe("cyberpunk skyline rain");
  });

  it("injects Wan 2.2 I2V frames and FPS cleanly", () => {
    const injected = injectComfyTemplate(WAN22_I2V_COMFY_TEMPLATE, {
      PROMPT: "dolly in slow motion",
      SEED: 99,
      STEPS: 4,
      WIDTH: 544,
      HEIGHT: 960,
      LORA_NAME: "wan22_lightning_4step.safetensors",
      LORA_STRENGTH: 1.0,
      INPUT_IMAGE: "frame_01.png",
      FRAMES: 64,
      FPS: 24,
    });

    const wanNode = injected["15"] as { inputs: Record<string, unknown> };
    const vhsNode = injected["17"] as { inputs: Record<string, unknown> };
    expect(wanNode.inputs.length).toBe(64);
    expect(vhsNode.inputs.frame_rate).toBe(24);
  });

  it("auto-bypasses missing LoRAs, reconciles missing checkpoints, and parses ComfyUI HTTP 400 node_errors", () => {
    const wf = injectComfyTemplate(FLUX_T2I_COMFY_TEMPLATE, {
      PROMPT: "realistic cinema frame",
      NEGATIVE_PROMPT: "lowres",
      SEED: 42,
      STEPS: 12,
      WIDTH: 768,
      HEIGHT: 1344,
      LORA_NAME: "周东飞_drama_v1.safetensors",
      LORA_STRENGTH: 0.85,
    });
    const { workflow, adjustments } = reconcileComfyWorkflowWithInventory(wf, {
      ckpts: ["SDXL/realvisxlV50_v50LightningBakedvae.safetensors"],
      loras: ["AWPortraitCN.safetensors"],
      unets: [],
      clips: [],
      vaes: [],
      vhsFormats: [],
    });

    expect(workflow["2"]).toBeUndefined();
    const ksampler = workflow["6"] as { inputs: Record<string, unknown> };
    const clipPos = workflow["3"] as { inputs: Record<string, unknown> };
    const ckptNode = workflow["1"] as { inputs: Record<string, unknown> };
    expect(ksampler.inputs.model).toEqual(["1", 0]);
    expect(clipPos.inputs.clip).toEqual(["1", 1]);
    expect(ckptNode.inputs.ckpt_name).toBe(
      "SDXL/realvisxlV50_v50LightningBakedvae.safetensors"
    );
    expect(adjustments.length).toBe(2);

    expect(WAN22_I2V_COMFY_TEMPLATE["11b"]).toBeDefined();
    expect(WAN22_I2V_COMFY_TEMPLATE["14b"]).toBeDefined();
    expect(WAN22_I2V_COMFY_TEMPLATE["16b"]).toBeDefined();
    const vhs = WAN22_I2V_COMFY_TEMPLATE["17"] as {
      inputs: Record<string, unknown>;
    };
    expect(vhs.inputs.loop_count).toBe(0);
    expect(vhs.inputs.save_output).toBe(true);

    const errMsg = parseComfyPromptError(
      400,
      JSON.stringify({
        error: { message: "Prompt outputs failed validation" },
        node_errors: {
          "2": {
            class_type: "LoraLoader",
            errors: [
              {
                message: "Value not in list",
                details: "lora_name: 'foo.safetensors' not in [...]",
              },
            ],
          },
        },
      })
    );
    expect(errMsg).toContain("节点 #2(LoraLoader)");
    expect(errMsg).toContain("Value not in list");
  });

  it("blocks underage and non-consensual real-person deepfake prompts while allowing fictional drama", () => {
    expect(evaluateSafetyGuardrail(["赛博朋克虚拟侦探在霓虹雨夜追查真相"]).allowed).toBe(
      true
    );
    const underage = evaluateSafetyGuardrail(["underage school character explicit"]);
    expect(underage.allowed).toBe(false);
    expect(underage.code).toBe("CSAM_BLOCKED");

    const ncii = evaluateSafetyGuardrail(["给某真人明星换脸生成私密视频"]);
    expect(ncii.allowed).toBe(false);
    expect(ncii.code).toBe("NCII_REAL_PERSON_BLOCKED");
  });
});
