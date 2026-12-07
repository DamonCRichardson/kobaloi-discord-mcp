# Discord MCP Server

A Model Context Protocol (MCP) server that integrates with Discord. It allows LLMs to interact with Discord guilds, channels, and messages.

## Features

- **Tools**:
  - `list_guilds`: List all accessible guilds.
  - `list_channels`: List channels in a specific guild.
  - `read_messages`: Read messages from a channel.
  - `send_message`: Send a message to a channel.
  - `edit_message`: Edit a message.
  - `delete_message`: Delete a message.
  - `add_reaction`: Add a reaction to a message.
  - `remove_reaction`: Remove a reaction from a message.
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
  - `discord://channel/{channel_id}/messages`: Channel messages.
  - `discord://channel/{channel_id}/latest`: Latest message in a channel.
  - `discord://channel/{channel_id}/typing`: Channel typing status.
  - `discord://dm/{user_id}/messages`: Direct messages with a user.
  - `discord://message/{channel_id}/{message_id}`: A single message.

- **Notifications**:
  - Real-time updates for message creation, updates, deletions, reactions, and typing.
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
   ```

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
- **Streamable HTTP**: For web-based clients.

## Development

### Testing

Run unit and integration tests:
```bash
npm test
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
