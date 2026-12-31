import type { Server as HttpServer } from "node:http";
import type { Server, Socket } from "socket.io";
import { z } from "zod";
import { authenticateToken } from "./middlewares/auth.middleware.js";
import { type Change, type TicketChange, authorizeInbox, inboxEvents, inboxParams, unreadCount } from "./services/notification.service.js";

const handshake = inboxParams.extend({ token: z.string().min(1).max(4096) });

function room({ organizationId, audience, recipientId }: Change["inbox"]) {
  return [organizationId, audience, recipientId].join(":");
}

export function attachNotifications(io: Server, server: HttpServer) {
  const ns = io.of("/notifications");
  ns.use(async (socket, next) => {
    try {
      const auth = handshake.parse(socket.handshake.auth);
      const inbox = await authorizeInbox(await authenticateToken(auth.token), auth);
      socket.data.inbox = inbox;
      next();
    } catch {
      next(new Error("Inbox access denied."));
    }
  });
  const pending = new WeakMap<Socket, Promise<void>>();
  function deliver(socket: Socket, change?: Change | TicketChange) {
    const previous = pending.get(socket) ?? Promise.resolve();
    pending.set(socket, previous.then(async () => {
      if (!socket.connected) return;
      const user = await authenticateToken(socket.handshake.auth.token);
      const inbox = await authorizeInbox(user, socket.data.inbox);
      if (change && "ticketId" in change) {
        if (socket.connected) socket.emit("ticket:changed", { ticketId: change.ticketId });
        return;
      }
      const count = await unreadCount(inbox);
      if (socket.connected) socket.emit("notification:update", {
        action: change?.action ?? "sync", notification: change?.notification, unreadCount: count,
      });
    }).catch(() => { socket.disconnect(true); }));
  }
  ns.on("connection", socket => {
    const inbox: Change["inbox"] = socket.data.inbox;
    void socket.join(room(inbox));
    if (inbox.audience === "staff") void socket.join(inbox.organizationId + ":staff");
    deliver(socket);
  });
  function broadcast(target: string, change: Change | TicketChange) {
    for (const id of ns.adapter.rooms.get(target) ?? []) {
      const socket = ns.sockets.get(id);
      if (socket) deliver(socket, change);
    }
  }
  function publish(change: Change) {
    broadcast(room(change.inbox), change);
  }
  function refresh(change: TicketChange) {
    broadcast(change.organizationId + ":staff", change);
    if (change.requesterId) {
      broadcast(room({ organizationId: change.organizationId, audience: "customer", recipientId: change.requesterId }), change);
    }
  }
  inboxEvents.on("change", publish);
  inboxEvents.on("ticket", refresh);
  server.once("close", () => {
    inboxEvents.off("change", publish);
    inboxEvents.off("ticket", refresh);
  });
}
