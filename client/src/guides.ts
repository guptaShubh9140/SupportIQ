import { ChartNoAxesCombined, MessagesSquare, Rocket, Sparkles, Ticket, Users } from "lucide-react";

export const topics = [
  {
    title: "Getting started", icon: Rocket, color: "bg-violet-100 text-violet-600",
    guides: [
      ["What is SupportIQ?", "SupportIQ helps a team handle customer questions in a shared ticket queue. Each ticket keeps the original request, replies and status together.", "Customers follow their own requests. Agents work on tickets, while owners and admins can assign work and review team reports."],
      ["How do I create a ticket?", "Sign in with your customer account and submit a short subject and a description. Include what you expected, what happened and any error message.", "Leave out passwords, verification codes and payment details. Keep the ticket ID so you can follow up on the same conversation."],
      ["How does a support request work?", "New requests start as open. An agent can claim the ticket, investigate and ask for more information.", "Reply on the same ticket so the team has the full context. A resolved ticket can be closed once work is complete."],
    ],
  },
  {
    title: "Ticket management", icon: Ticket, color: "bg-blue-100 text-blue-600",
    guides: [
      ["What do ticket statuses mean?", "Open means the request has been received. In progress means someone is working on it. Pending means the team is waiting for more information or another action.", "Resolved means the issue has been addressed. Closed tickets are read-only until an owner or admin reopens them."],
      ["How do I assign a ticket?", "An owner or admin can assign a ticket to an active team member. An agent can claim an unassigned ticket before replying.", "Changing the assignee transfers responsibility for follow-up. It preserves the conversation history."],
      ["How is ticket priority set?", "SupportIQ estimates priority from the subject and description. Possible levels are low, medium, high and urgent.", "An owner or admin can set priority manually. Later changes to the description preserve that decision."],
    ],
  },
  {
    title: "AI tools", icon: Sparkles, color: "bg-fuchsia-100 text-fuchsia-600",
    guides: [
      ["How do AI reply suggestions work?", "Owners, admins and the assigned agent can request a draft in a professional, friendly or empathetic tone. Local mode uses templates. With OpenAI enabled, the model uses the ticket and recent public replies.", "Internal notes stay out of the draft request. Read the suggestion, verify facts and edit it before sending. Generating a draft never sends it to a customer."],
      ["How are tickets classified?", "The local classifier compares the subject and description with short English examples to estimate category, priority and sentiment.", "A weak or ambiguous match is flagged for review. Check unusual language, mixed requests and urgent issues carefully."],
      ["Why did I receive a template?", "Templates are the default when no external model is enabled. They also provide a starting point if the provider is unavailable.", "Personalize the text with details from the public conversation and avoid asking for information the customer already provided."],
    ],
  },
  {
    title: "Team & access", icon: Users, color: "bg-emerald-100 text-emerald-700",
    guides: [
      ["What are the team roles?", "An owner manages the organization and its team. Admins manage daily support work and agent access. Agents can view the queue and work on tickets assigned to them.", "These roles are specific to each organization. A role in one organization grants no access to another."],
      ["Who can invite team members?", "Owners can invite admins or agents. Admins can invite agents. Use the email associated with the account that will accept the invitation.", "Only send the invitation to the intended recipient. Revoke an unused invitation if the address is wrong."],
      ["Why can't I access a ticket?", "Check the organization and the account you signed in with. Customers can access tickets linked to their own account.", "A matching email address alone does not grant access. Staff need an active role in the organization."],
    ],
  },
  {
    title: "Conversations", icon: MessagesSquare, color: "bg-orange-100 text-orange-600",
    guides: [
      ["Who can see internal notes?", "Only staff with access to the ticket can see internal notes. Use notes for handoffs or internal discussion.", "Use a public reply to share an update with the customer. Check which type of message you are sending before posting."],
      ["When will I get a notification?", "Customers receive notifications for staff replies and status changes on their linked tickets. Staff receive alerts for new tickets, assignments and relevant updates.", "Your own actions do not trigger alerts for you. Marking a notification as read updates your other connected tabs."],
      ["How can I follow up on a ticket?", "Reply in the existing conversation with any new details. Include the steps you tried and whether the problem is still happening.", "A closed ticket must be reopened by an owner or admin before it can receive a new reply."],
    ],
  },
  {
    title: "Reports & analytics", icon: ChartNoAxesCombined, color: "bg-cyan-100 text-cyan-700",
    guides: [
      ["How is resolution rate calculated?", "The overview counts tickets created during the selected dates. It divides the number currently resolved or closed by the total number created.", "For example, 15 resolved or closed tickets out of 20 gives a 75% resolution rate. The rate is unavailable when no tickets were created."],
      ["Why do daily totals differ from the overview?", "Daily trends count when tickets were created and when they were resolved. A ticket from last month resolved today contributes to today's resolutions.", "The overview starts with tickets created in the selected date range. Reports use UTC calendar days."],
      ["Who receives credit for a resolution?", "The person who resolves the ticket receives credit. A later reassignment does not change that record.", "Reopening clears the previous resolution. Older records with no recorded resolver appear as unattributed."],
    ],
  },
] as const;

export const articles = topics.flatMap(topic => topic.guides.map(([title, ...paragraphs]) => ({
  topic: topic.title, title, paragraphs,
})));
export type Article = typeof articles[number];
