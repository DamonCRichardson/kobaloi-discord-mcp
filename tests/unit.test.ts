import { describe, it, expect, beforeEach } from 'vitest';
import { SubscriptionRegistry } from '../src/mcp/registry.js';

describe('SubscriptionRegistry', () => {
  let registry: SubscriptionRegistry;

  beforeEach(() => {
    registry = new SubscriptionRegistry();
  });

  it('should subscribe and unsubscribe correctly', () => {
    registry.subscribe('discord://guilds', 'session-1');
    expect(registry.getSubscribers('discord://guilds').has('session-1')).toBe(true);

    registry.unsubscribe('discord://guilds', 'session-1');
    expect(registry.getSubscribers('discord://guilds').size).toBe(0);
  });

  it('should match templates', () => {
    registry.subscribe('discord://guild/{guild_id}/info', 'session-1');
    
    const subscribers = registry.getSubscribers('discord://guild/123/info');
    expect(subscribers.has('session-1')).toBe(true);

    const subscribers2 = registry.getSubscribers('discord://guild/abc/info');
    expect(subscribers2.has('session-1')).toBe(true);

    const subscribers3 = registry.getSubscribers('discord://guild/123/other');
    expect(subscribers3.size).toBe(0);
  });

  it('should not expose internal subscriber sets', () => {
    registry.subscribe('discord://guilds', 'session-1');
    const subs = registry.getSubscribers('discord://guilds');
    subs.add('session-hack');
    expect(registry.getSubscribers('discord://guilds').has('session-hack')).toBe(false);
  });

  it('should unsubscribe all for a session', () => {
    registry.subscribe('discord://guilds', 'session-1');
    registry.subscribe('discord://guild/123/info', 'session-1');
    registry.subscribe('discord://guild/123/info', 'session-2');

    registry.unsubscribeAll('session-1');

    expect(registry.getSubscribers('discord://guilds').size).toBe(0);
    expect(registry.getSubscribers('discord://guild/123/info').has('session-2')).toBe(true);
  });
});
