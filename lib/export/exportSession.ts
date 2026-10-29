// Identity fences UI callbacks/downloads independently of when an encoder settles.
export class ExportSession {
  private active: AbortController | null = null;

  begin() {
    this.cancel();
    const controller = new AbortController();
    this.active = controller;
    return {
      signal: controller.signal,
      isCurrent: () => this.active === controller && !controller.signal.aborted,
      finish: () => { if (this.active === controller) this.active = null; },
    };
  }

  cancel(): void {
    const previous = this.active;
    this.active = null;
    previous?.abort();
  }
}
