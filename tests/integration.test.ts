import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { ResourceUpdatedNotificationSchema } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import * as path from 'path';

describe('Integration Test', () => {
  let client: Client;
  let transport: StdioClientTransport;

  beforeAll(async () => {
    transport = new StdioClientTransport({
      command: 'npm',
      args: ['run', 'start:mock'],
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

    // Wait a bit for subscriptions to settle
    await new Promise(resolve => setTimeout(resolve, 500));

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
    await new Promise(resolve => setTimeout(resolve, 1000));

    expect(notifications).toContain('updated');
    expect(notifications).toContain('event');

    // Check if resource read returns the new message
    const resource = await client.readResource({ uri: `discord://channel/${channelId}/messages` });
    const messages = JSON.parse(resource.contents[0].text);
    expect(Array.isArray(messages)).toBe(true);
    expect(messages.length).toBeGreaterThan(0);
    expect(messages[messages.length - 1].content).toBe('Hello from test!');
  });
});
