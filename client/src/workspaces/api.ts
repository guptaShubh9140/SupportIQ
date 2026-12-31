import type { Invitation, Member, MemberRole, Owner, Workspace } from "./model";

type Page = { pagination: { totalPages: number } };
type OrganizationResult = { organization: Workspace };

const errors: Record<string, string> = {
  INVALID_EMAIL_CODE: "Check the six-digit code or request a new one.",
  CODE_COOLDOWN: "Wait a minute before requesting another code.",
  CODE_UNAVAILABLE: "Could not send a code. Wait a minute and try again.",
  CODE_UNNECESSARY: "Refresh your email settings before continuing.",
  EMAIL_DISABLED: "Email is disabled on this server.",
  ARTICLE_NOT_FOUND: "This article is no longer available. Refresh the list.",
  ARTICLE_CHANGED: "Someone changed this article. Copy your edits and reopen it before saving.",
  INVALID_ATTACHMENT: "Choose a non-empty PNG, JPEG, WebP, PDF or UTF-8 text file with the correct extension.",
  ATTACHMENT_LIMIT: "Choose up to 3 files, 5 MB each and 10 MB combined.",
  PAYLOAD_TOO_LARGE: "The upload is too large. Choose smaller files.",
  ATTACHMENT_NOT_FOUND: "This file is unavailable.",
  ATTACHMENT_UNAVAILABLE: "File storage is unavailable. Please try again later.",
  INBOX_NOT_FOUND: "This inbox is no longer available.",
  NOTIFICATION_NOT_FOUND: "This notification is no longer available.",
  TICKET_NOT_FOUND: "This ticket is no longer available.",
  TICKET_CHANGED: "Someone updated this ticket. Reload it and try again.",
  TICKET_CLOSED: "This ticket has been closed. Reopen it before editing.",
  INVALID_TRANSITION: "Resolve this ticket before closing it.",
  RULE_ORDER: "That position is in use. Choose another number from 1 to 100.",
  RULE_CHANGED: "This rule changed. Refresh the list and reopen it.",
  INVALID_ASSIGNEE: "Choose an active member of this workspace.",
  REQUESTER_LINKED: "This email belongs to a linked customer account.",
  DUPLICATE_RESOURCE: "That workspace ID is taken. Choose a different one.",
  VALIDATION_ERROR: "Check the details you entered and try again.",
  INVALID_ACCESS_TOKEN: "Your session expired. Reload and sign in again.",
  INVITATION_NOT_FOUND: "This invitation is unavailable. Check the code, its expiry and the invited email.",
  OWNER_ALREADY_MEMBER: "The workspace owner already has access.",
  INVITATION_EXISTS: "This email already belongs to a member or has a pending invitation.",
  ORGANIZATION_NOT_FOUND: "You no longer have access to this workspace.",
  PLAN_LIMIT: "Monthly AI request limit reached. Ask the workspace owner to review Billing.",
  BILLING_OPEN: "Cancel the subscription or pending checkout in Billing before archiving.",
  BILLING_CHANGED: "The subscription changed. Refresh billing before continuing.",
  BILLING_OFF: "Checkout is disabled.",
  BILLING_CATALOG: "The Razorpay plan price or interval differs. Check the server configuration.",
  BILLING_PROVIDER: "Razorpay could not confirm this request. Refresh billing to check its status.",
  PAYMENT_SIGNATURE: "Payment verification failed. Refresh billing before trying again.",
  PLATFORM_ARCHIVED: "Contact platform support to restore this workspace.",
  ORGANIZATION_ARCHIVED: "Restore the workspace before making changes.",
  MEMBER_NOT_FOUND: "This member is no longer available. Refresh the team list.",
  FORBIDDEN: "Your role does not allow this action.",
  RATE_LIMIT_EXCEEDED: "Too many requests. Please wait a moment and try again.",
};

export class ConnectionError extends Error {}

export const errorMessage = (error: unknown) => error instanceof Error ? error.message : "Please try again.";

export function workspaceApi(token: string, onAccessChange: () => void) {
  async function request<T>(path: string, method = "GET", body?: object, base: "organizations" | "customer/organizations" | "notifications" = "organizations", binary = false): Promise<T> {
    const multipart = body instanceof FormData;
    const response = await fetch("/api/" + base + path, {
      method, signal: AbortSignal.timeout(multipart ? 95000 : binary ? 30000 : (path.endsWith("/suggest-reply") || path.includes("/knowledge") || path.includes("/billing")) ? 37000 : 15000),
      headers: { Authorization: "Bearer " + token, ...(body && !multipart && { "Content-Type": "application/json" }) },
      body: multipart ? body : JSON.stringify(body),
    }).catch(() => { throw new ConnectionError("Could not reach SupportIQ. Check your connection and try again."); });
    if (binary && response.ok) return await response.blob() as T;
    const result = await response.json().catch(() => null);
    if (!response.ok || !result?.success) {
      if ((path.startsWith("/") && response.status === 403) || ["ORGANIZATION_NOT_FOUND", "ORGANIZATION_ARCHIVED", "INBOX_NOT_FOUND"].includes(result?.code)) {
        onAccessChange();
      }
      if (response.status === 401) throw new Error("Session expired. Reload to sign in again.");
      throw new Error(errors[result?.code] ?? "Could not complete the request. Please try again.");
    }
    return result.data;
  }

  async function collect<T extends Page, R>(path: string, rows: (data: T) => R[]) {
    const get = (page: number) => request<T>(path + "?limit=100&page=" + page);
    const first = await get(1);
    const items = rows(first);
    for (let i = 2; i <= first.pagination.totalPages; i++) items.push(...rows(await get(i)));
    return { first, items };
  }

  return {
    request,
    async assignees(id: string) {
      const { first, items } = await collect("/" + id + "/members", (p: Page & { owner: Owner; members: Member[] }) => p.members);
      return [first.owner, ...items].flatMap(m => m.user?.isActive
        ? [{ id: m.userId, name: m.user.name, email: m.user.email, role: m.role }] : []);
    },
    async list() {
      const result = await collect("", (page: Page & { organizations: Workspace[] }) => page.organizations);
      return result.items;
    },
    create: (name: string, slug: string, description: string) =>
      request<OrganizationResult>("", "POST", { name, slug, description }),
    update: (id: string, name: string, description: string) =>
      request<OrganizationResult>("/" + id, "PATCH", { name, description }),
    archive: (id: string, archived: boolean) =>
      request<OrganizationResult>("/" + id + (archived ? "/archive" : "/restore"), "PATCH"),
    join: (code: string) => request<OrganizationResult>("/invitations/accept", "POST", { token: code }),
    async team(id: string) {
      const [members, invites] = await Promise.all([
        collect("/" + id + "/members", (p: Page & { owner: Owner; members: Member[] }) => p.members),
        collect("/" + id + "/invitations", (p: Page & { invitations: Invitation[] }) => p.invitations),
      ]);
      return { owner: members.first.owner, members: members.items, invitations: invites.items };
    },
    invite: (id: string, email: string, role: MemberRole) =>
      request<{ invitation: Invitation; invitationToken: string }>("/" + id + "/invitations", "POST", { email, role }),
    revoke: (id: string, inviteId: string) =>
      request<void>("/" + id + "/invitations/" + inviteId, "DELETE"),
    changeRole: (id: string, memberId: string, role: MemberRole) =>
      request<void>("/" + id + "/members/" + memberId, "PATCH", { role }),
    remove: (id: string, memberId: string) =>
      request<void>("/" + id + "/members/" + memberId, "DELETE"),
  };
}

export type WorkspaceApi = ReturnType<typeof workspaceApi>;
