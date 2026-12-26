import { SlashCommandBuilder } from 'discord.js';
import builder from './modules/embed_builder.js';
import dashboard from './modules/embed_dashboard.js';

export default {
    slashOnly: true,
    data: new SlashCommandBuilder()
        .setName('embed')
        .setDescription('Build embeds and control who can use the builder')
        // Access is checked per subcommand: a Discord-level default would hide the command from the allowed roles.
        .setDMPermission(false)
        .addSubcommand((subcommand) =>
            subcommand
                .setName('builder')
                .setDescription('Build and post a fully custom embed with live preview'),
        )
        .addSubcommand((subcommand) =>
            subcommand
                .setName('dashboard')
                .setDescription('Choose which roles can use the embed builder'),
        ),

    async execute(interaction, config, client) {
        const handler = interaction.options.getSubcommand() === 'dashboard' ? dashboard : builder;
        return handler.execute(interaction, config, client);
    },
};
