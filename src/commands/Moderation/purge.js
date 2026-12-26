import { SlashCommandBuilder, PermissionFlagsBits, MessageFlags } from 'discord.js';
import { successEmbed, infoEmbed, warningEmbed } from '../../utils/embeds.js';
import { logEvent } from '../../utils/moderation.js';
import { logger } from '../../utils/logger.js';
import { parseTimeFrame, purgeMessages, suppressDeleteLog } from '../../services/moderation/purgeService.js';

import { InteractionHelper } from '../../utils/interactionHelper.js';
import { replyUserError, ErrorTypes } from '../../utils/errorHandler.js';

// Interaction replies can no longer be edited after 15 minutes.
const REPLY_EDIT_WINDOW_MS = 14 * 60 * 1000;
const activeChannels = new Set();

/**
 * Reads the options from a slash interaction or from positional prefix arguments.
 * `amount` is null when not given, Infinity for "all" and NaN when invalid.
 */
function readOptions(interaction) {
  let amount = interaction.options.getString('amount')?.trim().toLowerCase() || null;
  let time = interaction.options.getString('time');

  // Allows "purge 2h" without an amount.
  if (amount && !time && parseTimeFrame(amount)) {
    [amount, time] = [null, amount];
  }

  if (amount === 'all') {
    amount = Infinity;
  } else if (amount !== null) {
    amount = /^\d+$/.test(amount) ? Number(amount) : NaN;
  }

  return { amount, time };
}

export default {
    data: new SlashCommandBuilder()
    .setName("purge")
    .setDescription("Delete messages by amount, time frame, or both")
    .addStringOption((option) =>
      option
        .setName("amount")
        .setDescription("Number of messages to delete, or all"),
    )
    .addStringOption((option) =>
      option
        .setName("time")
        .setDescription("Delete messages from the last e.g. 30m, 2h, 7d, 1w, 1d12h"),
    )
.setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages),
  category: "moderation",
  abuseProtection: { maxAttempts: 5, windowMs: 60_000 },

  async execute(interaction, config, client) {
    const deferSuccess = await InteractionHelper.safeDefer(interaction, {
      flags: MessageFlags.Ephemeral,
    });
    if (!deferSuccess) {
      logger.warn(`Purge interaction defer failed`, {
        userId: interaction.user.id,
        guildId: interaction.guildId,
        commandName: 'purge'
      });
      return;
    }

    const { amount, time } = readOptions(interaction);
    const channel = interaction.channel;
    const invalid = (message) => replyUserError(interaction, { type: ErrorTypes.VALIDATION, message });

    if (amount === null && !time)
      return await invalid('Please specify an amount (a number or `all`), a time frame (e.g. `2h`, `7d`), or both.');
    if (amount !== null && !(amount >= 1))
      return await invalid('The amount must be `all` or a whole number of 1 or more.');

    const timeFrameMs = time ? parseTimeFrame(time) : null;
    if (time && !timeFrameMs)
      return await invalid('Invalid time frame. Use e.g. `30m`, `2h`, `7d`, `1w` or `1d12h`.');

    const missing = channel.permissionsFor(interaction.guild.members.me)?.missing([
      PermissionFlagsBits.ViewChannel,
      PermissionFlagsBits.ReadMessageHistory,
      PermissionFlagsBits.ManageMessages,
    ]);
    if (!missing || missing.length > 0)
      return await invalid('I need the View Channel, Read Message History and Manage Messages permissions in this channel.');

    if (activeChannels.has(channel.id))
      return await invalid('A purge is already running in this channel.');
    activeChannels.add(channel.id);

    try {
      // The prefix command message is removed too, without counting toward the amount.
      if (interaction._isPrefixCommand) {
        suppressDeleteLog(interaction.id);
        await channel.messages.delete(interaction.id).catch(err =>
          logger.debug('Failed to delete purge command message:', err)
        );
      }

      await InteractionHelper.safeEditReply(interaction, {
        embeds: [infoEmbed('Purging Messages', 'This can take a while for large purges or messages older than 14 days.')],
      });

      const { deleted, failed, error } = await purgeMessages(channel, {
        // Command IDs are snowflakes, so nothing sent after the command is touched.
        before: interaction.id,
        amount: amount ?? Infinity,
        since: timeFrameMs ? interaction.createdTimestamp - timeFrameMs : 0,
      });

      if (error) logger.error('Purge command error:', error);

      const scope = time ? ` from the last ${time}` : '';

      if (deleted > 0) {
        await logEvent({
          client,
          guild: interaction.guild,
          event: {
            action: "Messages Purged",
            target: `${channel} (${deleted} messages)`,
            executor: `${interaction.user.tag} (${interaction.user.id})`,
            reason: `Deleted ${deleted} messages${scope}`,
            metadata: {
              channelId: channel.id,
              messageCount: deleted,
              requestedAmount: Number.isFinite(amount) ? amount : 'all',
              timeFrame: time,
              moderatorId: interaction.user.id
            }
          }
        });
      }

      let summary = `Deleted ${deleted} messages${scope} in ${channel}.`;
      if (failed > 0) summary += ` ${failed} system messages could not be deleted.`;
      if (error) summary += ' The purge stopped early because of an error.';
      const embed = error
        ? warningEmbed('Purge Incomplete', summary)
        : successEmbed('Messages Purged', summary);

      let channelReply = null;
      if (Date.now() - interaction.createdTimestamp < REPLY_EDIT_WINDOW_MS) {
        await InteractionHelper.safeEditReply(interaction, { embeds: [embed] });
      } else {
        channelReply = await channel.send({ embeds: [embed] });
      }

      setTimeout(() => {
        const removal = channelReply ? channelReply.delete() : interaction.deleteReply();
        removal.catch(err => logger.debug('Failed to auto-delete purge response:', err));
      }, error ? 15000 : 3000);
    } catch (error) {
      logger.error('Purge command error:', error);
      await replyUserError(interaction, { type: ErrorTypes.UNKNOWN, message: 'An unexpected error occurred during message deletion.' });
    } finally {
      activeChannels.delete(channel.id);
    }
  }
};
