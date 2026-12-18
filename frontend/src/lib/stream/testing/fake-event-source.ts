import { vi } from "vitest";

export class FakeEventSource {
  static sources: FakeEventSource[] = [];
  onopen: (() => void) | null = null;
  onerror: (() => void) | null = null;
  private listeners = new Map<string, ((event: MessageEvent) => void)[]>();
  close = vi.fn();
  constructor(public url: string) { FakeEventSource.sources.push(this); }
  addEventListener(name: string, listener: (event: MessageEvent) => void) {
    this.listeners.set(name, [...(this.listeners.get(name) ?? []), listener]);
  }
  emit(name: string, value: unknown) {
    if (this.close.mock.calls.length) return;
    for (const listener of this.listeners.get(name) ?? []) listener(new MessageEvent(name, { data: JSON.stringify(value) }));
  }
}
