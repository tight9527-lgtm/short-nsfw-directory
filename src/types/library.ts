import type { ShotSpec } from "./workflow";

export interface GlobalCharacterCard {
  id: string;
  name: string;
  alias: string;
  role: string;
  appearance: string;
  outfit: string;
  styleTags: string;
  loraName: string;
  voiceId: string;
  accentColor: string;
  referenceImages: string[];
  tags: string[];
  sourceProjectName?: string;
  usageCount: number;
  syntheticOnly: true;
  createdAt: string;
  updatedAt: string;
}

export interface GlobalLoraAsset {
  id: string;
  name: string;
  fileName: string;
  baseModel: "flux-dev" | "wan22-14b" | "sdxl-illustrious" | "ltx-2";
  category: "character" | "style" | "motion" | "lighting";
  recommendedStrength: number;
  triggerWords: string;
  description: string;
  tags: string[];
  usageCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface GlobalCameraPreset {
  id: string;
  name: string;
  category: "hook" | "dialogue" | "action" | "atmosphere" | "cliffhanger";
  shotSize: ShotSpec["shotSize"];
  cameraMove: ShotSpec["cameraMove"];
  durationSec: number;
  promptTemplate: string;
  lightingHint: string;
  useLightningLora: boolean;
  tags: string[];
  usageCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface GlobalAssetLibrary {
  version: number;
  updatedAt: string;
  characters: GlobalCharacterCard[];
  loras: GlobalLoraAsset[];
  cameraPresets: GlobalCameraPreset[];
}

export type GlobalLibraryKind = "characters" | "loras" | "cameraPresets";
