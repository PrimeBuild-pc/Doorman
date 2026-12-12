import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ChannelType,
  MessageFlags,
  OverwriteType,
  type ChatInputCommandInteraction,
} from 'discord.js';
import { execute } from './remoteSupport.js';

const guildId = '123456789012345678';
const staffRoleId = '223456789012345678';
const ticketCategoryId = '323456789012345678';
const ticketBotId = '423456789012345678';
const downloadUrl = 'https://example.com/RustDesk-Assistenza.zip';

beforeEach(() => {
  vi.stubEnv('REMOTE_SUPPORT_GUILD_ID', guildId);
  vi.stubEnv('REMOTE_SUPPORT_STAFF_ROLE_ID', staffRoleId);
  vi.stubEnv('REMOTE_SUPPORT_TICKET_CATEGORY_IDS', ticketCategoryId);
  vi.stubEnv('REMOTE_SUPPORT_TICKET_BOT_ID', ticketBotId);
  vi.stubEnv('REMOTE_SUPPORT_DOWNLOAD_URL', downloadUrl);
});
afterEach(() => vi.unstubAllEnvs());

function makeInteraction({
  staff = true,
  owner = false,
  privateTicket = true,
  ticketBot = true,
  category = ticketCategoryId,
} = {}) {
  const reply = vi.fn();
  const interaction = {
    inCachedGuild: () => true,
    guildId,
    guild: { id: guildId, ownerId: owner ? 'caller' : 'owner' },
    user: { id: 'caller' },
    member: { roles: { cache: new Set(staff ? [staffRoleId] : []) } },
    channel: {
      type: ChannelType.GuildText,
      parentId: category,
      permissionOverwrites: {
        cache: {
          get: (id: string) => {
            if (id === guildId) return { deny: { has: () => privateTicket } };
            if (id === ticketBotId && ticketBot) {
              return { type: OverwriteType.Member, allow: { has: () => true } };
            }
          },
        },
      },
    },
    reply,
  };
  return { interaction: interaction as unknown as ChatInputCommandInteraction, reply };
}

describe('assistenza-remota', () => {
  it.each([
    { staff: false },
    { category: 'closed-category' },
    { privateTicket: false },
    { ticketBot: false },
  ])('does not publish the link when the staff or ticket check fails', async (options) => {
    const { interaction, reply } = makeInteraction(options);
    await execute(interaction);
    expect(reply).toHaveBeenCalledWith({
      content: expect.not.stringContaining(downloadUrl),
      flags: MessageFlags.Ephemeral,
    });
  });

  it.each([{ staff: true }, { staff: false, owner: true }])(
    'publishes the guide in the ticket for an authorized caller',
    async (options) => {
      const { interaction, reply } = makeInteraction(options);
      await execute(interaction);
      expect(reply).toHaveBeenCalledWith({
        embeds: [
          expect.objectContaining({
            data: expect.objectContaining({ description: expect.stringContaining(downloadUrl) }),
          }),
        ],
        allowedMentions: { parse: [] },
      });
    },
  );

  it('fails closed without an HTTPS download URL', async () => {
    vi.stubEnv('REMOTE_SUPPORT_DOWNLOAD_URL', 'http://example.com/file.zip');
    const { interaction, reply } = makeInteraction();
    await execute(interaction);
    expect(reply).toHaveBeenCalledWith({
      content: expect.any(String),
      flags: MessageFlags.Ephemeral,
    });
  });
});
