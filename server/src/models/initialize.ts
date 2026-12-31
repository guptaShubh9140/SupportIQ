import { initializeWorkflows } from "./workflow.model.js";
import { initializeAdminLog } from "./admin-event.model.js";
import { initializeEmailModels } from "./email.model.js";
import { initializeNotificationModel } from "./notification.model.js";
import { initializeUserModel } from "./user.model.js";
import { initializeSessionModel } from "./session.model.js";
import { initializeOrganizationModel } from "./organization.model.js";
import { initializeMembershipModel } from "./organization-membership.model.js";
import { initializeBilling } from "./billing.model.js";
import { initializeChatModel } from "./chat.model.js";
import { initializeKnowledgeModel } from "./knowledge.model.js";
import { initializeTicketModel } from "./ticket.model.js";
import { initializeTicketMessageModel } from "./ticket-message.model.js";

export async function initializeModels(step: (message: string) => void = () => {}) {
  step("Could not initialize authentication collections or indexes.");
  await initializeUserModel();
  await initializeSessionModel();
  step("Could not initialize organization collection or indexes.");
  await initializeOrganizationModel();
  step("Could not initialize organization membership collection or indexes.");
  await initializeMembershipModel();
  step("Could not initialize tickets or indexes.");
  await initializeTicketModel();
  await initializeTicketMessageModel();
  step("Could not initialize the knowledge base or indexes.");
  await initializeKnowledgeModel();
  step("Could not initialize support chat.");
  await initializeChatModel();
  step("Could not initialize billing or usage indexes.");
  await initializeBilling();
  step("Could not initialize admin history.");
  await initializeAdminLog();
  await initializeNotificationModel();
  step("Could not initialize workflow rules.");
  await initializeWorkflows();
  step("Could not initialize email collections or indexes.");
  await initializeEmailModels();
}
