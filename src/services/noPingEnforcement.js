// noPingEnforcement.js — delete messages that ping a protected role and warn the author.

import {
  buildCustomMessage,
  getNoPingMessage,
  getNoPingRules,
  isPingBlocked,
} from './noPingService.js';
import { createEmbed } from '../utils/embeds.js';
import { logger } from '../utils/logger.js';

const WARNING_LIFETIME_MS = 15_000;

/** Returns true when the message broke a no-ping rule and was handled. */
export async function enforceNoPing(message, client) {
  try {
    // mentions only holds pings that actually notify, including reply pings.
    const members = [...(message.mentions.members?.values() ?? [])]
      .filter((target) => target.id !== message.author.id);
    if (!message.mentions.roles.size && !members.length) return false;

    const rules = await getNoPingRules(client, message.guild);
    const targeted = new Set([
      ...message.mentions.roles.keys(),
      ...members.flatMap((target) => [...target.roles.cache.keys()]),
    ]);
    const pinged = [...targeted].filter((id) => rules[id]);
    if (!pinged.length) return false;

    const member = message.member ?? await message.guild.members.fetch(message.author.id);
    const memberRoleIds = [...member.roles.cache.keys()];
    const blocked = pinged.filter((id) => isPingBlocked(rules[id], memberRoleIds));
    if (!blocked.length) return false;

    await message.delete().catch((error) => {
      logger.warn(`No-ping: could not delete message ${message.id} (needs Manage Messages): ${error.message}`);
    });

    const roles = blocked.map((id) => `<@&${id}>`).join(', ');
    const custom = await getNoPingMessage(client, message.guild.id);
    const payload = custom.enabled
      ? buildCustomMessage(
        custom,
        message.author.id,
        blocked.map((id) => message.guild.roles.cache.get(id).name),
      )
      : {
        content: `<@${message.author.id}>`,
        embeds: [createEmbed({
          title: '⚠️ Verbal Warning',
          description: `You're not allowed to ping ${roles} or its members. Please don't do it again.`,
          color: 'warning',
        })],
        // Notify the author only, never the protected role.
        allowedMentions: { users: [message.author.id] },
      };

    const warning = await message.channel.send(payload).catch((error) => {
      logger.warn(`No-ping: could not send warning in ${message.channel.id}: ${error.message}`);
      return null;
    });

    if (warning) {
      setTimeout(() => warning.delete().catch(() => {}), WARNING_LIFETIME_MS).unref?.();
    }
    return true;
  } catch (error) {
    logger.error('Error enforcing no-ping roles:', error);
    return false;
  }
}
