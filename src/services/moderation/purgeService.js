// purgeService.js — paginated message purging with optional amount and time window

const PAGE_SIZE = 100;
// Discord only bulk deletes messages younger than 14 days. The margin keeps a
// message from crossing that line between the fetch and the delete.
const BULK_DELETE_MAX_AGE_MS = 14 * 24 * 60 * 60 * 1000 - 60_000;
const SUPPRESS_LOG_TTL_MS = 60_000;

const UNKNOWN_MESSAGE = 10008;
const UNDELETABLE_SYSTEM_MESSAGE = 50021;

const DURATION_UNITS_MS = {
  s: 1000,
  m: 60_000,
  h: 3_600_000,
  d: 86_400_000,
  w: 604_800_000,
};

const purgedMessageIds = new Set();

/** True for messages the purge deletes one by one, so they are not logged individually. */
export function isPurgedMessage(messageId) {
  return purgedMessageIds.has(messageId);
}

export function suppressDeleteLog(messageId) {
  purgedMessageIds.add(messageId);
  setTimeout(() => purgedMessageIds.delete(messageId), SUPPRESS_LOG_TTL_MS).unref();
}

/** Parses "30m", "2h", "7d", "1w" or combinations such as "1d12h". Returns null if invalid. */
export function parseTimeFrame(input) {
  const value = String(input ?? '').trim().toLowerCase();
  if (!/^(\d+[smhdw])+$/.test(value)) return null;

  const total = [...value.matchAll(/(\d+)([smhdw])/g)]
    .reduce((sum, [, count, unit]) => sum + Number(count) * DURATION_UNITS_MS[unit], 0);

  return total > 0 ? total : null;
}

/**
 * Delete messages older than `before`, newest first, until `amount` messages are
 * deleted, the `since` timestamp is reached, or the channel runs out.
 * Errors stop the purge and are returned with the counts so far.
 */
export async function purgeMessages(channel, { before, amount = Infinity, since = 0 }) {
  let cursor = before;
  let deleted = 0;
  let failed = 0;

  try {
    while (deleted < amount) {
      const page = await channel.messages.fetch({ limit: PAGE_SIZE, before: cursor, cache: true });
      if (page.size === 0) break;

      const messages = [...page.values()].sort((a, b) => b.createdTimestamp - a.createdTimestamp);
      cursor = messages[messages.length - 1].id;

      const targets = messages
        .filter((message) => message.createdTimestamp >= since)
        .slice(0, amount - deleted);

      const bulkCutoff = Date.now() - BULK_DELETE_MAX_AGE_MS;
      const recent = targets.filter((message) => message.createdTimestamp > bulkCutoff);
      const old = targets.filter((message) => message.createdTimestamp <= bulkCutoff);

      if (recent.length > 0) {
        // A single message is deleted normally by discord.js, which emits messageDelete.
        if (recent.length === 1) suppressDeleteLog(recent[0].id);
        const result = await channel.bulkDelete(recent, true);
        deleted += result.size;
      }

      for (const message of old) {
        suppressDeleteLog(message.id);
        try {
          await message.delete();
          deleted += 1;
        } catch (error) {
          if (error.code === UNDELETABLE_SYSTEM_MESSAGE) failed += 1;
          else if (error.code !== UNKNOWN_MESSAGE) throw error;
        }
      }

      const reachedTimeLimit = messages[messages.length - 1].createdTimestamp < since;
      if (reachedTimeLimit || page.size < PAGE_SIZE) break;
    }
  } catch (error) {
    return { deleted, failed, error };
  }

  return { deleted, failed, error: null };
}
