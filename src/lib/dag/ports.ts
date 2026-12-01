import type { NodeType, PortSpec, PortType, WorkflowNode } from "@/types/workflow";

export const PORT_COLORS: Record<PortType, string> = {
  text: "#A855F7",
  asset: "#F59E0B",
  shot_array: "#3B82F6",
  image: "#10B981",
  audio: "#06B6D4",
  video: "#F43F5E",
};

export const PORT_LABELS: Record<PortType, string> = {
  text: "文本",
  asset: "角色资产",
  shot_array: "分镜数组",
  image: "关键帧",
  audio: "音频/时长",
  video: "视频片段",
};

export const NODE_PORT_SPECS: Record<
  NodeType,
  { inputs: PortSpec[]; outputs: PortSpec[] }
> = {
  script: {
    inputs: [{ id: "in_text", label: "创意输入", type: "text" }],
    outputs: [
      { id: "out_shots", label: "分镜数组", type: "shot_array" },
      { id: "out_text", label: "剧本大纲", type: "text" },
    ],
  },
  character: {
    inputs: [],
    outputs: [
      { id: "out_asset", label: "角色圣经", type: "asset" },
      { id: "out_image", label: "三视图", type: "image" },
    ],
  },
  iterator: {
    inputs: [
      { id: "in_shots", label: "分镜数组", type: "shot_array" },
      { id: "in_asset", label: "全局角色", type: "asset", multiple: true },
    ],
    outputs: [{ id: "out_text", label: "单镜指令", type: "text" }],
  },
  t2i: {
    inputs: [
      { id: "in_text", label: "分镜提示", type: "text" },
      { id: "in_asset", label: "角色引用", type: "asset", multiple: true },
      { id: "in_image", label: "垫图参考", type: "image" },
    ],
    outputs: [{ id: "out_image", label: "关键帧", type: "image" }],
  },
  tts: {
    inputs: [
      { id: "in_text", label: "台词文本", type: "text" },
      { id: "in_asset", label: "声线绑定", type: "asset" },
    ],
    outputs: [{ id: "out_audio", label: "配音/时长", type: "audio" }],
  },
  i2v: {
    inputs: [
      { id: "in_image", label: "首帧图像", type: "image" },
      { id: "in_last_frame", label: "尾帧/续接", type: "image" },
      { id: "in_asset", label: "主体参考", type: "asset", multiple: true },
      { id: "in_audio", label: "配音定拍", type: "audio" },
    ],
    outputs: [
      { id: "out_video", label: "视频片段", type: "video" },
      { id: "out_image", label: "尾帧抽取", type: "image" },
    ],
  },
  lipsync: {
    inputs: [
      { id: "in_video", label: "源视频", type: "video" },
      { id: "in_audio", label: "驱动配音", type: "audio" },
    ],
    outputs: [{ id: "out_video", label: "对口型成片", type: "video" }],
  },
  upscale: {
    inputs: [{ id: "in_video", label: "源视频", type: "video" }],
    outputs: [{ id: "out_video", label: "超分补帧成片", type: "video" }],
  },
  qc: {
    inputs: [
      { id: "in_video", label: "待检视频", type: "video" },
      { id: "in_image", label: "待检静帧", type: "image" },
      { id: "in_asset", label: "基准角色", type: "asset", multiple: true },
    ],
    outputs: [{ id: "out_video", label: "质检通过", type: "video" }],
  },
  timeline: {
    inputs: [
      { id: "in_video", label: "视频轨", type: "video", multiple: true },
      { id: "in_audio", label: "音频轨", type: "audio", multiple: true },
    ],
    outputs: [],
  },
};

export function getPortSpec(
  nodeType: NodeType,
  direction: "inputs" | "outputs",
  handleId?: string | null
): PortSpec | undefined {
  const list = NODE_PORT_SPECS[nodeType]?.[direction] ?? [];
  if (!handleId) return list[0];
  return list.find((p) => p.id === handleId);
}

export function canConnectPorts(
  sourceNode: WorkflowNode,
  sourceHandle: string | null | undefined,
  targetNode: WorkflowNode,
  targetHandle: string | null | undefined
): { valid: boolean; reason?: string; portType?: PortType } {
  if (sourceNode.id === targetNode.id) {
    return { valid: false, reason: "不能将节点连接到自身" };
  }
  const srcPort = getPortSpec(sourceNode.type, "outputs", sourceHandle);
  const tgtPort = getPortSpec(targetNode.type, "inputs", targetHandle);

  if (!srcPort || !tgtPort) {
    return { valid: false, reason: "无效的连接端口" };
  }

  if (srcPort.type !== tgtPort.type) {
    return {
      valid: false,
      reason: `端口类型不兼容：${PORT_LABELS[srcPort.type]} 无法连接到 ${PORT_LABELS[tgtPort.type]}`,
    };
  }

  return { valid: true, portType: srcPort.type };
}
