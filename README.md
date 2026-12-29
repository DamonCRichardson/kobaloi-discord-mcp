# Discord MCP Server

A Model Context Protocol (MCP) server that integrates with Discord. It allows LLMs to interact with Discord guilds, channels, and messages.

## Features

- **Tools**:
  - `list_guilds`: List all accessible guilds.
  - `list_channels`: List channels in a specific guild.
  - `read_messages`: Read messages from a channel (`before`/`after` are ISO 8601 timestamps; max 100).
  - `send_message`: Send a message to a channel (`reply_to` is the *message ID* to reply to).
  - `edit_message`: Edit a message (requires `channel_id` + `message_id`; bot's own messages only).
  - `delete_message`: Delete a message (requires `channel_id` + `message_id`; bot's own messages only).
  - `add_reaction`: Add a reaction to a message.
  - `remove_reaction`: Remove the bot's reaction from a message.
  - `get_user`: Get user information.
  - `list_members`: List members in a guild.
  - `send_dm`: Send a direct message to a user.
  - `start_typing`: Trigger the typing indicator.
  - `mock_post_message` (Mock mode only): Inject a message for testing.

- **Resources**:
  - `discord://guilds`: List of guilds.
  - `discord://guild/{guild_id}/info`: Guild information.
  - `discord://guild/{guild_id}/channels`: Guild channels.
  - `discord://guild/{guild_id}/members`: Guild members.
  - `discord://channel/{channel_id}/messages`: Channel messages (oldest first) as `{ channelName, messages }`. `channelName` (e.g. `#general`) leads the payload so readers always know which channel they are looking at.
  - `discord://channel/{channel_id}/latest`: The newest message in a channel as a single object led by `channelName`, `authorName`, and `content` (in that order), followed by `timestamp`, `id`, `channelId`, `guildId`, `authorId`, and `reactions`. `null` when the channel has no messages.
  - `discord://channel/{channel_id}/typing`: Users currently typing in a channel.
  - `discord://dm/{user_id}/messages`: Direct messages with a user.
  - `discord://message/{channel_id}/{message_id}`: A single message.

  `resources/list` additionally enumerates the concrete per-channel resources
  `discord://channel/{channel_id}/messages` and `discord://channel/{channel_id}/latest`
  for every allowed text channel (honoring `ALLOWED_GUILD_IDS` /
  `ALLOWED_CHANNEL_IDS`), so clients can discover and subscribe to both without
  reading the template list.

- **Notifications**:
  - Real-time updates for message creation, updates, deletions, reactions, and typing.
  - Message events notify subscribers of both the channel's `messages` and `latest` resources.
  - Custom Discord events via `notifications/discord/event`.

## Prerequisites

- Node.js 20+
- Discord Bot Token (for real mode)

## Installation

1. Clone the repository:
   ```bash
   git clone <repository-url>
   cd kobaloi-discord-mcp
   ```

2. Install dependencies:
   ```bash
   npm install
   ```

3. Set up environment variables:
   Create a `.env` file in the root directory:
   ```env
   DISCORD_TOKEN=your_bot_token_here
   # Optional: restrict the bot to specific guilds / channels / DM users
   # (comma-separated). Empty means "allow everything".
   ALLOWED_GUILD_IDS=
   ALLOWED_CHANNEL_IDS=
   ALLOWED_DM_USERS=
   # Set to 0 to disable the custom notifications/discord/event feed.
   EVENT_PAYLOADS=1
   ```

   > ⚠️ Never commit your `.env` file. If a token is ever exposed, rotate it in
   > the Discord Developer Portal.

4. Build the project:
   ```bash
   npm run build
   ```

## Usage

### Mock Mode (for testing)

To run the server in mock mode without a Discord token:
```bash
npm run start:mock
```

### Real Mode

To run the server with a real Discord bot:
```bash
npm run start
```

### Transports

The server supports:
- **stdio**: Default transport for most MCP clients.
- **Streamable HTTP**: For web-based clients. The server binds to `127.0.0.1` only:
  ```bash
  node dist/index.js --http --port 3333
  # MCP endpoint: http://127.0.0.1:3333/mcp
  ```
  Each client session is isolated (per-session subscriptions) via the
  `Mcp-Session-Id` header.

## Development

### Testing

Run unit and integration tests:
```bash
npm test
```

### Linting

```bash
npm run lint
```

### Smoke Testing

Verify the server is working correctly:
```bash
npm run smoke
```

### Building

```bash
npm run build
```

## Agent Plugins

This repository doubles as an [Agent Plugins](https://agent-plugins.org) 1.1.0
plugin: `plugin.json` and `mcp.json` at the repository root declare the MCP
server, and plugin clients can install it straight from this repository.

Plugin clients only download the repository and run the command from
`mcp.json` — they do not run `npm install` or a build step. That is why
`dist/plugin/server.cjs` is committed: it is a self-contained esbuild bundle
of `src/index.ts` with all runtime dependencies inlined, so `node
dist/plugin/server.cjs` starts the server from the downloaded files alone.
The bundle is an artifact, not a second codebase: after changing server code,
run `npm run build:plugin` and commit the regenerated bundle (CI fails if the
committed bundle is stale, and `npm run smoke:plugin` exercises the bundle
over a real MCP handshake).

Configuration is read from the environment the plugin client provides:
`DISCORD_TOKEN` (required), plus the optional `ALLOWED_GUILD_IDS`,
`ALLOWED_CHANNEL_IDS`, `ALLOWED_DM_USERS`, and `EVENT_PAYLOADS` settings
described above. No credentials or secrets belong in `mcp.json`, `plugin.json`,
or any other committed file. The client must have Node.js 20+ on its `PATH`.

The standalone workflow above (`npm install`, `npm run build`, `npm start`)
is unchanged and remains the way to run the server from a development clone.
