import type { ChatInputCommandInteraction, SlashCommandBuilder } from 'discord.js';
import * as status from './status.js';
import * as pending from './pending.js';
import * as reviews from './reviews.js';

interface Command {
  data: Pick<SlashCommandBuilder, 'name' | 'toJSON'>;
  execute(interaction: ChatInputCommandInteraction): Promise<void>;
}

export const commands: Command[] = [status, pending, reviews];
