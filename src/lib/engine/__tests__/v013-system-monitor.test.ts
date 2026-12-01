import http from "http";
import { describe, expect, it } from "vitest";
import {
  collectCpuTelemetry,
  collectMemoryTelemetry,
  collectSystemTelemetry,
  freeComfyUIVram,
  probeComfyUIService,
} from "@/lib/monitor/systemTelemetry";

describe("v0.13 ComfyUI Service & Hardware (GPU / CPU / Memory) Telemetry Monitor", () => {
  it("collects real host CPU and Memory telemetry with valid ranges", async () => {
    const cpu = await collectCpuTelemetry();
    expect(cpu.cores).toBeGreaterThanOrEqual(1);
    expect(cpu.usagePercent).toBeGreaterThanOrEqual(0);
    expect(cpu.usagePercent).toBeLessThanOrEqual(100);
    expect(cpu.model.length).toBeGreaterThan(0);

    const mem = collectMemoryTelemetry();
    expect(mem.totalBytes).toBeGreaterThan(0);
    expect(mem.usedPercent).toBeGreaterThan(0);
    expect(mem.usedPercent).toBeLessThanOrEqual(100);
    expect(mem.nodeRssMb).toBeGreaterThan(0);
  });

  it("reports ComfyUI offline gracefully when target port is unreachable", async () => {
    const res = await probeComfyUIService({
      serverUrl: "http://127.0.0.1:59997",
      enabled: true,
      timeoutMs: 800,
    });
    expect(res.status).toBe("offline");
    expect(res.error).toBeTruthy();
    expect(res.queue).toEqual({ running: 0, pending: 0 });
  });

  it("parses live ComfyUI /system_stats, /queue, and /free VRAM release endpoints accurately", async () => {
    let freedCalled = false;
    const server = http.createServer((req, res) => {
      if (req.url === "/system_stats") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            system: {
              os: "win32",
              comfyui_version: "0.3.26",
              python_version: "3.11.9 (main)",
              pytorch_version: "2.5.1+cu124",
            },
            devices: [
              {
                name: "cuda:0 NVIDIA GeForce RTX 4090",
                type: "cuda",
                vram_total: 24 * 1024 * 1024 * 1024,
                vram_free: 18 * 1024 * 1024 * 1024,
                torch_vram_total: 24 * 1024 * 1024 * 1024,
                torch_vram_free: 20 * 1024 * 1024 * 1024,
              },
            ],
          })
        );
        return;
      }
      if (req.url === "/queue") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            queue_running: [["job_1"]],
            queue_pending: [["job_2"], ["job_3"]],
          })
        );
        return;
      }
      if (req.url === "/free" && req.method === "POST") {
        freedCalled = true;
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: true }));
        return;
      }
      res.writeHead(404);
      res.end();
    });

    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const addr = server.address();
    const port = typeof addr === "object" && addr ? addr.port : 0;
    const mockUrl = `http://127.0.0.1:${port}`;

    try {
      const snap = await collectSystemTelemetry({
        comfyUrl: mockUrl,
        comfyEnabled: true,
      });

      expect(snap.comfyui.status).toBe("online");
      expect(snap.comfyui.comfyVersion).toBe("0.3.26");
      expect(snap.comfyui.pytorchVersion).toBe("2.5.1+cu124");
      expect(snap.comfyui.queue).toEqual({ running: 1, pending: 2 });
      expect(snap.comfyui.devices[0]?.vramTotalMb).toBe(24576);
      expect(snap.comfyui.devices[0]?.vramUsedMb).toBe(6144);
      expect(snap.comfyui.devices[0]?.vramUsedPercent).toBe(25);

      const freeRes = await freeComfyUIVram(mockUrl);
      expect(freeRes.ok).toBe(true);
      expect(freedCalled).toBe(true);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
