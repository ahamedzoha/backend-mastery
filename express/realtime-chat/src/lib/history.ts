import { prisma } from "./db.js";

/** The newest `limit` messages of a room (older than `before`, if given), oldest first. */
export async function recentMessages(
  roomId: number,
  limit: number,
  before?: number,
) {
  const newestFirst = await prisma.message.findMany({
    where: { roomId, id: before ? { lt: before } : undefined },
    orderBy: { id: "desc" },
    take: limit,
  });
  return newestFirst.reverse();
}
