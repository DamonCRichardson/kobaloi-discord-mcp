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
    const notifications: string[] = [];

    // Listen for notifications
    client.setNotificationHandler(ResourceUpdatedNotificationSchema, (notification: any) => {
      if (notification.params.uri === `discord://channel/${channelId}/latest`) {
        notifications.push('updated');
      }
    });

    client.setNotificationHandler(
      z.object({
        method: z.literal('notifications/discord/event'),
        params: z.any()
      }),
      (notification: any) => {
        notifications.push('event');
      }
    );

    // Subscribe to the resource
    await client.subscribeResource({ uri: `discord://channel/${channelId}/latest` });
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

    // Wait for notifications to arrive
    await waitFor(() => notifications.includes('updated') && notifications.includes('event'));

    // Check if resource read returns the new message
    const resource = await client.readResource({ uri: `discord://channel/${channelId}/messages` });
    const messages = JSON.parse(resource.contents[0].text);
    expect(Array.isArray(messages)).toBe(true);
    expect(messages.length).toBeGreaterThan(0);
    expect(messages[messages.length - 1].content).toBe('Hello from test!');
  });
});