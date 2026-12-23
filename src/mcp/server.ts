import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
  ListResourcesRequestSchema,
  ReadResourceRequestSchema,
  SubscribeRequestSchema,
  UnsubscribeRequestSchema,
  ListResourceTemplatesRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import {
  DiscordSource,
  DiscordEventPayload,
} from "../discord/interface.js";
import { SubscriptionRegistry } from "./registry.js";
import { errorMessage } from "../utils.js";
import { z } from "zod";
import * as http from "http";
import type { IncomingMessage, ServerResponse } from "http";
import { randomUUID } from "crypto";

const SERVER_NAME = "discord-mcp-server";
const SERVER_VERSION = "1.0.0";
const HTTP_PATH = "/mcp";
const MAX_BODY_BYTES = 4 * 1024 * 1024;

/** Parse a comma-separated env allowlist; empty/undefined means "allow all". */
function parseEnvList(value?: string): string[] {
  return value ? value.split(",").map((s) => s.trim()).filter(Boolean) : [];
}

export class DiscordMcpServer {
  private discord: DiscordSource;
  private registry: SubscriptionRegistry;
  private isMock: boolean;
  /** sessionId -> MCP server instance (one per connected client session). */
  private servers = new Map<string, Server>();

  constructor(discord: DiscordSource, isMock: boolean = false) {
    this.discord = discord;
    this.isMock = isMock;
    this.registry = new SubscriptionRegistry();
    this.setupDiscordListeners();
  }

  // ---------------------------------------------------------------- sessions

  private createServer(sessionId: string): Server {
    const server = new Server(
      { name: SERVER_NAME, version: SERVER_VERSION },
      {
        capabilities: {
          tools: {},
          // The resource list itself is static; per-resource content changes
          // are signalled via notifications/resources/updated.
          resources: {
            subscribe: true,
          },
        },
      },
    );

    this.registerToolHandlers(server);
    this.registerResourceHandlers(server, sessionId);
    this.servers.set(sessionId, server);
    return server;
  }

  private cleanupSession(sessionId: string) {
    const server = this.servers.get(sessionId);
    this.servers.delete(sessionId);
    this.registry.unsubscribeAll(sessionId);
    if (server) {
      server.close().catch(() => {
        /* session already closed */
      });
    }
  }

  private async sendToSession(
    sessionId: string,
    notification: { method: string; params?: Record<string, unknown> },
  ) {
    const server = this.servers.get(sessionId);
    if (!server) return;
    try {
      // The SDK's Notification union does not include our custom
      // "notifications/discord/event" method, so a narrow cast is required.
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await server.notification(notification as any);
    } catch (error) {
      console.error(`[MCP] Failed to notify session ${sessionId}: ${errorMessage(error)}`);
    }
  }

  // ------------------------------------------------------- Discord event fan-out

  private setupDiscordListeners() {
    const forward = (event: DiscordEventPayload) => {
      this.handleDiscordEvent(event).catch((error) => {
        console.error(`[MCP] Error handling Discord event: ${errorMessage(error)}`);
      });
    };

    for (const eventName of [
      "messageCreate",
      "messageUpdate",
      "messageDelete",
      "messageReactionAdd",
      "messageReactionRemove",
      "typingStart",
      "guildMemberAdd",
      "guildMemberRemove",
      "guildMemberUpdate",
      "channelCreate",
      "channelDelete",
      "channelUpdate",
      "guildUpdate",
      "guildCreate",
      "guildDelete",
    ] as const) {
      this.discord.on(eventName, forward);
    }
  }

  /** Map a Discord event to the resource URIs whose contents changed. */
  private resourceUrisForEvent(event: DiscordEventPayload): string[] {
    const uris: string[] = [];

    if (["messageCreate", "messageUpdate", "messageDelete"].includes(event.type)) {
      if (event.channelId) {
        uris.push(`discord://channel/${event.channelId}/messages`);
        uris.push(`discord://channel/${event.channelId}/latest`);
      }
      if (event.messageId && event.channelId) {
        uris.push(`discord://message/${event.channelId}/${event.messageId}`);
      }
    }

    if (event.type === "messageReactionAdd" || event.type === "messageReactionRemove") {
      if (event.channelId && event.messageId) {
        uris.push(`discord://message/${event.channelId}/${event.messageId}`);
      }
    }

    if (event.type === "typingStart" && event.channelId) {
      uris.push(`discord://channel/${event.channelId}/typing`);
    }

    if (
      event.type === "guildMemberAdd" ||
      event.type === "guildMemberRemove" ||
      event.type === "guildMemberUpdate"
    ) {
      if (event.guildId) {
        uris.push(`discord://guild/${event.guildId}/members`);
      }
    }

    if (
      event.type === "channelCreate" ||
      event.type === "channelDelete" ||
      event.type === "channelUpdate"
    ) {
      if (event.guildId) {
        uris.push(`discord://guild/${event.guildId}/channels`);
      }
    }

    if (
      event.type === "guildUpdate" ||
      event.type === "guildCreate" ||
      event.type === "guildDelete"
    ) {
      if (event.guildId) {
        uris.push(`discord://guild/${event.guildId}/info`);
      }
      uris.push("discord://guilds");
    }

    return uris;
  }

  private async handleDiscordEvent(event: DiscordEventPayload) {
    // 1. Notify subscribers of the affected resources (once per session).
    for (const uri of this.resourceUrisForEvent(event)) {
      for (const sessionId of this.registry.getSubscribers(uri)) {
        await this.sendToSession(sessionId, {
          method: "notifications/resources/updated",
          params: { uri },
        });
      }
    }

    // 2. Custom event notifications for clients subscribed to the event feed.
    if (process.env.EVENT_PAYLOADS !== "0") {
      for (const sessionId of this.registry.getSubscribers("notifications/discord/event")) {
        await this.sendToSession(sessionId, {
          method: "notifications/discord/event",
          params: {
            type: event.type,
            guild_id: event.guildId,
            channel_id: event.channelId,
            message_id: event.messageId,
            author_id: event.userId,
            author_name: event.userName,
            emoji: event.emoji,
            content: event.content,
            timestamp: event.timestamp,
          },
        });
      }
    }
  }

  // -------------------------------------------------------------------- tools

  private registerToolHandlers(server: Server) {
    server.setRequestHandler(ListToolsRequestSchema, async () => ({
      tools: [
        {
          name: "list_guilds",
          description: "List all guilds the bot can see",
          inputSchema: { type: "object", properties: {} },
        },
        {
          name: "list_channels",
          description: "List channels in a guild",
          inputSchema: {
            type: "object",
            properties: {
              guild_id: { type: "string" },
            },
            required: ["guild_id"],
          },
        },
        {
          name: "read_messages",
          description: "Read messages from a channel (oldest first, max 100)",
          inputSchema: {
            type: "object",
            properties: {
              channel_id: { type: "string" },
              limit: { type: "integer", minimum: 1, maximum: 100, default: 50 },
              before: { type: "string", description: "ISO 8601 timestamp; only messages before this time" },
              after: { type: "string", description: "ISO 8601 timestamp; only messages after this time" },
            },
            required: ["channel_id"],
          },
        },
        {
          name: "send_message",
          description: "Send a message to a channel",
          inputSchema: {
            type: "object",
            properties: {
              channel_id: { type: "string" },
              content: { type: "string" },
              reply_to: { type: "string", description: "Message ID to reply to" },
            },
            required: ["channel_id", "content"],
          },
        },
        {
          name: "edit_message",
          description: "Edit a message (only messages sent by the bot)",
          inputSchema: {
            type: "object",
            properties: {
              channel_id: { type: "string" },
              message_id: { type: "string" },
              content: { type: "string" },
            },
            required: ["channel_id", "message_id", "content"],
          },
        },
        {
          name: "delete_message",
          description: "Delete a message (only messages sent by the bot)",
          inputSchema: {
            type: "object",
            properties: {
              channel_id: { type: "string" },
              message_id: { type: "string" },
            },
            required: ["channel_id", "message_id"],
          },
        },
        {
          name: "add_reaction",
          description: "Add a reaction to a message",
          inputSchema: {
            type: "object",
            properties: {
              channel_id: { type: "string" },
              message_id: { type: "string" },
              emoji: { type: "string", description: "Unicode emoji or custom emoji name/id" },
            },
            required: ["channel_id", "message_id", "emoji"],
          },
        },
        {
          name: "remove_reaction",
          description: "Remove the bot's reaction from a message",
          inputSchema: {
            type: "object",
            properties: {
              channel_id: { type: "string" },
              message_id: { type: "string" },
              emoji: { type: "string" },
            },
            required: ["channel_id", "message_id", "emoji"],
          },
        },
        {
          name: "get_user",
          description: "Get user info",
          inputSchema: {
            type: "object",
            properties: {
              user_id: { type: "string" },
            },
            required: ["user_id"],
          },
        },
        {
          name: "list_members",
          description: "List members in a guild",
          inputSchema: {
            type: "object",
            properties: {
              guild_id: { type: "string" },
            },
            required: ["guild_id"],
          },
        },
        {
          name: "send_dm",
          description: "Send a DM to a user",
          inputSchema: {
            type: "object",
            properties: {
              user_id: { type: "string" },
              content: { type: "string" },
            },
            required: ["user_id", "content"],
          },
        },
        {
          name: "start_typing",
          description: "Trigger typing indicator",
          inputSchema: {
            type: "object",
            properties: {
              channel_id: { type: "string" },
            },
            required: ["channel_id"],
          },
        },
        ...(this.isMock ? [{
          name: "mock_post_message",
          description: "Inject a message (mock mode only)",
          inputSchema: {
            type: "object",
            properties: {
              channel_id: { type: "string" },
              author_id: { type: "string" },
              author_name: { type: "string" },
              content: { type: "string" },
            },
            required: ["channel_id", "author_id", "author_name", "content"],
          },
        }] : []),
      ],
    }));

    server.setRequestHandler(CallToolRequestSchema, async (request) => {
      const { name, arguments: args } = request.params;
      if (!args) throw new Error("Arguments are required");

      try {
        switch (name) {
          case "list_guilds": {
            const guilds = await this.discord.listGuilds();
            return { content: [{ type: "text", text: JSON.stringify(guilds, null, 2) }] };
          }
          case "list_channels": {
            const { guild_id } = z.object({ guild_id: z.string().min(1) }).parse(args);
            const channels = await this.discord.listChannels(guild_id);
            return { content: [{ type: "text", text: JSON.stringify(channels, null, 2) }] };
          }
          case "read_messages": {
            const { channel_id, limit = 50, before, after } = z.object({
              channel_id: z.string().min(1),
              limit: z.number().int().min(1).max(100).optional(),
              before: z.string().optional(),
              after: z.string().optional(),
            }).parse(args);
            const messages = await this.discord.readMessages(channel_id, limit, before, after);
            return { content: [{ type: "text", text: JSON.stringify(messages, null, 2) }] };
          }
          case "send_message": {
            const { channel_id, content, reply_to } = z.object({
              channel_id: z.string().min(1),
              content: z.string(),
              reply_to: z.string().optional(),
            }).parse(args);
            const message = await this.discord.sendMessage(channel_id, content, reply_to);
            return { content: [{ type: "text", text: JSON.stringify(message, null, 2) }] };
          }
          case "edit_message": {
            const { channel_id, message_id, content } = z.object({
              channel_id: z.string().min(1),
              message_id: z.string().min(1),
              content: z.string(),
            }).parse(args);
            const message = await this.discord.editMessage(channel_id, message_id, content);
            return { content: [{ type: "text", text: JSON.stringify(message, null, 2) }] };
          }
          case "delete_message": {
            const { channel_id, message_id } = z.object({
              channel_id: z.string().min(1),
              message_id: z.string().min(1),
            }).parse(args);
            await this.discord.deleteMessage(channel_id, message_id);
            return { content: [{ type: "text", text: "Message deleted" }] };
          }
          case "add_reaction": {
            const { channel_id, message_id, emoji } = z.object({
              channel_id: z.string().min(1),
              message_id: z.string().min(1),
              emoji: z.string().min(1),
            }).parse(args);
            await this.discord.addReaction(channel_id, message_id, emoji);
            return { content: [{ type: "text", text: "Reaction added" }] };
          }
          case "remove_reaction": {
            const { channel_id, message_id, emoji } = z.object({
              channel_id: z.string().min(1),
              message_id: z.string().min(1),
              emoji: z.string().min(1),
            }).parse(args);
            await this.discord.removeReaction(channel_id, message_id, emoji);
            return { content: [{ type: "text", text: "Reaction removed" }] };
          }
          case "get_user": {
            const { user_id } = z.object({ user_id: z.string().min(1) }).parse(args);
            const user = await this.discord.getUser(user_id);
            return { content: [{ type: "text", text: JSON.stringify(user, null, 2) }] };
          }
          case "list_members": {
            const { guild_id } = z.object({ guild_id: z.string().min(1) }).parse(args);
            const members = await this.discord.listMembers(guild_id);
            return { content: [{ type: "text", text: JSON.stringify(members, null, 2) }] };
          }
          case "send_dm": {
            const { user_id, content } = z.object({
              user_id: z.string().min(1),
              content: z.string(),
            }).parse(args);
            const message = await this.discord.sendDM(user_id, content);
            return { content: [{ type: "text", text: JSON.stringify(message, null, 2) }] };
          }
          case "start_typing": {
            const { channel_id } = z.object({ channel_id: z.string().min(1) }).parse(args);
            await this.discord.startTyping(channel_id);
            return { content: [{ type: "text", text: "Typing started" }] };
          }
          case "mock_post_message": {
            const { channel_id, author_id, author_name, content } = z.object({
              channel_id: z.string().min(1),
              author_id: z.string().min(1),
              author_name: z.string().min(1),
              content: z.string(),
            }).parse(args);
            if (typeof this.discord.mockPostMessage !== "function") {
              throw new Error("mock_post_message is only available in mock mode");
            }
            const message = await this.discord.mockPostMessage(channel_id, author_id, author_name, content);
            return { content: [{ type: "text", text: JSON.stringify(message, null, 2) }] };
          }
          default:
            throw new Error(`Unknown tool: ${name}`);
        }
      } catch (error) {
        return {
          isError: true,
          content: [{ type: "text", text: errorMessage(error) }],
        };
      }
    });
  }

  // ---------------------------------------------------------------- resources

  /**
   * Discord-style display name for a channel resource (e.g. "#general"), or
   * null when the channel cannot be resolved. Channel resource payloads lead
   * with it so readers (and truncated wake snippets) always know which
   * channel they are looking at without a second lookup.
   */
  private async channelDisplayName(channelId: string): Promise<string | null> {
    try {
      const name = await this.discord.getChannelName(channelId);
      return name ? `#${name}` : null;
    } catch {
      return null;
    }
  }

  private registerResourceHandlers(server: Server, sessionId: string) {
    server.setRequestHandler(ListResourcesRequestSchema, async () => {
      const resources: Array<{ uri: string; name: string; mimeType?: string }> = [
        { uri: "discord://guilds", name: "List of guilds" },
      ];
      // Enumerate concrete channel resources so spec-conformant clients can
      // subscribe to them (resources/subscribe takes concrete URIs, not
      // templates). Channel/message events then reach those subscribers as
      // notifications/resources/updated. Honors the same ALLOWED_* env
      // restrictions the event pipeline applies, so the list never advertises
      // resources whose events would be filtered out.
      try {
        const allowedChannels = parseEnvList(process.env.ALLOWED_CHANNEL_IDS);
        const allowedGuilds = parseEnvList(process.env.ALLOWED_GUILD_IDS);
        const guilds = await this.discord.listGuilds();
        for (const guild of guilds) {
          if (allowedGuilds.length > 0 && !allowedGuilds.includes(guild.id)) continue;
          const channels = await this.discord.listChannels(guild.id);
          for (const channel of channels) {
            if (channel.type !== "0") continue; // text channels only
            if (allowedChannels.length > 0 && !allowedChannels.includes(channel.id)) continue;
            resources.push({
              uri: `discord://channel/${channel.id}/messages`,
              name: `#${channel.name} messages`,
            });
            // Advertise the channel's /latest resource next to /messages:
            // clients that discover resources only via resources/list would
            // otherwise miss it and conclude it does not exist, even though
            // resources/read and the event pipeline honor it. Same allowlist
            // gating applies to both entries.
            resources.push({
              uri: `discord://channel/${channel.id}/latest`,
              name: `#${channel.name} latest message`,
            });
          }
        }
      } catch {
        // Best effort: a listing failure must not break resources/list;
        // the static guilds resource still works.
      }
      return { resources };
    });

    server.setRequestHandler(ListResourceTemplatesRequestSchema, async () => ({
      resourceTemplates: [
        { uriTemplate: "discord://guild/{guild_id}/info", name: "Guild info" },
        { uriTemplate: "discord://guild/{guild_id}/channels", name: "Guild channels" },
        { uriTemplate: "discord://guild/{guild_id}/members", name: "Guild members" },
        { uriTemplate: "discord://channel/{channel_id}/messages", name: "Channel messages" },
        { uriTemplate: "discord://channel/{channel_id}/latest", name: "Channel latest message" },
        { uriTemplate: "discord://channel/{channel_id}/typing", name: "Channel typing" },
        { uriTemplate: "discord://dm/{user_id}/messages", name: "DM messages" },
        { uriTemplate: "discord://message/{channel_id}/{message_id}", name: "Single message" },
      ],
    }));

    server.setRequestHandler(ReadResourceRequestSchema, async (request) => {
      const { uri } = request.params;

      if (uri === "discord://guilds") {
        const guilds = await this.discord.listGuilds();
        return { contents: [{ uri, text: JSON.stringify(guilds, null, 2) }] };
      }

      const guildMatch = uri.match(/^discord:\/\/guild\/([^/]+)\/(info|channels|members)$/);
      if (guildMatch) {
        const [, guildId, type] = guildMatch;
        if (type === "info") {
          const guilds = await this.discord.listGuilds();
          const guild = guilds.find((g) => g.id === guildId);
          if (!guild) throw new Error(`Guild not found: ${guildId}`);
          return { contents: [{ uri, text: JSON.stringify(guild, null, 2) }] };
        }
        if (type === "channels") {
          const channels = await this.discord.listChannels(guildId);
          return { contents: [{ uri, text: JSON.stringify(channels, null, 2) }] };
        }
        const members = await this.discord.listMembers(guildId);
        return { contents: [{ uri, text: JSON.stringify(members, null, 2) }] };
      }

      const channelMatch = uri.match(/^discord:\/\/channel\/([^/]+)\/(messages|latest|typing)$/);
      if (channelMatch) {
        const [, channelId, type] = channelMatch;
        if (type === "messages") {
          const messages = await this.discord.readMessages(channelId, 50);
          const channelName = await this.channelDisplayName(channelId);
          // channelName leads so history reads identify the channel even when
          // only the head of the payload is visible (e.g. wake snippets).
          return {
            contents: [{ uri, text: JSON.stringify({ channelName, messages }, null, 2) }],
          };
        }
        if (type === "latest") {
          const messages = await this.discord.readMessages(channelId, 1);
          const latest = messages[0];
          if (!latest) {
            return { contents: [{ uri, text: JSON.stringify(null, null, 2) }] };
          }
          const channelName = await this.channelDisplayName(channelId);
          // Self-contained single-message payload: channelName, authorName and
          // content come first (in this exact order) so short reads immediately
          // show which channel, from whom, and what was said.
          const payload = {
            channelName,
            authorName: latest.authorName,
            content: latest.content,
            timestamp: latest.timestamp,
            id: latest.id,
            channelId: latest.channelId,
            guildId: latest.guildId,
            authorId: latest.authorId,
            reactions: latest.reactions,
          };
          return { contents: [{ uri, text: JSON.stringify(payload, null, 2) }] };
        }
        const typing = await this.discord.getTypingUsers(channelId);
        return { contents: [{ uri, text: JSON.stringify(typing, null, 2) }] };
      }

      const dmMatch = uri.match(/^discord:\/\/dm\/([^/]+)\/messages$/);
      if (dmMatch) {
        const [, userId] = dmMatch;
        const messages = await this.discord.readMessages(`dm-${userId}`, 50);
        return { contents: [{ uri, text: JSON.stringify(messages, null, 2) }] };
      }

      const msgMatch = uri.match(/^discord:\/\/message\/([^/]+)\/([^/]+)$/);
      if (msgMatch) {
        const [, channelId, messageId] = msgMatch;
        const msg = await this.discord.getMessage(channelId, messageId);
        return { contents: [{ uri, text: JSON.stringify(msg, null, 2) }] };
      }

      throw new Error(`Resource not found: ${uri}`);
    });

    // Subscriptions are per-session; each session gets its own Server instance
    // bound to this sessionId.
    server.setRequestHandler(SubscribeRequestSchema, async (request) => {
      const { uri } = request.params;
      this.registry.subscribe(uri, sessionId);
      return {};
    });

    server.setRequestHandler(UnsubscribeRequestSchema, async (request) => {
      const { uri } = request.params;
      this.registry.unsubscribe(uri, sessionId);
      return {};
    });
  }

  // ---------------------------------------------------------------- transports

  async createStdioServer() {
    const sessionId = randomUUID();
    const server = this.createServer(sessionId);
    const transport = new StdioServerTransport();
    transport.onclose = () => this.cleanupSession(sessionId);
    await server.connect(transport);
  }

  /**
   * Streamable HTTP transport, bound to 127.0.0.1 only.
   * Each MCP session (identified by the Mcp-Session-Id header) gets its own
   * Server + StreamableHTTPServerTransport pair.
   */
  async createHttpServer(port: number) {
    const transports = new Map<string, StreamableHTTPServerTransport>();

    const httpServer = http.createServer((req, res) => {
      this.handleHttpRequest(req, res, transports).catch((error) => {
        console.error(`[HTTP] Request failed: ${errorMessage(error)}`);
        if (!res.headersSent) {
          res.writeHead(500, { "Content-Type": "application/json" });
        }
        res.end(JSON.stringify({
          jsonrpc: "2.0",
          error: { code: -32603, message: "Internal error" },
          id: null,
        }));
      });
    });

    await new Promise<void>((resolve, reject) => {
      httpServer.once("error", reject);
      httpServer.listen(port, "127.0.0.1", resolve);
    });

    console.error(`[HTTP] MCP server listening on http://127.0.0.1:${port}${HTTP_PATH}`);
  }

  private async handleHttpRequest(
    req: IncomingMessage,
    res: ServerResponse,
    transports: Map<string, StreamableHTTPServerTransport>,
  ) {
    const url = new URL(req.url ?? "/", `http://${req.headers.host ?? "127.0.0.1"}`);
    if (url.pathname !== HTTP_PATH) {
      res.writeHead(404, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: `Not found. Use ${HTTP_PATH}` }));
      return;
    }

    const sessionIdHeader = req.headers["mcp-session-id"];
    const sessionId = typeof sessionIdHeader === "string" ? sessionIdHeader : undefined;

    let body: unknown;
    if (req.method === "POST") {
      try {
        body = await readJsonBody(req);
      } catch {
        res.writeHead(400, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "Invalid JSON body" }));
        return;
      }
    }

    // Existing session: route to its transport.
    if (sessionId) {
      const transport = transports.get(sessionId);
      if (!transport) {
        res.writeHead(404, { "Content-Type": "application/json" });
        res.end(JSON.stringify({
          jsonrpc: "2.0",
          error: { code: -32001, message: "Session not found" },
          id: null,
        }));
        return;
      }
      await transport.handleRequest(req, res, body);
      if (req.method === "DELETE") {
        // Session terminated: clean up immediately (idempotent with onclose).
        transports.delete(sessionId);
        this.cleanupSession(sessionId);
      }
      return;
    }

    // New session: only allowed for POST initialize requests.
    if (req.method !== "POST") {
      res.writeHead(405, { Allow: "POST, DELETE" });
      res.end();
      return;
    }

    const newSessionId = randomUUID();
    const server = this.createServer(newSessionId);
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: () => newSessionId,
      onsessioninitialized: (sid) => {
        transports.set(sid, transport);
      },
    });
    transport.onclose = () => {
      transports.delete(newSessionId);
      this.cleanupSession(newSessionId);
    };

    await server.connect(transport);
    await transport.handleRequest(req, res, body);
  }
}

function readJsonBody(req: IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new Error("Request body too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (chunks.length === 0) {
        resolve(undefined);
        return;
      }
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch (error) {
        reject(error);
      }
    });
    req.on("error", reject);
  });
}