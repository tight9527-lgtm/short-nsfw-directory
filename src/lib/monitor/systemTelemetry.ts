import os from "os";
import { execFile } from "child_process";
import { promisify } from "util";

const execFileAsync = promisify(execFile);

export interface CpuTelemetry {
  usagePercent: number;
  cores: number;
  model: string;
  loadAvg: number[];
}

export interface MemoryTelemetry {
  totalBytes: number;
  usedBytes: number;
  freeBytes: number;
  usedPercent: number;
  totalGb: number;
  usedGb: number;
  freeGb: number;
  nodeRssMb: number;
  nodeHeapUsedMb: number;
}

export interface GpuDeviceTelemetry {
  index: number;
  name: string;
  utilizationPercent: number | null;
  vramUsedMb: number;
  vramTotalMb: number;
  vramUsedPercent: number;
  temperatureC: number | null;
  powerDrawW: number | null;
  driverVersion?: string;
  source: "nvidia-smi" | "comfyui";
}

export interface ComfyUIDeviceInfo {
  name: string;
  type: string;
  vramTotalMb: number;
  vramFreeMb: number;
  vramUsedMb: number;
  vramUsedPercent: number;
  torchVramUsedMb?: number;
}

export interface ComfyUITelemetry {
  serverUrl: string;
  enabled: boolean;
  status: "online" | "offline" | "unconfigured";
  latencyMs: number | null;
  comfyVersion?: string;
  pythonVersion?: string;
  pytorchVersion?: string;
  os?: string;
  queue: {
    running: number;
    pending: number;
  };
  devices: ComfyUIDeviceInfo[];
  error?: string;
}

export interface SystemTelemetrySnapshot {
  timestamp: string;
  host: {
    hostname: string;
    platform: string;
    arch: string;
    uptimeSec: number;
    cpu: CpuTelemetry;
    memory: MemoryTelemetry;
    gpuAvailable: boolean;
    gpus: GpuDeviceTelemetry[];
    gpuError?: string;
  };
  comfyui: ComfyUITelemetry;
}

interface CpuTicks {
  idle: number;
  total: number;
}

const globalMonitor = globalThis as unknown as {
  __dramaflowPrevCpuTicks?: CpuTicks;
};

function readCpuTicks(): CpuTicks {
  const cpus = os.cpus();
  let idle = 0;
  let total = 0;
  for (const cpu of cpus) {
    idle += cpu.times.idle;
    total +=
      cpu.times.user +
      cpu.times.nice +
      cpu.times.sys +
      cpu.times.idle +
      cpu.times.irq;
  }
  return { idle, total };
}

function calcPercentFromTicks(prev: CpuTicks, next: CpuTicks): number {
  const totalDiff = next.total - prev.total;
  const idleDiff = next.idle - prev.idle;
  if (totalDiff <= 0) return 0;
  const pct = ((totalDiff - idleDiff) / totalDiff) * 100;
  return Number(Math.max(0, Math.min(100, pct)).toFixed(1));
}

export async function collectCpuTelemetry(): Promise<CpuTelemetry> {
  const cpus = os.cpus();
  const model = cpus[0]?.model?.trim() || "Unknown CPU";
  let prev = globalMonitor.__dramaflowPrevCpuTicks;
  let next: CpuTicks;

  if (!prev) {
    prev = readCpuTicks();
    await new Promise((r) => setTimeout(r, 120));
    next = readCpuTicks();
  } else {
    next = readCpuTicks();
  }
  globalMonitor.__dramaflowPrevCpuTicks = next;

  const usagePercent = calcPercentFromTicks(prev, next);
  const loadAvg = os.loadavg().map((n) => Number(n.toFixed(2)));

  return {
    usagePercent,
    cores: cpus.length,
    model,
    loadAvg,
  };
}

export function collectMemoryTelemetry(): MemoryTelemetry {
  const totalBytes = os.totalmem();
  const freeBytes = os.freemem();
  const usedBytes = Math.max(0, totalBytes - freeBytes);
  const usedPercent =
    totalBytes > 0 ? Number(((usedBytes / totalBytes) * 100).toFixed(1)) : 0;
  const gb = 1024 ** 3;
  const mb = 1024 ** 2;
  const procMem = process.memoryUsage();

  return {
    totalBytes,
    usedBytes,
    freeBytes,
    usedPercent,
    totalGb: Number((totalBytes / gb).toFixed(1)),
    usedGb: Number((usedBytes / gb).toFixed(1)),
    freeGb: Number((freeBytes / gb).toFixed(1)),
    nodeRssMb: Math.round(procMem.rss / mb),
    nodeHeapUsedMb: Math.round(procMem.heapUsed / mb),
  };
}

function parseNullableNumber(raw: string | undefined): number | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.toLowerCase() === "n/a" || trimmed.includes("Not Supported")) {
    return null;
  }
  const n = Number(trimmed);
  return Number.isFinite(n) ? Number(n.toFixed(1)) : null;
}

export async function collectHostGpuTelemetry(): Promise<{
  gpuAvailable: boolean;
  gpus: GpuDeviceTelemetry[];
  gpuError?: string;
}> {
  try {
    const { stdout } = await execFileAsync(
      "nvidia-smi",
      [
        "--query-gpu=index,name,utilization.gpu,memory.used,memory.total,temperature.gpu,power.draw,driver_version",
        "--format=csv,noheader,nounits",
      ],
      { timeout: 2500, windowsHide: true }
    );

    const lines = stdout
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);

    const gpus: GpuDeviceTelemetry[] = lines.map((line, fallbackIdx) => {
      const cols = line.split(",").map((c) => c.trim());
      const index = Number.isFinite(Number(cols[0])) ? Number(cols[0]) : fallbackIdx;
      const name = cols[1] || `GPU #${index}`;
      const utilizationPercent = parseNullableNumber(cols[2]);
      const vramUsedMb = Math.round(Number(cols[3]) || 0);
      const vramTotalMb = Math.round(Number(cols[4]) || 0);
      const vramUsedPercent =
        vramTotalMb > 0
          ? Number(((vramUsedMb / vramTotalMb) * 100).toFixed(1))
          : 0;
      const temperatureC = parseNullableNumber(cols[5]);
      const powerDrawW = parseNullableNumber(cols[6]);
      const driverVersion = cols[7] || undefined;

      return {
        index,
        name,
        utilizationPercent,
        vramUsedMb,
        vramTotalMb,
        vramUsedPercent,
        temperatureC,
        powerDrawW,
        driverVersion,
        source: "nvidia-smi",
      };
    });

    return {
      gpuAvailable: gpus.length > 0,
      gpus,
    };
  } catch (err) {
    return {
      gpuAvailable: false,
      gpus: [],
      gpuError:
        err instanceof Error
          ? `未检测到 nvidia-smi（${err.message.slice(0, 80)}）`
          : "未检测到本机 NVIDIA GPU",
    };
  }
}

export async function probeComfyUIService(params: {
  serverUrl?: string;
  enabled?: boolean;
  timeoutMs?: number;
}): Promise<ComfyUITelemetry> {
  const cleanUrl = (params.serverUrl || "").trim().replace(/\/$/, "");
  const enabled = Boolean(params.enabled);

  if (!cleanUrl) {
    return {
      serverUrl: "",
      enabled,
      status: "unconfigured",
      latencyMs: null,
      queue: { running: 0, pending: 0 },
      devices: [],
      error: "尚未配置 ComfyUI 服务地址",
    };
  }

  const startedAt = Date.now();
  const timeoutMs = params.timeoutMs ?? 2500;

  const fetchWithTimeout = async (url: string) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      return await fetch(url, {
        signal: controller.signal,
        cache: "no-store",
      });
    } finally {
      clearTimeout(timer);
    }
  };

  try {
    const [statsRes, queueRes] = await Promise.all([
      fetchWithTimeout(`${cleanUrl}/system_stats`),
      fetchWithTimeout(`${cleanUrl}/queue`).catch(() => null),
    ]);
    const latencyMs = Date.now() - startedAt;

    if (!statsRes.ok) {
      return {
        serverUrl: cleanUrl,
        enabled,
        status: "offline",
        latencyMs,
        queue: { running: 0, pending: 0 },
        devices: [],
        error: `ComfyUI 返回 HTTP ${statsRes.status}`,
      };
    }

    const statsJson = (await statsRes.json()) as {
      system?: {
        os?: string;
        comfyui_version?: string;
        python_version?: string;
        pytorch_version?: string;
      };
      devices?: Array<{
        name?: string;
        type?: string;
        vram_total?: number;
        vram_free?: number;
        torch_vram_total?: number;
        torch_vram_free?: number;
      }>;
    };

    let running = 0;
    let pending = 0;
    if (queueRes && queueRes.ok) {
      try {
        const qJson = (await queueRes.json()) as {
          queue_running?: unknown[];
          queue_pending?: unknown[];
        };
        running = Array.isArray(qJson.queue_running) ? qJson.queue_running.length : 0;
        pending = Array.isArray(qJson.queue_pending) ? qJson.queue_pending.length : 0;
      } catch {
        // ignore malformed queue json
      }
    }

    const mb = 1024 * 1024;
    const devices: ComfyUIDeviceInfo[] = (statsJson.devices ?? []).map((d) => {
      const totalMb = Math.round((d.vram_total ?? 0) / mb);
      const freeMb = Math.round((d.vram_free ?? 0) / mb);
      const usedMb = Math.max(0, totalMb - freeMb);
      const usedPct =
        totalMb > 0 ? Number(((usedMb / totalMb) * 100).toFixed(1)) : 0;
      const torchTotalMb = Math.round((d.torch_vram_total ?? 0) / mb);
      const torchFreeMb = Math.round((d.torch_vram_free ?? 0) / mb);
      return {
        name: d.name || "GPU Device",
        type: d.type || "cuda",
        vramTotalMb: totalMb,
        vramFreeMb: freeMb,
        vramUsedMb: usedMb,
        vramUsedPercent: usedPct,
        torchVramUsedMb:
          torchTotalMb > 0 ? Math.max(0, torchTotalMb - torchFreeMb) : undefined,
      };
    });

    return {
      serverUrl: cleanUrl,
      enabled,
      status: "online",
      latencyMs,
      comfyVersion: statsJson.system?.comfyui_version,
      pythonVersion: statsJson.system?.python_version?.split(" ")[0],
      pytorchVersion: statsJson.system?.pytorch_version,
      os: statsJson.system?.os,
      queue: { running, pending },
      devices,
    };
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : String(err);
    const friendly = rawMsg.toLowerCase().includes("abort")
      ? `连接超时 (${timeoutMs}ms)`
      : rawMsg.includes("ECONNREFUSED") || rawMsg.includes("fetch failed")
        ? `服务未启动或不可达 (${cleanUrl})`
        : rawMsg;
    return {
      serverUrl: cleanUrl,
      enabled,
      status: "offline",
      latencyMs: null,
      queue: { running: 0, pending: 0 },
      devices: [],
      error: friendly,
    };
  }
}

export async function freeComfyUIVram(serverUrl: string): Promise<{
  ok: boolean;
  message: string;
}> {
  const cleanUrl = serverUrl.trim().replace(/\/$/, "");
  if (!cleanUrl) {
    return { ok: false, message: "未配置 ComfyUI 服务地址" };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4000);
  try {
    const res = await fetch(`${cleanUrl}/free`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ unload_models: true, free_memory: true }),
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (res.ok) {
      return { ok: true, message: "已通知 ComfyUI 卸载缓存模型并释放显存" };
    }
    return { ok: false, message: `ComfyUI /free 返回 HTTP ${res.status}` };
  } catch (err) {
    clearTimeout(timer);
    return {
      ok: false,
      message: `释放显存失败：${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

export async function collectSystemTelemetry(params: {
  comfyUrl?: string;
  comfyEnabled?: boolean;
}): Promise<SystemTelemetrySnapshot> {
  const [cpu, gpuRes, comfyui] = await Promise.all([
    collectCpuTelemetry(),
    collectHostGpuTelemetry(),
    probeComfyUIService({
      serverUrl: params.comfyUrl,
      enabled: params.comfyEnabled,
    }),
  ]);
  const memory = collectMemoryTelemetry();

  // If nvidia-smi was unavailable locally, fall back to ComfyUI reported CUDA/MPS devices
  let gpus = gpuRes.gpus;
  let gpuAvailable = gpuRes.gpuAvailable;
  if (!gpuAvailable && comfyui.status === "online" && comfyui.devices.length > 0) {
    gpus = comfyui.devices.map((d, idx) => ({
      index: idx,
      name: d.name,
      utilizationPercent: null,
      vramUsedMb: d.vramUsedMb,
      vramTotalMb: d.vramTotalMb,
      vramUsedPercent: d.vramUsedPercent,
      temperatureC: null,
      powerDrawW: null,
      source: "comfyui" as const,
    }));
    gpuAvailable = true;
  }

  return {
    timestamp: new Date().toISOString(),
    host: {
      hostname: os.hostname(),
      platform: `${os.platform()} ${os.release()}`,
      arch: os.arch(),
      uptimeSec: Math.round(os.uptime()),
      cpu,
      memory,
      gpuAvailable,
      gpus,
      gpuError: gpuAvailable ? undefined : gpuRes.gpuError,
    },
    comfyui,
  };
}
