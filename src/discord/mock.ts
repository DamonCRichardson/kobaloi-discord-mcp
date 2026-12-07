import { EventEmitter } from 'events';
import {
  DiscordSource,
  DiscordGuild,
  DiscordChannel,
  DiscordMessage,
  DiscordUser,
  DiscordMember,
  DiscordEventPayload,
} from './interface.js';

export class MockDiscordSource extends EventEmitter implements DiscordSource {
  private guilds: DiscordGuild[] = [
    { id: 'guild-1', name: 'Mock Guild 1' },
    { id: 'guild-2', name: 'Mock Guild 2' },
  ];
  private channels: DiscordChannel[] = [
    { id: 'channel-1', guildId: 'guild-1', name: 'general', type: 'text' },
    { id: 'channel-2', guildId: 'guild-1', name: 'random', type: 'text' },
    { id: 'channel-3', guildId: 'guild-2', name: 'bot-commands', type: 'text' },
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
  private typingUsers: Set<string> = new Set();

  async login(): Promise<void> {
    console.log('[MockDiscord] Logged in');
  }

  async logout(): Promise<void> {
    console.log('[MockDiscord] Logged out');
  }

  async listGuilds(): Promise<DiscordGuild[]> {
    return this.guilds;
  }

  async listChannels(guildId: string): Promise<DiscordChannel[]> {
    return this.channels.filter((c) => c.guildId === guildId);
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

  async sendMessage(channelId: string, content: string, replyTo?: string): Promise<DiscordMessage> {
    const message: DiscordMessage = {
      id: `msg-${Date.now()}`,
      channelId,
      guildId: this.channels.find((c) => c.id === channelId)?.guildId,
      authorId: 'bot',
      authorName: 'Bot',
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

  async editMessage(messageId: string, content: string): Promise<DiscordMessage> {
    const msg = this.messages.find((m) => m.id === messageId);
    if (!msg) throw new Error('Message not found');
    msg.content = content;
    msg.timestamp = new Date().toISOString();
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

  async deleteMessage(messageId: string): Promise<void> {
    const index = this.messages.findIndex((m) => m.id === messageId);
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
    const msg = this.messages.find((m) => m.id === messageId);
    if (!msg) throw new Error('Message not found');
    msg.reactions.push({ emoji, count: 1 });
    this.emit('messageReactionAdd', {
      type: 'messageReactionAdd',
      channelId,
      messageId,
      emoji,
    } as DiscordEventPayload);
  }

  async removeReaction(channelId: string, messageId: string, emoji: string): Promise<void> {
    const msg = this.messages.find((m) => m.id === messageId);
    if (!msg) throw new Error('Message not found');
    msg.reactions = msg.reactions.filter((r) => r.emoji !== emoji);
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
    this.emit('typingStart', {
      type: 'typingStart',
      channelId,
    } as DiscordEventPayload);
  }

  async mockPostMessage(channelId: string, authorId: string, authorName: string, content: string): Promise<DiscordMessage> {
    const message: DiscordMessage = {
      id: `msg-mock-${Date.now()}`,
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
}
