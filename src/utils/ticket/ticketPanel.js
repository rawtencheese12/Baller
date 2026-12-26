import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder } from 'discord.js';
import { getColor } from '../../config/bot.js';

export const DEFAULT_PANEL_MESSAGE = 'Click the button below to create a support ticket.';

/** Returns '#RRGGBB', or null when the input is not a hex color. */
export function parseHexColor(input) {
  const match = /^#?([0-9a-f]{6})$/i.exec(String(input ?? '').trim());
  return match ? `#${match[1].toUpperCase()}` : null;
}

export function isImageUrl(input) {
  try {
    return ['http:', 'https:'].includes(new URL(input).protocol);
  } catch {
    return false;
  }
}

// Discord only places an embed image below the text, so a top banner is its own embed.
export function buildPanelEmbeds(config) {
  const hex = parseHexColor(config.ticketPanelColor);
  const color = hex ? parseInt(hex.slice(1), 16) : getColor('info');

  const main = new EmbedBuilder()
    .setTitle('Support Tickets')
    .setDescription(config.ticketPanelMessage || DEFAULT_PANEL_MESSAGE)
    .setColor(color);
  if (config.ticketPanelThumbnail) main.setThumbnail(config.ticketPanelThumbnail);
  if (config.ticketPanelBottomBanner) main.setImage(config.ticketPanelBottomBanner);

  if (!config.ticketPanelTopBanner) return [main];
  return [new EmbedBuilder().setColor(color).setImage(config.ticketPanelTopBanner), main];
}

export function buildPanelButtonRow(config) {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('create_ticket')
      .setLabel(config.ticketButtonLabel || 'Create Ticket')
      .setStyle(ButtonStyle.Primary)
      .setEmoji('📩'),
  );
}
