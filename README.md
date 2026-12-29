# Kobaloi Discord

A Discord integration for AI agents, packaged as an [Agent Plugins](https://agent-plugins.org) 1.1.0 plugin. It connects a Discord bot to your agent as an MCP server, so the agent can read channels, send and manage messages, react, list members, and respond to live Discord events.

## What's in the plugin

- **MCP server** — declared in `mcp.json` as `kobaloi-discord`, a stdio server built on `@modelcontextprotocol/sdk` and `discord.js`. It provides:
  - **Tools** for Discord actions (see [Tools](#tools)).
  - **Resources** (`discord://…` URIs) for guilds, channels, messages, members, and DMs, updated live via `notifications/resources/updated`.
  - **Event notifications** — a custom `notifications/discord/event` feed carrying message, reaction, typing, member, and channel/guild events (disable with `EVENT_PAYLOADS=0`).
- **Skill** — `skills/respond-to-discord-events/` teaches the agent what to do when a Discord event arrives: find the channel and message behind the event, post the reply with `send_message` so it actually reaches Discord, mention the sender, split replies over 2,000 characters, and only report success after the send succeeded.
- **Bundled server** — `dist/plugin/server.cjs` is a self-contained esbuild bundle of `src/index.ts` with all runtime dependencies inlined. This is what plugin clients run; no `npm install` or build step happens on the client.

`plugin.json` is the Agent Plugins manifest, `mcp.json` declares the MCP server, and `src/` holds the TypeScript source.

## Install in an Agent Plugins client

1. Use a client that supports Agent Plugins 1.1.0, with Node.js 20+ available to it as `node` (the server is launched with the bare `node` command).
2. Install the plugin from this repository in your client — point the client's plugin installer at the repository (Git URL or a local checkout), following your client's install flow.
3. Set `DISCORD_TOKEN` in your client's environment configuration for the plugin (see [Environment settings](#environment-settings)).
4. Have a Discord bot ready and invited to your server (see [Discord bot setup](#discord-bot-setup)).

The client then downloads the plugin root, validates `plugin.json`, discovers the skill under `skills/` and the MCP server in `mcp.json`, and launches:

```text
node ${PLUGIN_ROOT}/dist/plugin/server.cjs
```

with `${PLUGIN_ROOT}` expanded to the plugin's install directory. Per the Agent Plugins specification, the client also provides `PLUGIN_ROOT` and `PLUGIN_DATA` in the server's environment. The committed bundle is what runs, so the client never builds or installs anything.

## Environment settings

The server reads its configuration from the environment the client provides to the server process. `mcp.json` deliberately contains no `env` entries, and no committed file may hold credentials — configure these where your client configures the environment for a plugin's MCP server.

| Variable | Required | Meaning |
| --- | --- | --- |
| `DISCORD_TOKEN` | yes (real mode) | Your Discord bot token. The server fails to start without it. |
| `ALLOWED_GUILD_IDS` | no | Comma-separated guild IDs the bot may use. Empty/unset = all guilds. |
| `ALLOWED_CHANNEL_IDS` | no | Comma-separated channel IDs. Empty/unset = all channels. |
| `ALLOWED_DM_USERS` | no | Comma-separated user IDs that may be DM'd and whose DM events are forwarded. Empty/unset = anyone. |
| `EVENT_PAYLOADS` | no | Set to `0` to disable the custom `notifications/discord/event` feed. Default: enabled. |

The allowlists restrict both what the tools act on and which events and resources are exposed. Placeholder example (never commit real tokens or IDs):

```text
DISCORD_TOKEN=<your bot token>
ALLOWED_GUILD_IDS=
ALLOWED_CHANNEL_IDS=
ALLOWED_DM_USERS=
EVENT_PAYLOADS=1
```

> ⚠️ If a token is ever exposed, reset it in the Discord Developer Portal.

## Discord bot setup

The server logs in as a regular Discord bot, so you need an application with a bot:

1. In the [Discord Developer Portal](https://discord.com/developers/applications), create an application, open its **Bot** tab, and copy the bot token. This is the `DISCORD_TOKEN` value.
2. On the same **Bot** tab, enable the privileged intents the server requests:
   - **Message Content Intent** — needed to read message contents (`read_messages`, message resources, event payloads).
   - **Server Members Intent** — needed for `list_members` and member events.

   Public bots must pass Discord's verification to use these. The server also uses the Guilds, GuildMessages, DirectMessages, and GuildMessageReactions intents, which are not privileged.
3. Invite the bot: **OAuth2 → URL Generator**, scope `bot`, then select the permissions the tools need:
   - **View Channels** and **Read Message History** — `list_channels`, `read_messages`, and the channel/message resources.
   - **Send Messages** — `send_message`, `send_dm`, `start_typing`.
   - **Add Reactions** — `add_reaction`.

   Open the generated URL and add the bot to your server.

Notes:

- `edit_message` and `delete_message` only ever operate on messages the bot itself sent (the server refuses other authors), so **Manage Messages** is not required.
- `remove_reaction` only removes the bot's own reaction, which needs no extra permission.
- `send_dm` works for users the bot can open a DM with (for example, users who share a server with it).
- If you set the `ALLOWED_*` variables, use the real guild, channel, and user IDs for the places you want the bot to work.

## Tools

Taken from the tool list in `src/mcp/server.ts`:

| Tool | Description |
| --- | --- |
| `list_guilds` | List all guilds the bot can see |
| `list_channels` | List channels in a guild |
| `read_messages` | Read messages from a channel, oldest first (max 100; optional `before`/`after` ISO 8601 timestamps) |
| `send_message` | Send a message to a channel (`reply_to` is the message ID to reply to) |
| `edit_message` | Edit a message (bot's own messages only) |
| `delete_message` | Delete a message (bot's own messages only) |
| `add_reaction` | Add a reaction to a message (Unicode emoji or custom emoji name/id) |
| `remove_reaction` | Remove the bot's reaction from a message |
| `get_user` | Get user info |
| `list_members` | List members in a guild |
| `send_dm` | Send a DM to a user |
| `start_typing` | Trigger the typing indicator |
| `mock_post_message` | Mock mode only: inject a message for testing |

## Resources and notifications

- Resources: `discord://guilds`, `discord://guild/{guild_id}/info`, `discord://guild/{guild_id}/channels`, `discord://guild/{guild_id}/members`, `discord://channel/{channel_id}/messages`, `discord://channel/{channel_id}/latest`, `discord://channel/{channel_id}/typing`, `discord://dm/{user_id}/messages`, and `discord://message/{channel_id}/{message_id}`.
- `resources/list` additionally enumerates the concrete `messages` and `latest` resources of every allowed text channel, so clients can subscribe without reading the template list.
- Subscribed resources send `notifications/resources/updated` when their contents change. The custom `notifications/discord/event` feed carries the event payload itself (`type`, `guild_id`, `channel_id`, `message_id`, `author_id`, `author_name`, `emoji`, `content`, `timestamp`).

## Standalone server and development

The npm workflow is unchanged and remains the way to run the server from a development clone.

### Standalone server

1. `npm install`
2. Copy `.env.example` to `.env` and set `DISCORD_TOKEN` (the `.env` file is gitignored; never commit it).
3. `npm run build`
4. `npm start` for real mode, or `npm run start:mock` for mock mode — no token needed, and it adds the `mock_post_message` tool.

Streamable HTTP transport (binds to `127.0.0.1` only; each client session is isolated via the `Mcp-Session-Id` header):

```bash
node dist/index.js --http --port 3333
# MCP endpoint: http://127.0.0.1:3333/mcp
```

### Rebuilding the plugin bundle

Plugin clients run the committed `dist/plugin/server.cjs`, not the TypeScript source. After changing server code:

1. `npm run build:plugin` — regenerates the self-contained bundle (esbuild, CommonJS output, everything inlined except the optional `bufferutil`/`utf-8-validate` natives).
2. Commit the regenerated bundle. CI fails if the committed bundle is stale.
3. `npm run smoke:plugin` — exercises the bundle over a real MCP handshake (mock mode).

### Checks

```bash
npm run lint
npm test
npm run smoke
npm run smoke:plugin
```