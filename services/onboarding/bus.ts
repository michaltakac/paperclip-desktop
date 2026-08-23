// Per-thread event bus. Graph nodes publish progress here and the HTTP layer
// drains it into the SSE response, so the UI can show research and skill chips
// while a turn is still being worked on.

import type { OnboardEvent } from "./types.js";

type Listener = (event: OnboardEvent) => void;

class EventBus {
  private listeners = new Set<Listener>();
  private buffer: OnboardEvent[] = [];

  emit(event: OnboardEvent): void {
    if (this.listeners.size === 0) {
      this.buffer.push(event);
      return;
    }
    for (const listener of this.listeners) listener(event);
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    const pending = this.buffer;
    this.buffer = [];
    for (const event of pending) listener(event);
    return () => this.listeners.delete(listener);
  }
}

const buses = new Map<string, EventBus>();

export function busFor(threadId: string): EventBus {
  let bus = buses.get(threadId);
  if (!bus) {
    bus = new EventBus();
    buses.set(threadId, bus);
  }
  return bus;
}

export function disposeBus(threadId: string): void {
  buses.delete(threadId);
}
