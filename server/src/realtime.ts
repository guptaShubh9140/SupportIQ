import { attachNotifications } from "./notification-socket.js";
import type { Server as HttpServer } from "node:http";
import { Server, type Socket } from "socket.io";
import { z } from "zod";
import { env } from "./config/env.js";
import { hasPlatformPermission } from "./config/permissions.js";
import { hasOrganizationPermission } from "./config/organization-permissions.js";
import { authenticateToken } from "./middlewares/auth.middleware.js";
import { resolveMembership } from "./middlewares/organization.middleware.js";
import { Organization } from "./models/organization.model.js";
import type { TicketMessage } from "./models/ticket-message.model.js";
import { accessibleTicket, conversationEvents, messageBody, postMessage, view } from "./services/conversation.service.js";
import { ApiError } from "./utils/api-error.js";
import { ticketId } from "./validators/ticket.validator.js";

const subscription = z.strictObject({
  token: z.string().min(1).max(4096),
  organizationId: ticketId.toLowerCase(),
  ticketId: ticketId.toLowerCase(),
  audience: z.enum(["staff", "customer"]),
});
type Subscription = z.infer<typeof subscription>;
type Saved = InstanceType<typeof TicketMessage>;

async function actorFor({ token, organizationId, audience }: Subscription) {
  const user = await authenticateToken(token);
  if (audience === "staff" && hasPlatformPermission(user.platformRole, "organizations:manage")) {
    const ctx = await resolveMembership(user._id, organizationId);
    if (!ctx.organization.archivedAt && hasOrganizationPermission(ctx.role, "tickets:work")) return ctx;
  }
  if (audience === "customer" && await Organization.exists({ _id: organizationId, archivedAt: null })) {
    return { organizationId, requesterId: user._id };
  }
  throw new ApiError(403, "FORBIDDEN", "Ticket access denied.");
}

async function authorize(sub: Subscription) {
  const actor = await actorFor(sub);
  await accessibleTicket(actor, sub.ticketId);
}

function listen(socket: Socket, sub: Subscription) {
  let reset = 0;
  let count = 0;
  for (const kind of ["reply", "note"] as const) {
    socket.on("ticket:" + kind, async (input: unknown, ack: unknown) => {
      if (typeof ack !== "function") return;
      if (Date.now() >= reset) {
        reset = Date.now() + env.RATE_LIMIT_WINDOW_MS;
        count = 0;
      }
      if (++count > env.RATE_LIMIT_MAX) return ack({ ok: false, code: "RATE_LIMIT_EXCEEDED" });
      const parsed = messageBody.safeParse(input);
      if (!parsed.success) return ack({ ok: false, code: "INVALID_MESSAGE" });
      try {
        const actor = await actorFor(sub);
        const message = await postMessage(actor, sub.ticketId, kind, parsed.data.body);
        ack({ ok: true, message });
      } catch (error) {
        ack({ ok: false, code: error instanceof ApiError ? error.code : "SEND_FAILED" });
      }
    });
  }
}

export function attachRealtime(server: HttpServer) {
  const io = new Server(server, {
    cors: { origin: env.CLIENT_ORIGIN },
    allowRequest: (req, done) => done(null, !req.headers.origin || req.headers.origin === env.CLIENT_ORIGIN),
    maxHttpBufferSize: env.BODY_LIMIT_KB * 1024,
    serveClient: false,
  });
  attachNotifications(io, server);
  io.use(async (socket, next) => {
    try {
      const sub = subscription.parse(socket.handshake.auth);
      await authorize(sub);
      socket.data.sub = sub;
      next();
    } catch {
      next(new Error("Ticket access denied."));
    }
  });
  io.on("connection", socket => {
    const sub: Subscription = socket.data.sub;
    void socket.join(sub.organizationId + ":" + sub.ticketId);
    listen(socket, sub);
  });

  // Recheck sessions and membership in delivery order, even for long-lived connections.
  const pending = new WeakMap<Socket, Promise<void>>();
  function publish(message: Saved) {
    const room = message.organizationId.toString() + ":" + message.ticketId.toString();
    for (const id of io.sockets.adapter.rooms.get(room) ?? []) {
      const socket = io.sockets.sockets.get(id);
      if (!socket) continue;
      const sub: Subscription = socket.data.sub;
      const staff = sub.audience === "staff";
      if (!staff && message.kind === "note") continue;
      const previous = pending.get(socket) ?? Promise.resolve();
      pending.set(socket, previous.then(async () => {
        if (!socket.connected) return;
        await authorize(sub);
        if (socket.connected) socket.emit("ticket:message", view(message, staff));
      }).catch(() => { socket.disconnect(true); }));
    }
  }
  conversationEvents.on("saved", publish);
  server.once("close", () => conversationEvents.off("saved", publish));
  return io;
}
