import { EventEmitter } from 'events';

export class SubscriptionRegistry extends EventEmitter {
  private subscriptions: Map<string, Set<string>> = new Map();

  subscribe(uri: string, sessionId: string) {
    if (!this.subscriptions.has(uri)) {
      this.subscriptions.set(uri, new Set());
    }
    this.subscriptions.get(uri)!.add(sessionId);
  }

  unsubscribe(uri: string, sessionId: string) {
    const subs = this.subscriptions.get(uri);
    if (subs) {
      subs.delete(sessionId);
      if (subs.size === 0) {
        this.subscriptions.delete(uri);
      }
    }
  }

  unsubscribeAll(sessionId: string) {
    for (const [uri, subs] of Array.from(this.subscriptions.entries())) {
      subs.delete(sessionId);
      if (subs.size === 0) {
        this.subscriptions.delete(uri);
      }
    }
  }

  /** Returns a copy — callers must not be able to mutate registry state. */
  getSubscribers(uri: string): Set<string> {
    // Exact match first
    const exact = this.subscriptions.get(uri);
    if (exact && exact.size > 0) return new Set(exact);

    // Then template patterns, e.g. subscription "discord://guild/{guild_id}/info"
    // matching "discord://guild/123/info".
    for (const [pattern, subs] of this.subscriptions.entries()) {
      if (this.uriMatchesTemplate(uri, pattern)) {
        return new Set(subs);
      }
    }

    return new Set();
  }

  private uriMatchesTemplate(uri: string, pattern: string): boolean {
    // Simple regex-based template matching
    // e.g., pattern "discord://guild/{guild_id}/info" -> regex "discord://guild/[^/]+/info"
    const escaped = pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regexPattern = escaped.replace(/\\\{[^}]+?\\\}/g, '[^/]+');
    const regex = new RegExp(`^${regexPattern}$`);
    return regex.test(uri);
  }
}