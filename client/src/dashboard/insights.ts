import type { Status } from "./data";

export type Focus = "urgentUnassigned" | "negativeActive" | "review";
export type Breakdown = "priority" | "sentiment" | "category";
export type Segment = { group: Focus } | { group: Breakdown; value: string };
export type Overview = {
  period: { from: string; to: string };
  total: number; resolved: number; unresolved: number;
  averageResolutionMinutes: number | null; resolutionRatePercent: number | null; resolutionTimeSamples: number;
  byStatus: Record<Status, number>; byPriority: Record<string, number>;
  bySentiment: Record<string, number>; byCategory: Record<string, number>;
  attention: Record<Focus, number>;
};
export type Agent = {
  userId: string; name: string | null; assigned: number; unresolved: number;
  resolved: number; averageResolutionMinutes: number | null;
};
export type AgentReport = { agents: Agent[]; unattributedResolutions: number };
export type ReportData = {
  stats: Overview; previous: Overview; team?: AgentReport;
  daily: { date: string; created: number; resolved: number }[];
};

export function duration(minutes: number) {
  if (minutes < 1) return "<1m";
  const rounded = Math.round(minutes);
  return rounded < 60 ? rounded + "m" : Math.floor(rounded / 60) + "h " + rounded % 60 + "m";
}

export function topics(stats: Overview, previous: Overview) {
  return Object.entries(stats.byCategory)
    .map(([key, count]) => ({ key, count, before: previous.byCategory[key] ?? 0 }))
    .sort((a, b) => b.count - a.count || a.key.localeCompare(b.key));
}

// Compare counts over equal UTC windows. Avoid interpreting a missing baseline as growth.
export function insight(stats: Overview, previous: Overview) {
  if (!stats.total) return "No tickets were created in this period.";
  const ranked = topics(stats, previous).filter(t => t.key !== "unclassified" && t.count);
  const top = ranked[0];
  if (!top) return "None of these tickets have AI labels yet.";
  const count = (n: number) => n + (n === 1 ? " ticket" : " tickets");
  const name = (value: string) => value[0]!.toUpperCase() + value.slice(1).replaceAll("_", " ");
  const increase = ranked.filter(t => t.count > t.before)
    .sort((a, b) => (b.count - b.before) - (a.count - a.before))[0];
  if (increase && previous.total > (previous.byCategory.unclassified ?? 0)) {
    return "Tickets in the " + name(increase.key) + " category rose from " + increase.before + " to " + increase.count + ".";
  }
  const ties = ranked.filter(t => t.count === top.count);
  if (ties.length > 1) return ties.length + " categories share the lead with " + count(top.count) + " each.";
  return name(top.key) + " is the most common category with " + count(top.count) + ".";
}

export function recommendation(stats: Overview) {
  const { urgentUnassigned, negativeActive, review } = stats.attention;
  if (urgentUnassigned) return "Assign high and urgent tickets first so each has an owner.";
  if (negativeActive) return "Check unresolved tickets with negative sentiment for customers who need a follow-up.";
  if (review) return "Review uncertain classifications before using them to route tickets.";
  return stats.total ? "No tickets match the three checks below." : "Choose a longer reporting period or create a ticket to see insights.";
}

export function sortAgents(agents: Agent[], field: "assigned" | "unresolved" | "resolved") {
  return [...agents].sort((a, b) => b[field] - a[field] || (a.name ?? "").localeCompare(b.name ?? ""));
}

type Cell = number | string | null;
function cell(value: Cell) {
  if (typeof value !== "string") return value ?? "";
  // User-controlled display names must remain text when opened in a spreadsheet.
  const text = /^[\s\u0000-\u001f]*[=+@-]|^[\r\n\t]/.test(value) ? "'" + value : value;
  return '"' + text.replaceAll('"', '""') + '"';
}

export function reportCsv({ stats, previous, team, daily }: ReportData) {
  const rows: Cell[][] = [["Section", "Metric", "Label", "From UTC", "To UTC", "Value", "Unit"]];
  for (const [section, data] of [["Current", stats], ["Previous", previous]] as const) {
    const add = (metric: string, label: string, value: Cell, unit = "tickets") =>
      rows.push([section, metric, label, data.period.from, data.period.to, value, unit]);
    add("Total", "", data.total);
    add("Resolved including closed", "", data.resolved);
    add("Unresolved", "", data.unresolved);
    add("Resolution rate", "", data.resolutionRatePercent, "percent");
    add("Average resolution", "", data.averageResolutionMinutes, "minutes");
    add("Resolution time samples", "", data.resolutionTimeSamples);
    for (const [metric, counts] of Object.entries({
      Status: data.byStatus, Category: data.byCategory, Priority: data.byPriority,
      Sentiment: data.bySentiment, Attention: data.attention,
    })) {
      for (const [key, value] of Object.entries(counts)) add(metric, key, value);
    }
  }
  for (const d of daily) {
    rows.push(["Activity", "Created", "", d.date, d.date, d.created, "tickets"],
      ["Activity", "Resolved", "", d.date, d.date, d.resolved, "tickets"]);
  }
  const { from, to } = stats.period;
  if (team) {
    for (const a of team.agents) {
      const name = a.name ?? "Former member";
      for (const field of ["assigned", "unresolved", "resolved"] as const) {
        rows.push(["Team", field, name, from, to, a[field], "tickets"]);
      }
      rows.push(["Team", "Average resolution", name, from, to, a.averageResolutionMinutes, "minutes"]);
    }
    rows.push(["Team", "Unattributed resolutions", "", from, to, team.unattributedResolutions, "tickets"]);
  }
  return rows.map(row => row.map(cell).join(",")).join("\r\n") + "\r\n";
}
