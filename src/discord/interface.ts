import { EventEmitter } from 'events';

export interface DiscordMessage {
  id: string;
  channelId: string;
  guildId?: string;
  authorId: string;
  authorName: string;
  content: string;
  timestamp: string;
  reactions: Array<{ emoji: string; count: number }>;
}

export interface DiscordGuild {
  id: string;
  name: string;
}

export interface DiscordChannel {
  id: string;
  guildId: string;
  name: string;
  type: string;
}

export interface DiscordMember {
  id: string;
  guildId: string;
  displayName: string;
  username: string;
}

export interface DiscordUser {
  id: string;
  username: string;
  displayName: string;
}

export type DiscordEventType =
  | 'messageCreate'
  | 'messageUpdate'
  | 'messageDelete'
  | 'messageDeleteBulk'
  | 'messageReactionAdd'
  | 'messageReactionRemove'
  | 'typingStart'
  | 'guildMemberAdd'
  | 'guildMemberRemove'
  | 'guildMemberUpdate'
  | 'channelCreate'
  | 'channelDelete'
  | 'channelUpdate'
  | 'guildUpdate'
  | 'guildCreate'
  | 'guildDelete';

export interface DiscordEventPayload {
  type: DiscordEventType;
  guildId?: string;
  channelId?: string;
  messageId?: string;
  userId?: string;
  userName?: string;
  content?: string;
  timestamp?: string;
}

export interface DiscordSource extends EventEmitter {
  login(): Promise<void>;
  logout(): Promise<void>;
  
  // Tools
  listGuilds(): Promise<DiscordGuild[]>;
  listChannels(guildId: string): Promise<DiscordChannel[]>;
  readMessages(channelId: string, limit: number, before?: string, after?: string): Promise<DiscordMessage[]>;
  sendMessage(channelId: string, content: string, replyTo?: string): Promise<DiscordMessage>;
  editMessage(messageId: string, content: string): Promise<DiscordMessage>;
  deleteMessage(messageId: string): Promise<void>;
  addReaction(channelId: string, messageId: string, emoji: string): Promise<void>;
  removeReaction(channelId: string, messageId: string, emoji: string): Promise<void>;
  getUser(userId: string): Promise<DiscordUser>;
  listMembers(guildId: string): Promise<DiscordMember[]>;
  sendDM(userId: string, content: string): Promise<DiscordMessage>;
  startTyping(channelId: string): Promise<void>;

  // Mock specific tool
  mockPostMessage?(channelId: string, authorId: string, authorName: string, content: string): Promise<DiscordMessage>;
}
