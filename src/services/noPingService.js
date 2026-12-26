// noPingService.js — roles that must not be pinged, and who the rule applies to.

import { getGuildConfig, updateGuildConfig } from './config/guildConfig.js';

export const MAX_PROTECTED_ROLES = 25;

export const MAX_MESSAGE_LENGTH = 1000;

const DEFAULT_MESSAGE = {
  enabled: false,
  text: "{user}, please don't ping {role}.",
  pingUser: true,
};

const EMPTY_RULE = { allowlistEnabled: false, allowlist: [], blacklist: [] };

/**
 * Returns { [roleId]: { allowlistEnabled, allowlist, blacklist } }.
 * Deleted roles are left out, so a stale blacklist entry can't loosen a rule.
 */
export async function getNoPingRules(client, guild) {
  const config = await getGuildConfig(client, guild.id);
  const exists = (id) => guild.roles.cache.has(id);
  return Object.fromEntries(
    Object.entries(config.noPingRoles ?? {})
      .filter(([roleId]) => exists(roleId))
      .map(([roleId, rule]) => [roleId, {
        ...rule,
        allowlist: (rule.allowlist ?? []).filter(exists),
        blacklist: (rule.blacklist ?? []).filter(exists),
      }]),
  );
}

async function saveNoPingRules(client, guild, rules) {
  await updateGuildConfig(client, guild.id, { noPingRoles: rules });
  return rules;
}

/** Replace the protected roles, keeping the settings of roles that stay. */
export async function setProtectedRoles(client, guild, roleIds) {
  const current = await getNoPingRules(client, guild);
  const next = Object.fromEntries(roleIds.map((id) => [id, current[id] ?? { ...EMPTY_RULE }]));
  return saveNoPingRules(client, guild, next);
}

export async function updateNoPingRule(client, guild, roleId, changes) {
  const rules = await getNoPingRules(client, guild);
  if (!rules[roleId]) return rules;
  return saveNoPingRules(client, guild, { ...rules, [roleId]: { ...rules[roleId], ...changes } });
}

/**
 * Whether a member holding `memberRoleIds` may not ping the role with this rule.
 * - A blacklisted role can never ping it (wins over the allowlist).
 * - Allowlist on: only allowlisted roles can ping it.
 * - Allowlist off with a blacklist: everyone else can ping it.
 * - Neither: nobody can ping it.
 */
export function isPingBlocked(rule, memberRoleIds) {
  const has = (ids = []) => ids.some((id) => memberRoleIds.includes(id));
  if (has(rule.blacklist)) return true;
  if (rule.allowlistEnabled) return !has(rule.allowlist);
  return !rule.blacklist?.length;
}

export function describeRule(rule) {
  const mentions = (ids) => ids.map((id) => `<@&${id}>`).join(', ');
  const blacklist = rule.blacklist ?? [];
  const except = blacklist.length ? `, except ${mentions(blacklist)}` : '';

  if (rule.allowlistEnabled) {
    return rule.allowlist?.length
      ? `Only ${mentions(rule.allowlist)} can ping it${except}`
      : 'Nobody can ping it (allowlist is on but empty)';
  }
  return blacklist.length ? `Everyone can ping it${except}` : 'Nobody can ping it';
}

/** The server's custom message settings: { enabled, text, pingUser }. */
export async function getNoPingMessage(client, guildId) {
  const config = await getGuildConfig(client, guildId);
  return { ...DEFAULT_MESSAGE, ...config.noPingMessage };
}

export async function updateNoPingMessage(client, guildId, changes) {
  const next = { ...await getNoPingMessage(client, guildId), ...changes };
  await updateGuildConfig(client, guildId, { noPingMessage: next });
  return next;
}

/**
 * The custom message as a Discord payload. `{user}` is a mention and `{role}`
 * is plain role names, so the role is never mentioned.
 * Only the author can be notified, and only when pingUser is on.
 */
export function buildCustomMessage({ text, pingUser }, userId, roleNames) {
  const mention = `<@${userId}>`;
  let content = text.replaceAll('{user}', () => mention).replaceAll('{role}', () => roleNames.join(', '));
  // A ping needs a mention in the text, so add one if the message has none.
  if (pingUser && !content.includes(mention)) content = `${mention} ${content}`;
  return {
    content: content.slice(0, 2000),
    allowedMentions: { users: pingUser ? [userId] : [] },
  };
}
