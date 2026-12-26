import {
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    EmbedBuilder,
    MessageFlags,
    PermissionsBitField,
    RoleSelectMenuBuilder,
    StringSelectMenuBuilder,
} from 'discord.js';
import { getColor } from '../../../config/bot.js';
import { InteractionHelper } from '../../../utils/interactionHelper.js';
import { logger } from '../../../utils/logger.js';
import { replyUserError, ErrorTypes } from '../../../utils/errorHandler.js';
import {
    MAX_PROTECTED_ROLES,
    describeRule,
    getNoPingRules,
    setProtectedRoles,
    updateNoPingRule,
} from '../../../services/noPingService.js';

// Listed in utils/collectorComponents.js so the global handlers skip these.
const PREFIX = 'noping_';
const IDS = {
    roles: `${PREFIX}roles`,
    edit: `${PREFIX}edit`,
    allowlist: `${PREFIX}allowlist`,
    blacklist: `${PREFIX}blacklist`,
    toggle: `${PREFIX}toggle`,
    back: `${PREFIX}back`,
};
const TIMEOUT_MS = 600_000;

function roleSelect(customId, placeholder, selected) {
    const menu = new RoleSelectMenuBuilder()
        .setCustomId(customId)
        .setPlaceholder(placeholder)
        .setMinValues(0)
        .setMaxValues(MAX_PROTECTED_ROLES);
    if (selected.length) menu.setDefaultRoles(...selected.slice(0, MAX_PROTECTED_ROLES));
    return new ActionRowBuilder().addComponents(menu);
}

export function buildOverview(guild, rules) {
    const roleIds = Object.keys(rules);
    const lines = roleIds.map((id) => `<@&${id}>: ${describeRule(rules[id])}`);

    const embed = new EmbedBuilder()
        .setTitle('🔕 No-Ping Roles')
        .setDescription(
            'Pinging a protected role against its rules deletes the message and gives the author a verbal warning.\n\n' +
            (lines.join('\n') || '*No protected roles yet. Pick some below.*').slice(0, 3800),
        )
        .setColor(getColor('info'))
        .setFooter({ text: 'Dashboard closes after 10 minutes of inactivity' });

    const components = [roleSelect(IDS.roles, 'Select roles that cannot be pinged', roleIds)];

    if (roleIds.length) {
        components.push(new ActionRowBuilder().addComponents(
            new StringSelectMenuBuilder()
                .setCustomId(IDS.edit)
                .setPlaceholder('Set up a role\'s allowlist and blacklist')
                .addOptions(roleIds.map((id) => ({
                    label: (guild.roles.cache.get(id)?.name ?? `Deleted role ${id}`).slice(0, 100),
                    value: id,
                }))),
        ));
    }

    return { embeds: [embed], components };
}

export function buildRoleView(roleId, rule) {
    const list = (ids) => ids.map((id) => `<@&${id}>`).join(', ').slice(0, 1024) || '`None`';

    const embed = new EmbedBuilder()
        .setTitle('🔕 No-Ping Role Settings')
        .setDescription(`<@&${roleId}>\n**${describeRule(rule).slice(0, 3000)}**`)
        .addFields(
            { name: `Allowlist (${rule.allowlistEnabled ? 'on' : 'off'})`, value: list(rule.allowlist) },
            { name: 'Blacklist', value: list(rule.blacklist) },
        )
        .setColor(getColor('info'))
        .setFooter({ text: 'The blacklist wins when a member is on both lists' });

    return {
        embeds: [embed],
        components: [
            roleSelect(IDS.allowlist, 'Allowlist: roles that can ping it', rule.allowlist),
            roleSelect(IDS.blacklist, 'Blacklist: roles that cannot ping it', rule.blacklist),
            new ActionRowBuilder().addComponents(
                new ButtonBuilder()
                    .setCustomId(IDS.toggle)
                    .setLabel(rule.allowlistEnabled ? 'Allowlist: On' : 'Allowlist: Off')
                    .setStyle(rule.allowlistEnabled ? ButtonStyle.Success : ButtonStyle.Secondary),
                new ButtonBuilder()
                    .setCustomId(IDS.back)
                    .setLabel('Back')
                    .setStyle(ButtonStyle.Secondary),
            ),
        ],
    };
}

export default {
    prefixOnly: false,
    async execute(interaction, config, client) {
        if (!interaction.member.permissions.has(PermissionsBitField.Flags.ManageGuild)) {
            return replyUserError(interaction, { type: ErrorTypes.PERMISSION, message: 'You need **Manage Server** permissions to manage no-ping roles.' });
        }

        const { guild, guildId } = interaction;
        await InteractionHelper.safeDefer(interaction, { flags: MessageFlags.Ephemeral });
        await InteractionHelper.safeEditReply(interaction, buildOverview(guild, await getNoPingRules(client, guild)));

        const reply = await interaction.fetchReply().catch(() => null);
        if (!reply) return;

        // The role currently being edited; null on the overview.
        let editing = null;

        const collector = reply.createMessageComponentCollector({
            filter: (i) => i.user.id === interaction.user.id && i.customId.startsWith(PREFIX),
            idle: TIMEOUT_MS,
        });

        collector.on('collect', async (component) => {
            try {
                await component.deferUpdate();
                let rules = await getNoPingRules(client, guild);

                switch (component.customId) {
                    case IDS.roles:
                        rules = await setProtectedRoles(client, guild, component.values.filter((id) => id !== guildId));
                        break;
                    case IDS.edit:
                        editing = component.values[0];
                        break;
                    case IDS.allowlist:
                        rules = await updateNoPingRule(client, guild, editing, {
                            allowlist: component.values,
                            // Picking roles turns the allowlist on; clearing it turns it off.
                            allowlistEnabled: component.values.length > 0,
                        });
                        break;
                    case IDS.blacklist:
                        rules = await updateNoPingRule(client, guild, editing, { blacklist: component.values });
                        break;
                    case IDS.toggle:
                        rules = await updateNoPingRule(client, guild, editing, {
                            allowlistEnabled: !rules[editing]?.allowlistEnabled,
                        });
                        break;
                    case IDS.back:
                        editing = null;
                        break;
                }

                if (!rules[editing]) editing = null;
                await component.editReply(editing ? buildRoleView(editing, rules[editing]) : buildOverview(guild, rules));
            } catch (error) {
                logger.error('roles_dashboard error:', error);
                await replyUserError(component, { type: ErrorTypes.UNKNOWN, message: 'Failed to update no-ping roles.' }).catch(() => {});
            }
        });

        collector.on('end', async () => {
            await InteractionHelper.safeEditReply(interaction, { components: [] }).catch(() => {});
        });
    },
};
