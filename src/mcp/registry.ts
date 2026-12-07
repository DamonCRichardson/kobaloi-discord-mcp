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
    for (const [uri, subs] of this.subscriptions.entries()) {
      subs.delete(sessionId);
      if (subs.size === 0) {
        this.subscriptions.delete(uri);
      }
    }
  }

  getSubscribers(uri: string): Set<string> {
    // This is a very simple implementation. 
    // In a real MCP server, we might need to match templates.
    // For now, let's try to match exact URI or handle templates.
    
    // Exact match
    const exact = this.subscriptions.get(uri);
    if (exact && exact.size > 0) return exact;

    // Template matching (very basic)
    // e.g., discord://guild/{guild_id}/info
    for (const [pattern, subs] of this.subscriptions.entries()) {
        if (this.uriMatchesTemplate(uri, pattern)) {
            return subs;
        }
    }

    return new Set();
  }

  private uriMatchesTemplate(uri: string, pattern: string): boolean {
    // Simple regex-based template matching
    // e.g., pattern "discord://guild/{guild_id}/info" -> regex "discord://guild/[^/]+/info"
    const regexPattern = pattern.replace(/\{[^}]+\}/g, '[^/]+');
    const regex = new RegExp(`^${regexPattern}$`);
    return regex.test(uri);
  }
}
