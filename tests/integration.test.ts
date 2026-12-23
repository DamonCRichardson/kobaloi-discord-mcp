import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { ResourceUpdatedNotificationSchema } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";

/** Poll a condition until true, failing after a timeout (avoids fixed sleeps). */
async function waitFor(check: () => boolean, timeoutMs = 5000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!check()) {
    if (Date.now() > deadline) {
      throw new Error('Timed out waiting for expected notification');
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

describe('Integration Test', () => {
  let client: Client;
  let transport: StdioClientTransport;

  beforeAll(async () => {
    transport = new StdioClientTransport({
      command: 'node',
      args: ['dist/index.js'],
      env: { ...process.env, MOCK: '1' }
    });

    client = new Client({
      name: "test-client",
      version: "1.0.0"
    }, {
      capabilities: {}
    });

    await client.connect(transport);
  });

  afterAll(async () => {
    await client.close();
  });

  it('should notify on new messages', async () => {
    const channelId = 'channel-1';
    const notifiedUris: string[] = [];
    const events: string[] = [];

    // Listen for notifications
    client.setNotificationHandler(ResourceUpdatedNotificationSchema, (notification) => {
      notifiedUris.push(notification.params.uri);
    });

    client.setNotificationHandler(
      z.object({
        method: z.literal('notifications/discord/event'),
        params: z.any()
      }),
      () => {
        events.push('event');
      }
    );

    // Subscribe to the resource
    await client.subscribeResource({ uri: `discord://channel/${channelId}/latest` });
    await client.subscribeResource({ uri: `discord://channel/${channelId}/messages` });
    await client.subscribeResource({ uri: 'notifications/discord/event' });

    // Inject a message using the mock tool
    const result = await client.callTool({
      name: 'mock_post_message',
      arguments: {
        channel_id: channelId,
        author_id: 'user-2',
        author_name: 'Bob',
        content: 'Hello from test!'
      }
    });

    expect(result.isError).toBeFalsy();

    // Wait for notifications to arrive: bots may subscribe to either the
    // /latest or the /messages resource, so both URIs must be notified.
    await waitFor(() =>
      notifiedUris.includes(`discord://channel/${channelId}/latest`) &&
      notifiedUris.includes(`discord://channel/${channelId}/messages`) &&
      events.includes('event')
    );

    // Check if resource read returns the new message
    const resource = await client.readResource({ uri: `discord://channel/${channelId}/messages` });
    const payload = JSON.parse(resource.contents[0].text);
    expect(payload.channelName).toBe('#general');
    expect(Array.isArray(payload.messages)).toBe(true);
    const messages = payload.messages;
    expect(messages.length).toBeGreaterThan(0);
    expect(messages[messages.length - 1].content).toBe('Hello from test!');
  });

  it('should return the newest message with channel and sender metadata on /latest', async () => {
    const channelId = 'channel-2';
    await client.callTool({
      name: 'mock_post_message',
      arguments: {
        channel_id: channelId,
        author_id: 'user-1',
        author_name: 'Alice',
        content: 'first message'
      }
    });
    await client.callTool({
      name: 'mock_post_message',
      arguments: {
        channel_id: channelId,
        author_id: 'user-2',
        author_name: 'Bob',
        content: 'newest message'
      }
    });

    const resource = await client.readResource({ uri: `discord://channel/${channelId}/latest` });
    const payload = JSON.parse(resource.contents[0].text);

    // channelName, authorName and content must lead the payload (in this
    // order) so short reads identify channel, sender and text immediately.
    expect(Object.keys(payload).slice(0, 3)).toEqual(['channelName', 'authorName', 'content']);
    expect(payload.channelName).toBe('#random');
    expect(payload.authorName).toBe('Bob');
    expect(payload.content).toBe('newest message');

    // Remaining fields follow: timestamp, id, channelId, guildId, authorId,
    // reactions (relative order preserved).
    const rest = Object.keys(payload).slice(3);
    expect(rest.indexOf('timestamp')).toBeLessThan(rest.indexOf('id'));
    expect(rest.indexOf('id')).toBeLessThan(rest.indexOf('channelId'));
    expect(rest.indexOf('channelId')).toBeLessThan(rest.indexOf('guildId'));
    expect(rest.indexOf('guildId')).toBeLessThan(rest.indexOf('authorId'));
    expect(rest.indexOf('authorId')).toBeLessThan(rest.indexOf('reactions'));
    expect(payload.timestamp).toBeTruthy();
    expect(payload.channelId).toBe(channelId);
    expect(payload.guildId).toBe('guild-1');
    expect(payload.authorId).toBe('user-2');
    expect(payload.reactions).toEqual([]);
  });

  it('should label /messages reads with the channel name', async () => {
    const resource = await client.readResource({ uri: 'discord://channel/channel-1/messages' });
    const payload = JSON.parse(resource.contents[0].text);
    expect(payload.channelName).toBe('#general');
    expect(Array.isArray(payload.messages)).toBe(true);
    // The message data itself is unchanged.
    expect(payload.messages[0]).toMatchObject({
      id: 'msg-1',
      channelId: 'channel-1',
      authorName: 'Alice',
      content: 'Hello from Mock!',
    });
  });

  it('should list concrete channel resources so clients can subscribe', async () => {
    // Spec-conformant clients (e.g. Kobaloi) subscribe to the concrete URIs
    // returned by resources/list; templates alone are not subscribable.
    const { resources } = await client.listResources();
    const uris = resources.map((r) => r.uri);
    expect(uris).toContain('discord://guilds');
    // Mock has three text channels across two guilds (channel-4 is voice).
    expect(uris).toContain('discord://channel/channel-1/messages');
    expect(uris).toContain('discord://channel/channel-2/messages');
    expect(uris).toContain('discord://channel/channel-3/messages');
    expect(uris).not.toContain('discord://channel/channel-4/messages');
  });

  it('should list /latest alongside /messages for every allowed channel', async () => {
    // Clients that discover resources only via resources/list must be able to
    // see (and subscribe to) the /latest resource, not just /messages.
    const { resources } = await client.listResources();
    const byUri = new Map(resources.map((r) => [r.uri, r]));
    // Mock has three text channels across two guilds (channel-4 is voice).
    for (const channelId of ['channel-1', 'channel-2', 'channel-3']) {
      expect(byUri.has(`discord://channel/${channelId}/messages`)).toBe(true);
      expect(byUri.has(`discord://channel/${channelId}/latest`)).toBe(true);
    }
    // The voice channel stays hidden for both entries.
    expect(byUri.has('discord://channel/channel-4/latest')).toBe(false);
    // The /latest label names the channel and says it is the latest message.
    const latest = byUri.get('discord://channel/channel-1/latest');
    expect(latest?.name).toContain('#general');
    expect(latest?.name.toLowerCase()).toContain('latest');
  });

  it('should honor ALLOWED_CHANNEL_IDS in the resource list', async () => {
    // A second server process restricted to one channel must only list that
    // channel's resources, so clients never subscribe to filtered-out events.
    const restricted = new StdioClientTransport({
      command: 'node',
      args: ['dist/index.js'],
      env: { ...process.env, MOCK: '1', ALLOWED_CHANNEL_IDS: 'channel-2' },
    });
    const restrictedClient = new Client({ name: 'restricted-client', version: '1.0.0' }, { capabilities: {} });
    await restrictedClient.connect(restricted);
    try {
      const { resources } = await restrictedClient.listResources();
      const uris = resources.map((r) => r.uri);
      expect(uris).toContain('discord://channel/channel-2/messages');
      expect(uris).not.toContain('discord://channel/channel-1/messages');
      expect(uris).not.toContain('discord://channel/channel-3/messages');
      // The allowlist gates /latest the same way as /messages.
      expect(uris).toContain('discord://channel/channel-2/latest');
      expect(uris).not.toContain('discord://channel/channel-1/latest');
      expect(uris).not.toContain('discord://channel/channel-3/latest');
    } finally {
      await restrictedClient.close();
    }
  });
});