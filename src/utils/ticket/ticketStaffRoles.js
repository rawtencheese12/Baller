export const MAX_TICKET_STAFF_ROLES = 10;

/** Configured staff role IDs, including servers saved with the old single-role field. */
export function getTicketStaffRoleIds(config) {
  if (Array.isArray(config?.ticketStaffRoleIds)) return config.ticketStaffRoleIds;
  return config?.ticketStaffRoleId ? [config.ticketStaffRoleId] : [];
}

export function setTicketStaffRoleIds(config, roleIds) {
  config.ticketStaffRoleIds = [...roleIds];
  config.ticketStaffRoleId = roleIds[0] ?? null;
}
