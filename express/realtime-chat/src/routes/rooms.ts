import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/db.js";
import { AppError } from "../lib/errors.js";
import { recentMessages } from "../lib/history.js";
import { idParams } from "../lib/validation.js";
import { requireAdmin, requireAuth } from "../middleware/auth.js";
import { presence } from "../realtime/presence.js";

// Lowercase letters, digits and dashes, like a chat channel name.
const roomBody = z.object({
  name: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9-]{1,40}$/, "Use 1 to 40 letters, digits or dashes"),
});

const historyQuery = z.object({
  before: z.coerce.number().int().positive().max(2_147_483_647).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

export const roomsRouter = Router();
roomsRouter.use(requireAuth);

// Rooms with how many users are online in each right now.
roomsRouter.get("/", async (_req, res) => {
  const rooms = await prisma.room.findMany({ orderBy: { name: "asc" } });
  res.json(rooms.map((room) => ({ ...room, online: presence.count(room.id) })));
});

// A taken name hits the unique constraint: P2002, so 409.
roomsRouter.post("/", async (req, res) => {
  const { name } = roomBody.parse(req.body);
  const room = await prisma.room.create({
    data: { name, createdBy: req.user!.id },
  });
  res.status(201).json(room);
});

// Older messages, a page at a time: pass the oldest id you have as `before`.
roomsRouter.get("/:id/messages", async (req, res) => {
  const { id } = idParams.parse(req.params);
  const { before, limit } = historyQuery.parse(req.query);
  const room = await prisma.room.findUnique({ where: { id } });
  if (!room) throw new AppError(404, "ROOM_NOT_FOUND", "Room not found");
  // One extra row tells whether there is another page.
  const messages = await recentMessages(id, limit + 1, before);
  const hasMore = messages.length > limit;
  res.json({ data: hasMore ? messages.slice(1) : messages, hasMore });
});

// Deletes the room and its messages (onDelete: Cascade).
roomsRouter.delete("/:id", requireAdmin, async (req, res) => {
  const { id } = idParams.parse(req.params);
  await prisma.room.delete({ where: { id } });
  res.status(204).end();
});
