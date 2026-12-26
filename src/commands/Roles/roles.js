import { SlashCommandBuilder, PermissionFlagsBits } from 'discord.js';
import dashboard from './modules/roles_dashboard.js';

export default {
    data: new SlashCommandBuilder()
        .setName('roles')
        .setDescription('Manage role rules.')
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
        .setDMPermission(false)
        .addSubcommand((subcommand) =>
            subcommand
                .setName('dashboard')
                .setDescription('Choose roles that cannot be pinged, with allowlists and blacklists.'),
        ),

    async execute(interaction, config, client) {
        return dashboard.execute(interaction, config, client);
    },
};
