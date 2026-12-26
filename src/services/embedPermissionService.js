import { PermissionFlagsBits } from 'discord.js';
import { getGuildConfig, updateGuildConfig } from './config/guildConfig.js';

export function canManageEmbedPermissions(member) {
    if (!member?.guild) return false;
    return member.guild.ownerId === member.id || member.permissions.has(PermissionFlagsBits.ManageGuild);
}

/**
 * Server managers always pass. With no minimum role set, Manage Messages is required.
 * A minimum role that was since deleted leaves access to server managers only.
 */
export function memberCanUseEmbeds(member, minRoleId) {
    if (!member?.guild) return false;
    if (canManageEmbedPermissions(member)) return true;
    if (!minRoleId) return member.permissions.has(PermissionFlagsBits.ManageMessages);

    const minRole = member.guild.roles.cache.get(minRoleId);
    return Boolean(minRole) && member.roles.highest.comparePositionTo(minRole) >= 0;
}

export async function getEmbedMinRoleId(client, guildId) {
    const config = await getGuildConfig(client, guildId);
    return config.embedMinRoleId || null;
}

export async function setEmbedMinRoleId(client, guildId, roleId) {
    await updateGuildConfig(client, guildId, { embedMinRoleId: roleId });
}
