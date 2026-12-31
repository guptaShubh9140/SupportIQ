import { useState } from "react";
import { ArrowUpRight, MessageSquareHeart, Sparkles, Star } from "lucide-react";
import { Button, Card } from "../components/ui";
import { label, reference } from "./data";
import { percent, responses, type FeedbackReport } from "./feedback";
import type { TicketApi } from "./ticketApi";
import { useRemote } from "./useRemote";
import "./feedback.css";

const date = (day: string) => new Date(day).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

function Trend({ daily }: Pick<FeedbackReport, "daily">) {
  const [selected, setSelected] = useState<number>();
  const current = daily[selected ?? daily.map(day => day.count > 0).lastIndexOf(true)] ?? daily[daily.length - 1]!;
  return <Card className="cs-card">
    <h2>Daily satisfaction</h2>
    <p aria-live="polite">{date(current.date)} UTC &middot; {percent(current.csat)} &middot; {responses(current.count)}</p>
    <div className="cs-plot">
      {[0, 50, 100].map(tick => <div key={tick} className="cs-guide" style={{bottom: tick + "%"}}><span>{tick}%</span></div>)}
      {daily.map((day, i) => <button key={day.date} onFocus={() => setSelected(i)} onMouseEnter={() => setSelected(i)}
        onClick={() => setSelected(i)} aria-label={date(day.date) + ", " + percent(day.csat) + ", " + responses(day.count)}>
        {day.csat !== null && <span style={{height: day.csat + "%"}} data-zero={day.csat === 0}/>}
      </button>)}
    </div>
    <div className="cs-axis"><span>{date(daily[0]!.date)}</span><span>{date(daily[daily.length - 1]!.date)}</span></div>
    <small>Gaps mean no ratings. A red mark means 0% satisfied.</small>
  </Card>;
}

export function FeedbackPanel({ api, days, version, open }: {
  api: TicketApi; days: number; version: number; open: (id: string) => void;
}) {
  const [page, setPage] = useState(1);
  const { data, error, retry } = useRemote(() => api.feedback(days, page), [api, days, page], 0, version);
  if (error) return <Card className="cs-card"><p role="alert">{error}</p><Button onClick={retry}>Retry</Button></Card>;
  if (!data) return <p role="status">Loading customer feedback...</p>;
  if (!data.count) return <Card className="cs-card cs-empty">
    <MessageSquareHeart size={31} color="var(--purple)"/><h2>No ratings in this period</h2>
    <p>Customers can rate resolved or closed requests in the customer portal. Try a longer date range to see earlier feedback.</p>
  </Card>;
  return <>
    <div className="cs-row">
      <p>Feedback submitted {data.period.from} to {data.period.to} UTC</p>
      <small>CSAT is the share of responses with 4 or 5 stars.</small>
    </div>
    <div className="cs-grid">
      <Card className="cs-card">
        <h2>Customer satisfaction</h2>
        <div className="cs-score"><strong>{percent(data.csat)}</strong>
          <div><b>{data.average} / 5 average</b><p>{data.satisfied} satisfied out of {responses(data.count)}</p></div>
        </div>
        {data.ratings.map(r => <div key={r.rating} className="cs-bar">
          {r.rating}<Star aria-hidden="true" size={15} className="cs-filled"/>
          <progress aria-label={r.rating + " star ratings"} max={data.count} value={r.count}/><b>{r.count}</b>
        </div>)}
      </Card>
      <Trend daily={data.daily}/>
      <Card className="cs-card">
        <h2>Agent performance</h2><p>Credited to the person who resolved each request.</p>
        <div className="cs-table"><table>
          <thead><tr><th>Resolver</th><th>Ratings</th><th>Avg. / 5</th><th>CSAT</th></tr></thead>
          <tbody>{data.agents.map(agent => <tr key={agent.userId ?? "unknown"}>
            <td>{agent.name}</td><td>{agent.count}</td><td>{agent.average}</td><td>{percent(agent.csat)}</td>
          </tr>)}</tbody>
        </table></div>
      </Card>
      <Card className="cs-card">
        <h2 className="flex gap-2 items-center"><Sparkles size={17} color="var(--purple)"/>AI comment sentiment</h2>
        <p>Estimated from comments alone. Uncertain results need review.</p>
        {data.tones.map(t => <div key={t.tone} className="cs-tone">
          <i data-tone={t.tone}/>{label(t.tone)}<b>{t.count}</b></div>)}
      </Card>
    </div>
    <Card className="cs-card">
      <div className="cs-row"><h2>Recent feedback</h2><p>{responses(data.count)}</p></div>
      {data.responses.map(row => <article className="cs-item" key={row.id}>
        <div className="cs-row">
          <button onClick={() => open(row.id)}>{reference(row.id)} &middot; {row.subject}<ArrowUpRight size={15}/></button>
          <span>{date(row.submittedAt)} &middot; {row.rating} / 5 <Star size={15} className="cs-filled"/></span>
        </div>
        {row.comment ? <><p className="cs-quote">{row.comment}</p>
          <small>AI sentiment &middot; {row.needsReview ? "Uncertain - review comment" : label(row.sentiment ?? "uncertain")}</small></> :
          <small>No comment</small>}
      </article>)}
      {data.pagination.totalPages > 1 && <div className="ticket-pager">
        <span>Page {page} of {data.pagination.totalPages}</span>
        <Button disabled={page === 1} onClick={() => setPage(page - 1)}>Previous</Button>
        <Button disabled={page >= data.pagination.totalPages} onClick={() => setPage(page + 1)}>Next</Button>
      </div>}
    </Card>
  </>;
}
