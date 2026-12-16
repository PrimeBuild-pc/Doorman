import type { ChatInputCommandInteraction, SlashCommandBuilder } from 'discord.js';
import * as status from './status.js';
import * as pending from './pending.js';
import * as offers from './offers.js';
import * as reviews from './reviews.js';
import * as remoteSupport from './remoteSupport.js';

interface Command {
  data: Pick<SlashCommandBuilder, 'name' | 'toJSON'>;
  execute(interaction: ChatInputCommandInteraction): Promise<void>;
}

export { remoteSupport };
export const commands: Command[] = [status, pending, reviews, offers, offers.italianOffers, remoteSupport];
