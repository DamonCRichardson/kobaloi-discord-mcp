import { 
  Client, 
  GatewayIntentBits, 
  Message, 
  TextChannel, 
  DMChannel, 
  User, 
  GuildMember, 
  Collection
} from 'discord.js';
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
import * as dotenv from 'dotenv';

dotenv.config();

export class RealDiscordSource extends EventEmitter implements DiscordSource {
  private client: Client;
  private token: string;
  private allowedGuildIds: string[];
  private allowedChannelIds: string[];

  constructor() {
    super();
    const token = process.env.DISCORD_TOKEN || '';
    this.token = token.trim();
    this.allowedGuildIds = process.env.ALLOWED_GUILD_IDS ? process.env.ALLOWED_GUILD_IDS.split(',').map(s => s.trim()) : [];
    this.allowedChannelIds = process.env.ALLOWED_CHANNEL_IDS ? process.env.ALLOWED_CHANNEL_IDS.split(',').map(s => s.trim()) : [];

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

  private setupEventListeners() {
    this.client.on('messageCreate', (message: Message) => {
      if (message.author.bot) return;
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

    this.client.on('messageUpdate', (oldMessage: any, newMessage: Message) => {
      if (newMessage.author.bot) return;
      this.emit('messageUpdate', {
        type: 'messageUpdate',
        channelId: newMessage.channelId,
        guildId: newMessage.guildId ?? undefined,
        messageId: newMessage.id,
        content: newMessage.content,
        timestamp: newMessage.createdAt.toISOString(),
      } as DiscordEventPayload);
    });

    this.client.on('messageDelete', (message: any) => {
      if (message.author?.bot) return;
      this.emit('messageDelete', {
        type: 'messageDelete',
        channelId: message.channelId,
        guildId: message.guildId ?? undefined,
        messageId: message.id,
      } as DiscordEventPayload);
    });

    this.client.on('messageDeleteBulk', (messages: any, channel: any) => {
      messages.forEach((message: any) => {
        if (message.author?.bot) return;
        this.emit('messageDelete', {
          type: 'messageDelete',
          channelId: message.channelId,
          guildId: message.guildId ?? undefined,
          messageId: message.id,
        } as DiscordEventPayload);
      });
    });

    this.client.on('messageReactionAdd', (reaction: any) => {
      const message = reaction.message;
      if (message.author.bot) return;
      this.emit('messageReactionAdd', {
        type: 'messageReactionAdd',
        channelId: message.channelId,
        messageId: message.id,
        emoji: reaction.emoji.name,
      } as DiscordEventPayload);
    });

    this.client.on('messageReactionRemove', (reaction: any) => {
      const message = reaction.message;
      if (message.author.bot) return;
      this.emit('messageReactionRemove', {
        type: 'messageReactionRemove',
        channelId: message.channelId,
        messageId: message.id,
        emoji: reaction.emoji.name,
      } as DiscordEventPayload);
    });

    this.client.on('ready', () => {
        console.log(`[RealDiscord] Logged in as ${this.client.user?.tag}`);
        this.client.channels.cache.forEach(channel => {
            if (channel.isTextBased()) {
                (channel as any).on('typingStart', () => {
                    this.emit('typingStart', {
                        type: 'typingStart',
                        channelId: channel.id,
                    } as DiscordEventPayload);
                });
            }
        });
    });

    this.client.on('channelCreate', (channel: any) => {
        if (channel.isTextBased()) {
            channel.on('typingStart', () => {
                this.emit('typingStart', {
                    type: 'typingStart',
                    channelId: channel.id,
                } as DiscordEventPayload);
            });
        }
        this.emit('channelCreate', {
            type: 'channelCreate',
            guildId: channel.guildId ?? undefined,
            channelId: channel.id,
        } as DiscordEventPayload);
    });

    this.client.on('channelDelete', (channel: any) => {
        this.emit('channelDelete', {
            type: 'channelDelete',
            guildId: channel.guildId ?? undefined,
            channelId: channel.id,
        } as DiscordEventPayload);
    });

    this.client.on('channelUpdate', (oldChannel: any, newChannel: any) => {
        this.emit('channelUpdate', {
            type: 'channelUpdate',
            guildId: newChannel.guildId ?? undefined,
            channelId: newChannel.id,
        } as DiscordEventPayload);
    });

    this.client.on('guildMemberAdd', (member) => {
        this.emit('guildMemberAdd', {
            type: 'guildMemberAdd',
            guildId: member.guild.id,
            userId: member.id,
            userName: member.user.username,
        } as DiscordEventPayload);
    });

    this.client.on('guildMemberRemove', (member) => {
        this.emit('guildMemberRemove', {
            type: 'guildMemberRemove',
            guildId: member.guild.id,
            userId: member.id,
        } as DiscordEventPayload);
    });

    this.client.on('guildMemberUpdate', (oldMember, newMember) => {
        this.emit('guildMemberUpdate', {
            type: 'guildMemberUpdate',
            guildId: newMember.guild.id,
            userId: newMember.id,
        } as DiscordEventPayload);
    });

    this.client.on('guildUpdate', (oldGuild, newGuild) => {
        this.emit('guildUpdate', {
            type: 'guildUpdate',
            guildId: newGuild.id,
        } as DiscordEventPayload);
    });

    this.client.on('guildCreate', (guild) => {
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
    } catch (error: any) {
        console.error(`[RealDiscord] Login failed: ${error.message}`);
        throw error;
    }
  }

  async logout(): Promise<void> {
    await this.client.destroy();
  }

  async listGuilds(): Promise<DiscordGuild[]> {
    return this.client.guilds.cache.map(g => ({ id: g.id, name: g.name }));
  }

  async listChannels(guildId: string): Promise<DiscordChannel[]> {
    const guild = this.client.guilds.cache.get(guildId);
    if (!guild) throw new Error('Guild not found');
    return guild.channels.cache.map(c => ({
        id: c.id,
        guildId: guild.id,
        name: c.name,
        type: c.type.toString(),
    }));
  }

  async readMessages(channelId: string, limit: number, before?: string, after?: string): Promise<DiscordMessage[]> {
    const channel = this.client.channels.cache.get(channelId);
    if (!channel || !channel.isTextBased()) throw new Error('Invalid channel');
    
    const fetched = await (channel as TextChannel).messages.fetch({ limit: 100 });
    let filtered = fetched.filter(m => {
        if (before && m.createdAt.toISOString() >= before) return false;
        if (after && m.createdAt.toISOString() <= after) return false;
        return true;
    });

    return Array.from(filtered.values()).slice(-limit).map(m => ({
        id: m.id,
        channelId: m.channelId,
        guildId: m.guildId ?? undefined,
        authorId: m.author.id,
        authorName: m.author.username,
        content: m.content,
        timestamp: m.createdAt.toISOString(),
        reactions: [],
    }));
  }

  async sendMessage(channelId: string, content: string, replyTo?: string): Promise<DiscordMessage> {
    const channel = this.client.channels.cache.get(channelId);
    if (!channel || !channel.isTextBased()) throw new Error('Invalid channel');
    
    let finalContent = content;
    if (replyTo) {
        finalContent = `<@${replyTo}> ${content}`;
    }

    const message = await (channel as TextChannel).send(finalContent);

    return {
        id: message.id,
        channelId: message.channelId,
        guildId: message.guildId ?? undefined,
        authorId: message.author.id,
        authorName: message.author.username,
        content: message.content,
        timestamp: message.createdAt.toISOString(),
        reactions: [],
    };
  }

  async editMessage(messageId: string, content: string): Promise<DiscordMessage> {
    const message = await this.client.channels.cache.find(c => c.isTextBased())?.messages.fetch(messageId);
    if (!message) throw new Error('Message not found');
    if (message.author.id !== this.client.user?.id) throw new Error('Cannot edit others messages');
    
    await message.edit(content);
    return {
        id: message.id,
        channelId: message.channelId,
        guildId: message.guildId ?? undefined,
        authorId: message.author.id,
        authorName: message.author.username,
        content: message.content,
        timestamp: message.createdAt.toISOString(),
        reactions: [],
    };
  }

  async deleteMessage(messageId: string): Promise<void> {
    const message = await this.client.channels.cache.find(c => c.isTextBased())?.messages.fetch(messageId);
    if (!message) throw new Error('Message not found');
    if (message.author.id !== this.client.user?.id) throw new Error('Cannot delete others messages');
    
    await message.delete();
  }

  async addReaction(channelId: string, messageId: string, emoji: string): Promise<void> {
    const channel = this.client.channels.cache.get(channelId);
    if (!channel || !channel.isTextBased()) throw new Error('Invalid channel');
    const message = await (channel as TextChannel).messages.fetch(messageId);
    await message.react(emoji);
  }

  async removeReaction(channelId: string, messageId: string, emoji: string): Promise<void> {
    const channel = this.client.channels.cache.get(channelId);
    if (!channel || !channel.isTextBased()) throw new Error('Invalid channel');
    const message = await (channel as TextChannel).messages.fetch(messageId);
    const reaction = message.reactions.cache.find(r => r.emoji.name === emoji);
    if (reaction) {
        await reaction.users.remove(this.client.user?.id!);
    }
  }

  async getUser(userId: string): Promise<DiscordUser> {
    const user = await this.client.users.fetch(userId);
    return {
        id: user.id,
        username: user.username,
        displayName: user.username,
    };
  }

  async listMembers(guildId: string): Promise<DiscordMember[]> {
    const guild = this.client.guilds.cache.get(guildId);
    if (!guild) throw new Error('Guild not found');
    const members = await guild.members.fetch();
    return Array.from(members.values()).map(m => ({
        id: m.id,
        guildId: guild.id,
        username: m.user.username,
        displayName: m.displayName || m.user.username,
    }));
  }

  async sendDM(userId: string, content: string): Promise<DiscordMessage> {
    const user = await this.client.users.fetch(userId);
    const dmChannel = await user.createDM();
    const message = await dmChannel.send(content);
    return {
        id: message.id,
        channelId: dmChannel.id,
        guildId: undefined,
        authorId: message.author.id,
        authorName: message.author.username,
        content: message.content,
        timestamp: message.createdAt.toISOString(),
        reactions: [],
    };
  }

  async startTyping(channelId: string): Promise<void> {
    const channel = this.client.channels.cache.get(channelId);
    if (!channel || !channel.isTextBased()) throw new Error('Invalid channel');
    await (channel as TextChannel).sendTyping();
  }
}
