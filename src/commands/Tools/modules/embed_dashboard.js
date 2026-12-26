import {
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    EmbedBuilder,
    MessageFlags,
    RoleSelectMenuBuilder,
} from 'discord.js';
import { getColor } from '../../../config/bot.js';
import { InteractionHelper } from '../../../utils/interactionHelper.js';
import { logger } from '../../../utils/logger.js';
import { replyUserError, ErrorTypes } from '../../../utils/errorHandler.js';
import {
    canManageEmbedPermissions,
    getEmbedAccess,
    setEmbedRoleIds,
} from '../../../services/embedPermissionService.js';

// Listed in utils/collectorComponents.js so the global handlers skip these.
const PREFIX = 'embedperm_';
const IDS = { roles: `${PREFIX}roles`, clear: `${PREFIX}clear` };
const TIMEOUT_MS = 600_000;

export function buildDashboard(guild, { roleIds, minRoleId }) {
    const existing = roleIds.filter((id) => guild.roles.cache.has(id));

    let rule = 'Members with **Manage Messages** can use the embed builder.';
    if (roleIds.length) {
        rule = existing.length
            ? `Only members with one of these roles can use the embed builder: ${existing.map((id) => `<@&${id}>`).join(', ')}`
            : 'The chosen roles were deleted, so only server managers can use the embed builder.';
    } else if (minRoleId) {
        rule = guild.roles.cache.has(minRoleId)
            ? `Members whose highest role is <@&${minRoleId}> or above can use the embed builder.`
            : 'The chosen role was deleted, so only server managers can use the embed builder.';
    }

    const roleSelect = new RoleSelectMenuBuilder()
        .setCustomId(IDS.roles)
        .setPlaceholder('Choose the allowed roles...')
        .setMinValues(1)
        .setMaxValues(25);
    if (existing.length) roleSelect.setDefaultRoles(...existing);

    return {
        embeds: [
            new EmbedBuilder()
                .setTitle('Embed Permissions')
                .setDescription(`${rule}\n\nMembers with **Manage Server** always have access.`)
                .setColor(getColor('info'))
                .setFooter({ text: 'Dashboard closes after 10 minutes of inactivity' }),
        ],
        components: [
            new ActionRowBuilder().addComponents(roleSelect),
            new ActionRowBuilder().addComponents(
                new ButtonBuilder()
                    .setCustomId(IDS.clear)
                    .setLabel('Remove Role Restriction')
                    .setStyle(ButtonStyle.Secondary)
                    .setDisabled(!roleIds.length && !minRoleId),
            ),
        ],
    };
}

export default {
    async execute(interaction, config, client) {
        if (!canManageEmbedPermissions(interaction.member)) {
            return replyUserError(interaction, {
                type: ErrorTypes.PERMISSION,
                message: 'You need **Manage Server** permissions to manage embed permissions.',
            });
        }

        const { guild } = interaction;
        await InteractionHelper.safeDefer(interaction, { flags: MessageFlags.Ephemeral });
        await InteractionHelper.safeEditReply(interaction, buildDashboard(guild, await getEmbedAccess(client, guild.id)));

        const reply = await interaction.fetchReply().catch(() => null);
        if (!reply) return;

        const collector = reply.createMessageComponentCollector({
            filter: (i) => i.user.id === interaction.user.id && i.customId.startsWith(PREFIX),
            idle: TIMEOUT_MS,
        });

        collector.on('collect', async (component) => {
            try {
                await component.deferUpdate();
                // Manage Server may have been taken away since the dashboard was opened.
                const member = await guild.members.fetch({ user: component.user.id, force: true });
                if (!canManageEmbedPermissions(member)) {
                    collector.stop('revoked');
                    return;
                }

                const roleIds = component.customId === IDS.roles ? [...component.values] : [];
                await setEmbedRoleIds(client, guild.id, roleIds);
                await component.editReply(buildDashboard(guild, { roleIds, minRoleId: null }));
            } catch (error) {
                logger.error('embed_dashboard error:', error);
                await replyUserError(component, {
                    type: ErrorTypes.CONFIGURATION,
                    message: 'The permission setting could not be saved.',
                }).catch(() => {});
            }
        });

        collector.on('end', async () => {
            await InteractionHelper.safeEditReply(interaction, { components: [] }).catch(() => {});
        });
    },
};
