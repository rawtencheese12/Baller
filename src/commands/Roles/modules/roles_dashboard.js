import {
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    EmbedBuilder,
    MessageFlags,
    ModalBuilder,
    PermissionsBitField,
    RoleSelectMenuBuilder,
    StringSelectMenuBuilder,
    TextInputBuilder,
    TextInputStyle,
} from 'discord.js';
import { getColor } from '../../../config/bot.js';
import { InteractionHelper } from '../../../utils/interactionHelper.js';
import { logger } from '../../../utils/logger.js';
import { replyUserError, ErrorTypes } from '../../../utils/errorHandler.js';
import {
    MAX_MESSAGE_LENGTH,
    MAX_PROTECTED_ROLES,
    describeRule,
    getNoPingMessage,
    getNoPingRules,
    setProtectedRoles,
    updateNoPingMessage,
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
    messageToggle: `${PREFIX}message_toggle`,
    messageEdit: `${PREFIX}message_edit`,
    messagePing: `${PREFIX}message_ping`,
    messageModal: `${PREFIX}message_modal`,
    messageText: `${PREFIX}message_text`,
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

function toggleButton(customId, label, on) {
    return new ButtonBuilder()
        .setCustomId(customId)
        .setLabel(`${label}: ${on ? 'On' : 'Off'}`)
        .setStyle(on ? ButtonStyle.Success : ButtonStyle.Secondary);
}

export function buildOverview(guild, rules, message) {
    const roleIds = Object.keys(rules);
    const lines = roleIds.map((id) => `<@&${id}>: ${describeRule(rules[id])}`);

    const embed = new EmbedBuilder()
        .setTitle('🔕 No-Ping Roles')
        .setDescription(
            'Pinging a protected role, or anyone who has it, against its rules deletes the message and ' +
            `${message.enabled ? 'sends your custom message' : 'gives the author a verbal warning'}.\n\n` +
            (lines.join('\n') || '*No protected roles yet. Pick some below.*').slice(0, 3700),
        )
        .addFields({
            name: `Custom message (${message.enabled ? 'on' : 'off'}, ${message.pingUser ? 'pings the user' : 'no ping'})`,
            value: message.text.slice(0, 1024),
        })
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

    components.push(new ActionRowBuilder().addComponents(
        toggleButton(IDS.messageToggle, 'Custom message', message.enabled),
        toggleButton(IDS.messagePing, 'Ping user', message.pingUser),
        new ButtonBuilder()
            .setCustomId(IDS.messageEdit)
            .setLabel('Edit message')
            .setStyle(ButtonStyle.Primary),
    ));

    return { embeds: [embed], components };
}

function buildMessageModal(customId, text) {
    return new ModalBuilder()
        .setCustomId(customId)
        .setTitle('Custom No-Ping Message')
        .addComponents(new ActionRowBuilder().addComponents(
            new TextInputBuilder()
                .setCustomId(IDS.messageText)
                .setLabel('Message ({user} and {role} are filled in)')
                .setStyle(TextInputStyle.Paragraph)
                .setValue(text)
                .setMaxLength(MAX_MESSAGE_LENGTH)
                .setRequired(true),
        ));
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
                toggleButton(IDS.toggle, 'Allowlist', rule.allowlistEnabled),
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
        const overview = async (rules) => buildOverview(guild, rules, await getNoPingMessage(client, guildId));
        await InteractionHelper.safeEditReply(interaction, await overview(await getNoPingRules(client, guild)));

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
                // A modal has to be the first response, so this one isn't deferred.
                if (component.customId === IDS.messageEdit) {
                    const { text } = await getNoPingMessage(client, guildId);
                    const modalId = `${IDS.messageModal}_${component.id}`;
                    await component.showModal(buildMessageModal(modalId, text));
                    const submitted = await component
                        .awaitModalSubmit({ filter: (i) => i.customId === modalId, time: 300_000 })
                        .catch(() => null);
                    if (!submitted) return;

                    await submitted.deferUpdate();
                    const newText = submitted.fields.getTextInputValue(IDS.messageText).trim();
                    if (newText) await updateNoPingMessage(client, guildId, { text: newText });
                    await submitted.editReply(await overview(await getNoPingRules(client, guild)));
                    return;
                }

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
                    case IDS.messageToggle:
                    case IDS.messagePing: {
                        const key = component.customId === IDS.messageToggle ? 'enabled' : 'pingUser';
                        const current = await getNoPingMessage(client, guildId);
                        await updateNoPingMessage(client, guildId, { [key]: !current[key] });
                        break;
                    }
                    case IDS.back:
                        editing = null;
                        break;
                }

                if (!rules[editing]) editing = null;
                await component.editReply(editing ? buildRoleView(editing, rules[editing]) : await overview(rules));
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
