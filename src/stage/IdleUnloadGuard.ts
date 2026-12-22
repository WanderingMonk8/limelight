/**
 * Configurable Auto-Unload Idle Stage guard (PRD Section 5)
 * to free GPU buffers and protect local LLM VRAM after prolonged inactivity.
 */
export class IdleUnloadGuard {
  private timeoutMs: number;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private readonly onUnload: () => void;

  constructor(timeoutMs: number, onUnload: () => void) {
    this.timeoutMs = Math.max(0, timeoutMs);
    this.onUnload = onUnload;
  }

  getTimeoutMs(): number {
    return this.timeoutMs;
  }

  setTimeoutMs(ms: number): void {
    this.timeoutMs = Math.max(0, ms);
    if (this.timer !== null) {
      this.arm();
    }
  }

  isArmed(): boolean {
    return this.timer !== null;
  }

  /**
   * Starts or resets the idle countdown. Pass `0` timeout to disable auto-unload.
   */
  arm(): void {
    this.cancel();
    if (this.timeoutMs <= 0) return;
    this.timer = globalThis.setTimeout(() => {
      this.timer = null;
      this.onUnload();
    }, this.timeoutMs);
  }

  cancel(): void {
    if (this.timer !== null) {
      globalThis.clearTimeout(this.timer);
      this.timer = null;
    }
  }

  dispose(): void {
    this.cancel();
  }
}
