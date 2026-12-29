---
name: respond-to-discord-events
description: Reply on Discord whenever a Discord event arrives from the kobaloi-discord MCP server. Use it for any notifications/discord/event notification (messageCreate, messageUpdate, messageDelete, messageReactionAdd, messageReactionRemove, typingStart, or guild/member/channel events), any notifications/resources/updated notification for a discord:// resource, or a request to answer or reply to a Discord message. Covers finding the channel and message behind the event, posting the reply with send_message so it actually reaches Discord, mentioning the sender, splitting posts over 2,000 characters, Discord Markdown, and reporting success only after the send succeeded.
---

# Responding to Discord Events

The kobaloi-discord MCP server forwards live Discord activity as MCP
notifications. When one arrives, the conversation is happening **on Discord** —
your reply must be posted to Discord too, using the server's `send_message`
tool. Answering only in your own chat (or only telling the user who woke you)
does not reach Discord.

## 1. Recognize the event

Discord activity reaches you in two ways:

- **`notifications/discord/event`** — a custom notification carrying the event
  payload (field names are snake_case):

  | field | meaning |
  | --- | --- |
  | `type` | event type (see below) |
  | `guild_id` | guild the event happened in (absent for DMs) |
  | `channel_id` | channel the event happened in |
  | `message_id` | message the event is about (message events) |
  | `author_id` / `author_name` | who sent the message / triggered the event |
  | `emoji` | reaction emoji (reaction events) |
  | `content` | message text (messageCreate / messageUpdate) |
  | `timestamp` | ISO 8601 time |

  `type` values: `messageCreate`, `messageUpdate`, `messageDelete`,
  `messageReactionAdd`, `messageReactionRemove`, `typingStart`,
  `guildMemberAdd`, `guildMemberRemove`, `guildMemberUpdate`, `channelCreate`,
  `channelDelete`, `channelUpdate`, `guildUpdate`, `guildCreate`,
  `guildDelete`.

- **`notifications/resources/updated`** — a resource you subscribed to changed.
  The URI in the notification says what and where (e.g.
  `discord://channel/{channel_id}/messages`). No event payload is attached, so
  read the resource to see the new state.

If no `notifications/discord/event` ever arrives, the client may not be
subscribed to the event feed, or the server was started with
`EVENT_PAYLOADS=0`; fall back to `notifications/resources/updated` plus
resource reads.

## 2. Find the channel and message

- `messageCreate` / `messageUpdate` payloads already contain `channel_id`,
  `message_id`, and (for `messageCreate`) `author_id`, `author_name`,
  `content` — that is where the event came from and who sent it. `messageUpdate`
  does not include the author; read `discord://message/{channel_id}/{message_id}`
  if you need to know who edited what.
- `messageReactionAdd` / `messageReactionRemove` include `channel_id`,
  `message_id`, the reacting user (`author_id` / `author_name`), and `emoji`.
- For `notifications/resources/updated`, read the resource named in the URI:
  - `discord://channel/{channel_id}/latest` — the newest message in the channel
    (`channelName`, `authorName`, `content`, `id`, `authorId`, ...).
  - `discord://channel/{channel_id}/messages` — history, oldest first.
  - `discord://message/{channel_id}/{message_id}` — one message.
- Surrounding context before answering: `read_messages` (`channel_id`,
  `limit` up to 100, optional `before` / `after` ISO 8601 timestamps).
- Channel names: `list_channels` or `discord://guild/{guild_id}/channels`.
  People: `get_user`, `list_members`.

## 3. Reply on Discord

Post with `send_message`:

- `channel_id` — from the event or resource. DM events carry a DM channel id
  and `send_message` works there; to open a DM yourself, use `send_dm`
  (`user_id`, `content`).
- `content` — your reply.
- `reply_to` — the event's `message_id`, so the reply is threaded under the
  person's message.

Address the person who sent the message: begin with a mention of their user id,
`<@AUTHOR_ID>` (e.g. `<@1489000000000000000>`), using `author_id` from the
event; fall back to their `author_name` if no id is available.

Not every event needs a Discord reply (`typingStart`, member joins, channel or
guild updates). Reply when someone is talking to or at the bot, or when the
user asked you to answer something.

## 4. Keep every message under 2,000 characters

Discord rejects longer messages. Count the characters of each message before
sending. If a reply exceeds 2,000 characters, split it into consecutive
messages of at most 2,000 characters each and send them **in order, one at a
time** — send the next only after the previous one succeeded; parallel sends
can arrive out of order. Split at paragraph or list boundaries, never inside a
code fence or a link, and mark continuations when helpful (e.g. "(2/3)").

## 5. Use Discord Markdown

- `**bold**`, `*italic*`, `__underline__`, `~~strikethrough~~`
- `` `inline code` `` and fenced code blocks (```lang ... ```)
- `> blockquote`
- `-` unordered lists, `1.` ordered lists
- `[label](https://example.com)` links
- Mentions: `<@USER_ID>` for users, `<#CHANNEL_ID>` for channels
- Unicode emoji directly; custom emoji as `<:name:id>`

Discord does not render tables, task lists, or footnotes — avoid them.

## 6. Only say a message was posted after the send succeeded

`send_message` returns the posted message as JSON on success, and
`isError: true` with an error text on failure. Check the result of every call:

- Every send succeeded → you may tell the user the reply was posted, and where.
- A send failed → retry once; if it fails again, report the failure plainly.
- A split post was only partially delivered → say exactly which parts were
  posted.

Never claim a message was "posted", "sent", or "replied" unless the tool
confirmed it.

## Example

Event payload received:

```json
{
  "type": "messageCreate",
  "guild_id": "1489000000000000001",
  "channel_id": "1489000000000000002",
  "message_id": "1489000000000000003",
  "author_id": "1489000000000000004",
  "author_name": "damon",
  "content": "how do I run the bot in mock mode?"
}
```

1. Optional context: `read_messages(channel_id="1489000000000000002", limit=20)`.
2. `send_message(channel_id="1489000000000000002", reply_to="1489000000000000003", content="<@1489000000000000004> Run \`npm run start:mock\` ...")`.
3. The tool returned the message JSON → tell the user: "Replied to damon in that channel." If it had returned an error, report the failure instead.

## Tools and resources at a glance

Tools: `list_guilds`, `list_channels`, `read_messages`, `send_message`,
`edit_message`, `delete_message` (bot's own messages only), `add_reaction`,
`remove_reaction`, `get_user`, `list_members`, `send_dm`, `start_typing`, and
`mock_post_message` (mock mode only, for testing).

Resources: `discord://guilds`, `discord://guild/{guild_id}/info`,
`discord://guild/{guild_id}/channels`, `discord://guild/{guild_id}/members`,
`discord://channel/{channel_id}/messages`, `discord://channel/{channel_id}/latest`,
`discord://channel/{channel_id}/typing`, `discord://dm/{user_id}/messages`,
`discord://message/{channel_id}/{message_id}`.