export type MemberRole = "agent" | "admin";
export type Role = "owner" | MemberRole;
export type Workspace = {
  id: string; name: string; description: string; slug: string; role: Role; archivedAt: string | null;
};
export type Account = { name: string; email: string; isActive: boolean };
export type Owner = { userId: string; role: "owner"; user: Account | null };
export type Member = { id: string; userId: string; email: string; role: MemberRole; user: Account | null };
export type Invitation = {
  id: string; email: string; role: MemberRole; status: "pending" | "expired"; expiresAt: string;
};

export const roleNames = { owner: "Owner", admin: "Admin", agent: "Agent" };

export function permissions(role: Role) {
  const owner = role === "owner";
  const manager = owner || role === "admin";
  return {
    manageWorkspace: owner,
    changeRoles: owner,
    viewTeam: manager,
    viewAnalytics: manager,
    manageTickets: manager,
    manage: (target: Role) => target === "agent" ? manager : target === "admin" && owner,
  };
}

export function slugFor(name: string) {
  return name.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 63).replace(/^-|-$/g, "");
}

export function selectWorkspace(items: Workspace[], preferred: string) {
  const active = items.filter(item => !item.archivedAt);
  return active.find(item => item.id === preferred) ?? active[0];
}
