// Shared rule for Discord tickets whose channel may have been deleted by hand.
// Only a definite "Unknown Channel" (HTTP 404) frees a ticket; any other
// answer (200, 403, 5xx, network error) keeps it open to avoid duplicates.

export type ChannelState = "exists" | "deleted" | "unknown";

export function classifyChannelStatus(status: number): ChannelState {
  if (status >= 200 && status < 300) return "exists";
  if (status === 404) return "deleted";
  return "unknown";
}

export const DELETED_CHANNEL_CLOSER = "système (salon supprimé)";

type OpenTicket = { id: string; channel_id: string };

/**
 * Checks each open ticket's channel. Tickets whose channel is gone are
 * passed to `markClosed`. Returns the tickets that still block a new opening.
 */
export async function reconcileOpenTickets<T extends OpenTicket>(
  tickets: T[],
  checkChannel: (channelId: string) => Promise<number>,
  markClosed: (ids: string[]) => Promise<void>,
): Promise<T[]> {
  const blocking: T[] = [];
  const deleted: string[] = [];
  for (const t of tickets) {
    let status = 0;
    try { status = await checkChannel(t.channel_id); } catch { status = 0; }
    if (classifyChannelStatus(status) === "deleted") deleted.push(t.id);
    else blocking.push(t);
  }
  if (deleted.length) await markClosed(deleted);
  return blocking;
}
