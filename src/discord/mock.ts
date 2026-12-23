import { EventEmitter } from 'events';
import {
  DiscordSource,
  DiscordGuild,
  DiscordChannel,
  DiscordMessage,
  DiscordUser,
  DiscordMember,
  DiscordTypingUser,
  DiscordEventPayload,
} from './interface.js';

const TYPING_TTL_MS = 10_000;

export class MockDiscordSource extends EventEmitter implements DiscordSource {
  private guilds: DiscordGuild[] = [
    { id: 'guild-1', name: 'Mock Guild 1' },
    { id: 'guild-2', name: 'Mock Guild 2' },
  ];
  private channels: DiscordChannel[] = [
    // Channel type uses Discord's numeric encoding as a string ("0" = text),
    // matching what RealDiscordSource.listChannels returns.
    { id: 'channel-1', guildId: 'guild-1', name: 'general', type: '0' },
    { id: 'channel-2', guildId: 'guild-1', name: 'random', type: '0' },
    { id: 'channel-3', guildId: 'guild-2', name: 'bot-commands', type: '0' },
    { id: 'channel-4', guildId: 'guild-2', name: 'voice-lounge', type: '2' },
  ];
  private messages: DiscordMessage[] = [
    {
      id: 'msg-1',
      channelId: 'channel-1',
      guildId: 'guild-1',
      authorId: 'user-1',
      authorName: 'Alice',
      content: 'Hello from Mock!',
      timestamp: new Date().toISOString(),
      reactions: [],
    },
  ];
  private users: Record<string, DiscordUser> = {
    'user-1': { id: 'user-1', username: 'alice', displayName: 'Alice' },
    'user-2': { id: 'user-2', username: 'bob', displayName: 'Bob' },
  };
  private members: Record<string, DiscordMember[]> = {
    'guild-1': [
      { id: 'user-1', guildId: 'guild-1', username: 'alice', displayName: 'Alice' },
      { id: 'user-2', guildId: 'guild-1', username: 'bob', displayName: 'Bob' },
    ],
    'guild-2': [],
  };
  /** channelId -> (userId -> expiry timestamp) */
  private typingUsers = new Map<string, Map<string, { username?: string; expires: number }>>();
  private nextMessageId = 2;

  // NOTE: never write to stdout here — in stdio mode stdout is the JSON-RPC channel.
  async login(): Promise<void> {
    console.error('[MockDiscord] Logged in');
  }

  async logout(): Promise<void> {
    console.error('[MockDiscord] Logged out');
  }

  async listGuilds(): Promise<DiscordGuild[]> {
    return this.guilds;
  }

  async listChannels(guildId: string): Promise<DiscordChannel[]> {
    return this.channels.filter((c) => c.guildId === guildId);
  }

  async getChannelName(channelId: string): Promise<string | undefined> {
    return this.channels.find((c) => c.id === channelId)?.name;
  }

  async readMessages(channelId: string, limit: number, before?: string, after?: string): Promise<DiscordMessage[]> {
    let filtered = this.messages.filter((m) => m.channelId === channelId);
    if (before) {
      filtered = filtered.filter((m) => m.timestamp < before);
    }
    if (after) {
      filtered = filtered.filter((m) => m.timestamp > after);
    }
    return filtered.slice(-limit);
  }

  async getMessage(channelId: string, messageId: string): Promise<DiscordMessage> {
    const msg = this.messages.find((m) => m.channelId === channelId && m.id === messageId);
    if (!msg) throw new Error('Message not found');
    return msg;
  }

  async sendMessage(channelId: string, content: string, replyToMessageId?: string): Promise<DiscordMessage> {
    const message: DiscordMessage = {
      id: this.newMessageId(),
      channelId,
      guildId: this.channels.find((c) => c.id === channelId)?.guildId,
      authorId: 'bot',
      authorName: 'Bot',
      content: replyToMessageId ? `[reply to ${replyToMessageId}] ${content}` : content,
      timestamp: new Date().toISOString(),
      reactions: [],
    };
    this.messages.push(message);
    // The real source filters out the bot's own messages from events; do the
    // same here so downstream consumers see consistent behavior.
    return message;
  }

  async editMessage(channelId: string, messageId: string, content: string): Promise<DiscordMessage> {
    const msg = this.messages.find((m) => m.id === messageId && m.channelId === channelId);
    if (!msg) throw new Error('Message not found');
    msg.content = content;
    this.emit('messageUpdate', {
      type: 'messageUpdate',
      channelId: msg.channelId,
      guildId: msg.guildId,
      messageId: msg.id,
      content: msg.content,
      timestamp: msg.timestamp,
    } as DiscordEventPayload);
    return msg;
  }

  async deleteMessage(channelId: string, messageId: string): Promise<void> {
    const index = this.messages.findIndex((m) => m.id === messageId && m.channelId === channelId);
    if (index === -1) throw new Error('Message not found');
    const [msg] = this.messages.splice(index, 1);
    this.emit('messageDelete', {
      type: 'messageDelete',
      channelId: msg.channelId,
      guildId: msg.guildId,
      messageId: msg.id,
    } as DiscordEventPayload);
  }

  async addReaction(channelId: string, messageId: string, emoji: string): Promise<void> {
    const msg = this.messages.find((m) => m.id === messageId && m.channelId === channelId);
    if (!msg) throw new Error('Message not found');
    const existing = msg.reactions.find((r) => r.emoji === emoji);
    if (existing) {
      existing.count += 1;
    } else {
      msg.reactions.push({ emoji, count: 1 });
    }
    this.emit('messageReactionAdd', {
      type: 'messageReactionAdd',
      channelId,
      messageId,
      emoji,
    } as DiscordEventPayload);
  }

  async removeReaction(channelId: string, messageId: string, emoji: string): Promise<void> {
    const msg = this.messages.find((m) => m.id === messageId && m.channelId === channelId);
    if (!msg) throw new Error('Message not found');
    const existing = msg.reactions.find((r) => r.emoji === emoji);
    if (!existing) throw new Error('Reaction not found on message');
    existing.count -= 1;
    if (existing.count <= 0) {
      msg.reactions = msg.reactions.filter((r) => r.emoji !== emoji);
    }
    this.emit('messageReactionRemove', {
      type: 'messageReactionRemove',
      channelId,
      messageId,
      emoji,
    } as DiscordEventPayload);
  }

  async getUser(userId: string): Promise<DiscordUser> {
    const user = this.users[userId];
    if (!user) throw new Error('User not found');
    return user;
  }

  async listMembers(guildId: string): Promise<DiscordMember[]> {
    return this.members[guildId] || [];
  }

  async sendDM(userId: string, content: string): Promise<DiscordMessage> {
    // In mock, DM is just a message in a special channel
    const channelId = `dm-${userId}`;
    return this.sendMessage(channelId, content);
  }

  async startTyping(channelId: string): Promise<void> {
    const now = Date.now();
    let users = this.typingUsers.get(channelId);
    if (!users) {
      users = new Map();
      this.typingUsers.set(channelId, users);
    }
    users.set('bot', { username: 'Bot', expires: now + TYPING_TTL_MS });
    this.emit('typingStart', {
      type: 'typingStart',
      channelId,
      userId: 'bot',
      userName: 'Bot',
    } as DiscordEventPayload);
  }

  async getTypingUsers(channelId: string): Promise<DiscordTypingUser[]> {
    const now = Date.now();
    const users = this.typingUsers.get(channelId);
    if (!users) return [];
    for (const [userId, entry] of users) {
      if (entry.expires < now) users.delete(userId);
    }
    return Array.from(users.entries()).map(([userId, entry]) => ({
      userId,
      username: entry.username,
    }));
  }

  async mockPostMessage(channelId: string, authorId: string, authorName: string, content: string): Promise<DiscordMessage> {
    const message: DiscordMessage = {
      id: this.newMessageId(),
      channelId,
      guildId: this.channels.find((c) => c.id === channelId)?.guildId,
      authorId,
      authorName,
      content,
      timestamp: new Date().toISOString(),
      reactions: [],
    };
    this.messages.push(message);
    this.emit('messageCreate', {
      type: 'messageCreate',
      channelId,
      guildId: message.guildId,
      messageId: message.id,
      userId: message.authorId,
      userName: message.authorName,
      content: message.content,
      timestamp: message.timestamp,
    } as DiscordEventPayload);
    return message;
  }

  private newMessageId(): string {
    return `msg-${this.nextMessageId++}`;
  }
}