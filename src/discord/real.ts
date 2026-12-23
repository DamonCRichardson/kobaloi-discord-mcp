import {
  Client,
  GatewayIntentBits,
  Message,
  MessageCreateOptions,
  TextChannel,
} from 'discord.js';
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
import { errorMessage } from '../utils.js';

/** How long a typing indicator is considered active (Discord indicators last ~10s max). */
const TYPING_TTL_MS = 10_000;

export class RealDiscordSource extends EventEmitter implements DiscordSource {
  private client: Client;
  private token: string;
  private allowedGuildIds: string[];
  private allowedChannelIds: string[];
  private allowedDmUserIds: string[];
  /** channelId -> (userId -> expiry timestamp) */
  private typingUsers = new Map<string, Map<string, { username?: string; expires: number }>>();

  constructor() {
    super();
    const token = process.env.DISCORD_TOKEN || '';
    this.token = token.trim();
    this.allowedGuildIds = this.parseList(process.env.ALLOWED_GUILD_IDS);
    this.allowedChannelIds = this.parseList(process.env.ALLOWED_CHANNEL_IDS);
    this.allowedDmUserIds = this.parseList(process.env.ALLOWED_DM_USERS);

    this.client = new Client({
      intents: [
        GatewayIntentBits.Guilds,
        GatewayIntentBits.GuildMessages,
        GatewayIntentBits.MessageContent,
        GatewayIntentBits.DirectMessages,
        GatewayIntentBits.GuildMessageReactions,
        GatewayIntentBits.GuildMembers,
      ],
    });

    this.setupEventListeners();
  }

  private parseList(value?: string): string[] {
    return value ? value.split(',').map((s) => s.trim()).filter(Boolean) : [];
  }

  /** Empty allowlist means "allow everything". */
  private isGuildAllowed(guildId: string): boolean {
    return this.allowedGuildIds.length === 0 || this.allowedGuildIds.includes(guildId);
  }

  private isChannelAllowed(channelId: string): boolean {
    return this.allowedChannelIds.length === 0 || this.allowedChannelIds.includes(channelId);
  }

  /**
   * DM allowlist: empty means "allow DMs with anyone". When set, only these
   * user ids may be DM'd (sendDM) and only their DM events are forwarded.
   */
  private isDmUserAllowed(userId: string): boolean {
    return this.allowedDmUserIds.length === 0 || this.allowedDmUserIds.includes(userId);
  }

  /** Channel events may deliver DM channels, which have no guildId. */
  private guildIdOf(channel: unknown): string | null {
    if (channel && typeof channel === 'object' && 'guildId' in channel) {
      const guildId = (channel as { guildId: string | null }).guildId;
      return guildId ?? null;
    }
    return null;
  }

  private setupEventListeners() {
    this.client.on('messageCreate', (message) => {
      if (message.author.bot) return;
      if (message.guildId) {
        if (!this.isGuildAllowed(message.guildId)) return;
      } else if (!this.isDmUserAllowed(message.author.id)) {
        return;
      }
      if (!this.isChannelAllowed(message.channelId)) return;
      this.emit('messageCreate', {
        type: 'messageCreate',
        channelId: message.channelId,
        guildId: message.guildId ?? undefined,
        messageId: message.id,
        userId: message.author.id,
        userName: message.author.username,
        content: message.content,
        timestamp: message.createdAt.toISOString(),
      } as DiscordEventPayload);
    });

    this.client.on('messageUpdate', (_oldMessage, newMessage) => {
      if (newMessage.partial || !newMessage.author || newMessage.author.bot) return;
      if (newMessage.guildId) {
        if (!this.isGuildAllowed(newMessage.guildId)) return;
      } else if (!this.isDmUserAllowed(newMessage.author.id)) {
        return;
      }
      if (!this.isChannelAllowed(newMessage.channelId)) return;
      this.emit('messageUpdate', {
        type: 'messageUpdate',
        channelId: newMessage.channelId,
        guildId: newMessage.guildId ?? undefined,
        messageId: newMessage.id,
        content: newMessage.content,
        timestamp: (newMessage.editedAt ?? newMessage.createdAt).toISOString(),
      } as DiscordEventPayload);
    });

    this.client.on('messageDelete', (message) => {
      if (message.partial || !message.author || message.author.bot) return;
      if (message.guildId) {
        if (!this.isGuildAllowed(message.guildId)) return;
      } else if (!this.isDmUserAllowed(message.author.id)) {
        return;
      }
      if (!this.isChannelAllowed(message.channelId)) return;
      this.emit('messageDelete', {
        type: 'messageDelete',
        channelId: message.channelId,
        guildId: message.guildId ?? undefined,
        messageId: message.id,
      } as DiscordEventPayload);
    });

    this.client.on('messageDeleteBulk', (messages) => {
      for (const message of messages.values()) {
        if (message.partial || !message.author || message.author.bot) continue;
        if (message.guildId && !this.isGuildAllowed(message.guildId)) continue;
        this.emit('messageDelete', {
          type: 'messageDelete',
          channelId: message.channelId,
          guildId: message.guildId ?? undefined,
          messageId: message.id,
        } as DiscordEventPayload);
      }
    });

    // discord.js v14 provides the reacting user directly as the second argument.
    this.client.on('messageReactionAdd', (reaction, user) => {
      const message = reaction.message;
      if (message.partial || !message.author || message.author.bot) return;
      if (user.bot) return;
      if (message.guildId) {
        if (!this.isGuildAllowed(message.guildId)) return;
      } else if (!this.isDmUserAllowed(user.id)) {
        return;
      }
      this.emit('messageReactionAdd', {
        type: 'messageReactionAdd',
        channelId: message.channelId,
        guildId: message.guildId ?? undefined,
        messageId: message.id,
        userId: user.id,
        userName: user.username,
        emoji: reaction.emoji.name ?? reaction.emoji.id ?? undefined,
      } as DiscordEventPayload);
    });

    this.client.on('messageReactionRemove', (reaction, user) => {
      const message = reaction.message;
      if (message.partial || !message.author || message.author.bot) return;
      if (user.bot) return;
      if (message.guildId) {
        if (!this.isGuildAllowed(message.guildId)) return;
      } else if (!this.isDmUserAllowed(user.id)) {
        return;
      }
      this.emit('messageReactionRemove', {
        type: 'messageReactionRemove',
        channelId: message.channelId,
        guildId: message.guildId ?? undefined,
        messageId: message.id,
        userId: user.id,
        userName: user.username,
        emoji: reaction.emoji.name ?? reaction.emoji.id ?? undefined,
      } as DiscordEventPayload);
    });

    // Client-level typing event (discord.js >= 14.x): typing.channel / typing.user.
    this.client.on('typingStart', (typing) => {
      const channel = typing.channel;
      if (!this.isChannelAllowed(channel.id)) return;
      const guildId = typing.guild?.id;
      if (guildId) {
        if (!this.isGuildAllowed(guildId)) return;
      } else if (!this.isDmUserAllowed(typing.user.id)) {
        return;
      }

      const now = Date.now();
      let users = this.typingUsers.get(channel.id);
      if (!users) {
        users = new Map();
        this.typingUsers.set(channel.id, users);
      }
      users.set(typing.user.id, { username: typing.user.username ?? undefined, expires: now + TYPING_TTL_MS });

      this.emit('typingStart', {
        type: 'typingStart',
        channelId: channel.id,
        guildId,
        userId: typing.user.id,
        userName: typing.user.username ?? undefined,
      } as DiscordEventPayload);
    });

    this.client.on('channelCreate', (channel) => {
      const guildId = this.guildIdOf(channel);
      if (guildId && !this.isGuildAllowed(guildId)) return;
      this.emit('channelCreate', {
        type: 'channelCreate',
        guildId: guildId ?? undefined,
        channelId: channel.id,
      } as DiscordEventPayload);
    });

    this.client.on('channelDelete', (channel) => {
      const guildId = this.guildIdOf(channel);
      if (guildId && !this.isGuildAllowed(guildId)) return;
      this.emit('channelDelete', {
        type: 'channelDelete',
        guildId: guildId ?? undefined,
        channelId: channel.id,
      } as DiscordEventPayload);
    });

    this.client.on('channelUpdate', (_oldChannel, newChannel) => {
      const guildId = this.guildIdOf(newChannel);
      if (guildId && !this.isGuildAllowed(guildId)) return;
      this.emit('channelUpdate', {
        type: 'channelUpdate',
        guildId: guildId ?? undefined,
        channelId: newChannel.id,
      } as DiscordEventPayload);
    });

    this.client.on('guildMemberAdd', (member) => {
      if (!this.isGuildAllowed(member.guild.id)) return;
      this.emit('guildMemberAdd', {
        type: 'guildMemberAdd',
        guildId: member.guild.id,
        userId: member.id,
        userName: member.user.username,
      } as DiscordEventPayload);
    });

    this.client.on('guildMemberRemove', (member) => {
      if (!this.isGuildAllowed(member.guild.id)) return;
      this.emit('guildMemberRemove', {
        type: 'guildMemberRemove',
        guildId: member.guild.id,
        userId: member.id,
      } as DiscordEventPayload);
    });

    this.client.on('guildMemberUpdate', (_oldMember, newMember) => {
      if (!this.isGuildAllowed(newMember.guild.id)) return;
      this.emit('guildMemberUpdate', {
        type: 'guildMemberUpdate',
        guildId: newMember.guild.id,
        userId: newMember.id,
      } as DiscordEventPayload);
    });

    this.client.on('guildUpdate', (_oldGuild, newGuild) => {
      if (!this.isGuildAllowed(newGuild.id)) return;
      this.emit('guildUpdate', {
        type: 'guildUpdate',
        guildId: newGuild.id,
      } as DiscordEventPayload);
    });

    this.client.on('guildCreate', (guild) => {
      if (!this.isGuildAllowed(guild.id)) return;
      this.emit('guildCreate', {
        type: 'guildCreate',
        guildId: guild.id,
      } as DiscordEventPayload);
    });

    this.client.on('guildDelete', (guild) => {
      this.emit('guildDelete', {
        type: 'guildDelete',
        guildId: guild.id,
      } as DiscordEventPayload);
    });
  }

  async login(): Promise<void> {
    if (!this.token) {
      throw new Error('DISCORD_TOKEN is not set');
    }
    try {
      await this.client.login(this.token);
    } catch (error) {
      console.error(`[RealDiscord] Login failed: ${errorMessage(error)}`);
      throw error;
    }
  }

  async logout(): Promise<void> {
    await this.client.destroy();
  }

  /**
   * Resolve a channel by id (cache first, then REST fetch) and enforce
   * channel/guild allowlists. Also works for DM channels.
   */
  private async resolveChannel(channelId: string): Promise<TextChannel> {
    let channel = this.client.channels.cache.get(channelId);
    if (!channel) {
      try {
        channel = (await this.client.channels.fetch(channelId)) ?? undefined;
      } catch {
        channel = undefined;
      }
    }
    if (!channel || !channel.isTextBased()) throw new Error('Invalid channel');
    if (!this.isChannelAllowed(channel.id)) throw new Error('Channel not allowed');
    // For DM channels, enforce the DM user allowlist against the recipient.
    if ('recipient' in channel) {
      const recipient = (channel as { recipient: { id: string } }).recipient;
      if (!this.isDmUserAllowed(recipient.id)) throw new Error('DM user not allowed');
    }
    return channel as TextChannel;
  }

  private toDiscordMessage(m: Message): DiscordMessage {
    return {
      id: m.id,
      channelId: m.channelId,
      guildId: m.guildId ?? undefined,
      authorId: m.author.id,
      authorName: m.member?.displayName ?? m.author.globalName ?? m.author.username,
      content: m.content,
      timestamp: m.createdAt.toISOString(),
      reactions: Array.from(m.reactions.cache.values()).map((r) => ({
        emoji: r.emoji.name ?? r.emoji.id ?? '',
        count: r.count,
      })),
    };
  }

  async listGuilds(): Promise<DiscordGuild[]> {
    return this.client.guilds.cache
      .filter((g) => this.isGuildAllowed(g.id))
      .map((g) => ({ id: g.id, name: g.name }));
  }

  async listChannels(guildId: string): Promise<DiscordChannel[]> {
    if (!this.isGuildAllowed(guildId)) throw new Error('Guild not allowed');
    const guild = this.client.guilds.cache.get(guildId);
    if (!guild) throw new Error('Guild not found');
    return guild.channels.cache
      .filter((c) => this.isChannelAllowed(c.id))
      .map((c) => ({
        id: c.id,
        guildId: guild.id,
        name: c.name,
        type: c.type.toString(),
      }));
  }

  /**
   * Channel display name for resource labeling. Reuses resolveChannel so the
   * allowlists apply here too; DM channels have no name, and any resolution
   * failure (unknown/forbidden channel) yields undefined rather than a throw.
   */
  async getChannelName(channelId: string): Promise<string | undefined> {
    try {
      const channel = await this.resolveChannel(channelId);
      const name = (channel as { name?: unknown }).name;
      return typeof name === 'string' ? name : undefined;
    } catch {
      return undefined;
    }
  }

  async readMessages(channelId: string, limit: number, before?: string, after?: string): Promise<DiscordMessage[]> {
    const channel = await this.resolveChannel(channelId);

    // Discord REST returns at most 100 messages per request; fetch the max
    // page, apply timestamp filters client-side, then trim to `limit`.
    const fetched = await channel.messages.fetch({ limit: 100 });
    const filtered = Array.from(fetched.values())
      .filter((m) => !before || m.createdAt.toISOString() < before)
      .filter((m) => !after || m.createdAt.toISOString() > after)
      .sort((a, b) => +a.createdAt - +b.createdAt);

    return filtered.slice(-limit).map((m) => this.toDiscordMessage(m));
  }

  async getMessage(channelId: string, messageId: string): Promise<DiscordMessage> {
    const channel = await this.resolveChannel(channelId);
    const message = await channel.messages.fetch(messageId);
    return this.toDiscordMessage(message);
  }

  async sendMessage(channelId: string, content: string, replyToMessageId?: string): Promise<DiscordMessage> {
    const channel = await this.resolveChannel(channelId);

    const options: MessageCreateOptions = {};
    if (replyToMessageId) {
      options.reply = { messageReference: replyToMessageId };
    }

    const message = await channel.send({ content, ...options });
    return this.toDiscordMessage(message);
  }

  async editMessage(channelId: string, messageId: string, content: string): Promise<DiscordMessage> {
    const channel = await this.resolveChannel(channelId);
    const message = await channel.messages.fetch(messageId);
    if (message.author.id !== this.client.user?.id) throw new Error('Cannot edit messages from other authors');

    const edited = await message.edit(content);
    return this.toDiscordMessage(edited as Message);
  }

  async deleteMessage(channelId: string, messageId: string): Promise<void> {
    const channel = await this.resolveChannel(channelId);
    const message = await channel.messages.fetch(messageId);
    if (message.author.id !== this.client.user?.id) throw new Error('Cannot delete messages from other authors');

    await message.delete();
  }

  async addReaction(channelId: string, messageId: string, emoji: string): Promise<void> {
    const channel = await this.resolveChannel(channelId);
    const message = await channel.messages.fetch(messageId);
    await message.react(emoji);
  }

  async removeReaction(channelId: string, messageId: string, emoji: string): Promise<void> {
    const me = this.client.user;
    if (!me) throw new Error('Bot is not ready');

    const channel = await this.resolveChannel(channelId);
    const message = await channel.messages.fetch(messageId);

    // Support unicode emojis by name and custom emojis by "name:id" or raw id.
    const reaction = message.reactions.cache.find(
      (r) =>
        r.emoji.name === emoji ||
        r.emoji.id === emoji ||
        (r.emoji.id !== null && emoji === `${r.emoji.name}:${r.emoji.id}`),
    );
    if (!reaction) throw new Error('Reaction not found on message');

    await reaction.users.remove(me.id);
  }

  async getUser(userId: string): Promise<DiscordUser> {
    const user = await this.client.users.fetch(userId);
    return {
      id: user.id,
      username: user.username,
      displayName: user.globalName ?? user.username,
    };
  }

  async listMembers(guildId: string): Promise<DiscordMember[]> {
    if (!this.isGuildAllowed(guildId)) throw new Error('Guild not allowed');
    const guild = this.client.guilds.cache.get(guildId);
    if (!guild) throw new Error('Guild not found');
    const members = await guild.members.fetch();
    return Array.from(members.values()).map((m) => ({
      id: m.id,
      guildId: guild.id,
      username: m.user.username,
      displayName: m.displayName || m.user.username,
    }));
  }

  async sendDM(userId: string, content: string): Promise<DiscordMessage> {
    if (!this.isDmUserAllowed(userId)) throw new Error('DM user not allowed');
    const user = await this.client.users.fetch(userId);
    const dmChannel = await user.createDM();
    const message = await dmChannel.send(content);
    return this.toDiscordMessage(message);
  }

  async startTyping(channelId: string): Promise<void> {
    const channel = await this.resolveChannel(channelId);
    await channel.sendTyping();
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
}