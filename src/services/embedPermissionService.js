import { PermissionFlagsBits } from 'discord.js';
import { getGuildConfig, updateGuildConfig } from './config/guildConfig.js';

export function canManageEmbedPermissions(member) {
    if (!member?.guild) return false;
    return member.guild.ownerId === member.id || member.permissions.has(PermissionFlagsBits.ManageGuild);
}

/**
 * Server managers always pass. With allowed roles chosen, the member needs at least one of them
 * (deleted roles match nobody). With nothing chosen, Manage Messages is required.
 * `minRoleId` is the older "this role or above" setting, applied until allowed roles are saved.
 */
export function memberCanUseEmbeds(member, { roleIds, minRoleId }) {
    if (!member?.guild) return false;
    if (canManageEmbedPermissions(member)) return true;
    if (roleIds.length) return roleIds.some(id => member.roles.cache.has(id));
    if (!minRoleId) return member.permissions.has(PermissionFlagsBits.ManageMessages);

    const minRole = member.guild.roles.cache.get(minRoleId);
    return Boolean(minRole) && member.roles.highest.comparePositionTo(minRole) >= 0;
}

export async function getEmbedAccess(client, guildId) {
    const config = await getGuildConfig(client, guildId);
    return { roleIds: config.embedRoleIds || [], minRoleId: config.embedMinRoleId || null };
}

/** An empty list removes the role restriction. */
export async function setEmbedRoleIds(client, guildId, roleIds) {
    await updateGuildConfig(client, guildId, { embedRoleIds: roleIds, embedMinRoleId: null });
}
