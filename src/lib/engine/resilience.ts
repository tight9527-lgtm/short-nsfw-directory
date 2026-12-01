/**
 * Production resilience utilities for Live GPU / Cloud API execution:
 * - AsyncSemaphore: caps simultaneous ComfyUI GPU jobs to prevent single-GPU OOM
 * - withRetryBackoff: retries transient HTTP 429 / network timeouts with exponential backoff
 * - executeWithProviderFallback: ordered provider chain (e.g., ComfyUI -> Cloud API -> Sandbox)
 */

export class AsyncSemaphore {
  private active = 0;
  private queue: Array<() => void> = [];
  private maxConcurrency: number;

  constructor(maxConcurrency = 1) {
    this.maxConcurrency = Math.max(1, Math.floor(maxConcurrency));
  }

  setMaxConcurrency(limit: number) {
    this.maxConcurrency = Math.max(1, Math.floor(limit));
    this.drain();
  }

  private drain() {
    while (this.active < this.maxConcurrency && this.queue.length > 0) {
      const next = this.queue.shift();
      if (next) {
        this.active++;
        next();
      }
    }
  }

  async run<T>(task: () => Promise<T>): Promise<T> {
    if (this.active < this.maxConcurrency) {
      this.active++;
    } else {
      await new Promise<void>((resolve) => {
        this.queue.push(resolve);
      });
    }

    try {
      return await task();
    } finally {
      this.active = Math.max(0, this.active - 1);
      this.drain();
    }
  }
}

const globalForResilience = globalThis as unknown as {
  __dramaflowComfySemaphore?: AsyncSemaphore;
};

const comfySemaphore: AsyncSemaphore =
  globalForResilience.__dramaflowComfySemaphore ?? new AsyncSemaphore(1);
globalForResilience.__dramaflowComfySemaphore = comfySemaphore;

export async function withGpuSlot<T>(
  maxConcurrency: number,
  task: () => Promise<T>
): Promise<T> {
  comfySemaphore.setMaxConcurrency(Math.max(1, Math.min(8, maxConcurrency || 1)));
  return comfySemaphore.run(task);
}

export async function withRetryBackoff<T>(
  fn: (attempt: number) => Promise<T>,
  opts?: {
    maxRetries?: number;
    baseDelayMs?: number;
    onRetry?: (attempt: number, error: Error) => void;
  }
): Promise<T> {
  const maxRetries = Math.max(0, opts?.maxRetries ?? 1);
  const baseDelayMs = Math.max(50, opts?.baseDelayMs ?? 450);

  let lastErr: Error = new Error("Unknown execution error");
  for (let attempt = 1; attempt <= maxRetries + 1; attempt++) {
    try {
      return await fn(attempt);
    } catch (err) {
      lastErr = err instanceof Error ? err : new Error(String(err));
      if (attempt <= maxRetries) {
        opts?.onRetry?.(attempt, lastErr);
        const delay = baseDelayMs * Math.pow(2, attempt - 1);
        await new Promise((r) => setTimeout(r, delay));
      }
    }
  }
  throw lastErr;
}

export interface FallbackProviderCandidate<T> {
  name: string;
  run: () => Promise<T>;
}

export async function executeWithProviderFallback<T>(
  candidates: Array<FallbackProviderCandidate<T>>,
  opts?: {
    enableFallback?: boolean;
    onFallback?: (failedName: string, nextName: string, reason: string) => void;
  }
): Promise<{
  result: T;
  providerUsed: string;
  fallbackUsed: boolean;
  attempts: Array<{ name: string; error?: string }>;
}> {
  if (candidates.length === 0) {
    throw new Error("未提供可用的算力执行引擎候选");
  }

  const enableFallback = opts?.enableFallback !== false;
  const attempts: Array<{ name: string; error?: string }> = [];

  for (let i = 0; i < candidates.length; i++) {
    const candidate = candidates[i];
    try {
      const result = await candidate.run();
      attempts.push({ name: candidate.name });
      return {
        result,
        providerUsed: candidate.name,
        fallbackUsed: i > 0,
        attempts,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      attempts.push({ name: candidate.name, error: msg });
      if (!enableFallback || i === candidates.length - 1) {
        throw err;
      }
      const next = candidates[i + 1];
      opts?.onFallback?.(candidate.name, next.name, msg);
    }
  }

  throw new Error("所有候选引擎均执行失败");
}
