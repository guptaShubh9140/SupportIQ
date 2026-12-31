import { useMemo, useState } from "react";
import { ChatSettings } from "../chat/ChatSettings";
import { MessagesSquare, ArrowUpRight, BookOpen, ChevronLeft, ChevronRight, FileText, Plus, RefreshCw, Search, Sparkles } from "lucide-react";
import { Button, Card, Select } from "../components/ui";
import { useAction } from "../workspaces/Actions";
import type { WorkspaceApi } from "../workspaces/api";
import { elapsed } from "./data";
import { knowledgeApi, type Answer, type KnowledgeApi } from "./knowledge";
import { KnowledgeEditor } from "./KnowledgeEditor";
import { Sources } from "./Sources";
import { useRemote } from "./useRemote";
import "./knowledge.css";

function Ask({ api, cloud, open }: { api: KnowledgeApi; cloud?: boolean; open: (id: string) => void }) {
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState<Answer>();
  const action = useAction();
  const ready = cloud !== undefined && question.trim().length >= 2 && !action.busy;
  return <Card className="kb-ask">
    <h2><span className="kb-symbol"><Sparkles size={20}/></span>Ask the knowledge base</h2>
    <p>Search published articles for a suggested answer and check the sources.</p>
    <form onSubmit={event => {
      event.preventDefault();
      if (ready) void action.run(async () => {
        setAnswer(undefined);
        setAnswer(await api.ask(question));
      });
    }}>
      <textarea aria-label="Ask a question" rows={3} maxLength={800} value={question} disabled={action.busy}
        placeholder="How can I download an invoice?" onChange={e => { setQuestion(e.target.value); setAnswer(undefined); }}/>
      <div className="kb-actions">
        <small>{cloud === undefined ? "Checking search mode..." : cloud ? "OpenAI enabled" : "Local search"}</small>
        <Button variant="primary" type="submit" disabled={!ready}>{action.busy ? "Searching..." : "Ask"}<ArrowUpRight size={16}/></Button>
      </div>
    </form>
    {action.error && <div role="alert" className="ws-error">{action.error}</div>}
    {answer && <div className="kb-answer" aria-live="polite">
      {answer.degraded && <small>{answer.source === "openai" ? "Used local search for this AI answer." : "AI service unavailable. Showing local results."}</small>}
      {answer.source === "none" ? <p>No matching answer found. Try more specific words or check your published articles.</p> : <>
        <strong>{answer.source === "openai" ? "AI answer" : "Best matching passage"}</strong>
        <div className="whitespace-pre-wrap wrap-anywhere my-3">{answer.answer}</div>
        <small>{answer.source === "openai" ? "Check the cited passages before using this answer." : "Source and related passages"}</small>
        <Sources sources={answer.sources} open={open}/>
      </>}
    </div>}
  </Card>;
}

export function KnowledgeBase({ client, orgId, manager }: { client: WorkspaceApi; orgId: string; manager: boolean }) {
  const api = useMemo(() => knowledgeApi(client, orgId), [client, orgId]);
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("All articles");
  const [page, setPage] = useState(1);
  const [widget, setWidget] = useState(false);
  const [editing, setEditing] = useState("");
  const [notice, setNotice] = useState("");
  const [version, setVersion] = useState(0);
  const { data, error, retry } = useRemote(() => api.list(q, status === "All articles" ? "" : status.toLowerCase(), page),
    [api, q, status, page, version], q ? 220 : 0);
  const cloud = data ? data.provider === "openai" : undefined;
  const open = (id: string) => { setNotice(""); setEditing(id); };
  const create = <Button disabled={!data} variant="primary" onClick={() => open("new")}><Plus size={17}/>New article</Button>;
  return <>
    <div className="page-title">
      <div><h1>Knowledge base</h1><p>Shared guidance for support replies</p></div>
      <div className="page-tools">
        <Button variant="icon" aria-label="Refresh articles" onClick={() => { setNotice(""); retry(); }}><RefreshCw/></Button>
        {manager && <Button onClick={() => setWidget(true)}><MessagesSquare size={16}/>Chat widget</Button>}
        {manager && create}
      </div>
    </div>
    {notice && <div role="status" className="kb-notice">{notice}</div>}
    <div className="kb-layout">
      <Card className="kb-list">
        <div className="kb-actions">
          <h2>Articles {data && <span>{data.total}</span>}</h2>
          {manager && <Select label="Article status" value={status} options={["All articles", "Published", "Draft"]}
            change={v => { setStatus(v); setPage(1); }}/>}
        </div>
        <label className="kb-search"><Search size={16}/>
          <input aria-label="Search articles" value={q} placeholder="Search titles and content" maxLength={140}
            onChange={e => { setQ(e.target.value); setPage(1); }}/>
        </label>
        {error ? <div role="alert">{error}<Button onClick={retry}>Retry</Button></div> :
          !data ? <p role="status">Loading articles...</p> :
          data.articles.length === 0 ? <div className="kb-empty">
            <span className="kb-symbol"><BookOpen size={24}/></span>
            {q || status !== "All articles" ? <><h3>No articles match</h3>
              <Button variant="link" onClick={() => { setQ(""); setStatus("All articles"); setPage(1); }}>Clear filters</Button></> :
              <><h3>{manager ? "Create your first article" : "No published articles yet"}</h3>
                <p>{manager ? "Write a guide or import a text file. Publish it to use it in search and ticket drafts." :
                  "An owner or admin can publish guides for your team."}</p></>}
          </div> : data.articles.map(article =>
            <button key={article.id} className="kb-row" onClick={() => open(article.id)}>
              <span className="kb-symbol"><FileText size={18}/></span>
              <span className="min-w-0"><strong>{article.title}</strong>
                <small>Updated {elapsed(article.updatedAt)}
                  {article.chatEnabled && " / Public chat"}
                  {article.status === "published" && (article.index === "semantic" && cloud ? " / Semantic search" : " / Local search")}</small>
              </span>
              <span className="kb-state" data-status={article.status}>{article.status === "published" ? "Published" : "Draft"}</span>
              <ChevronRight size={15}/>
            </button>)}
        {data && data.pages > 1 && <div className="kb-actions mt-4">
          <Button variant="icon" aria-label="Previous articles" disabled={page <= 1} onClick={() => setPage(page - 1)}><ChevronLeft/></Button>
          <small>Page {page} of {data.pages}</small>
          <Button variant="icon" aria-label="Next articles" disabled={page >= data.pages} onClick={() => setPage(page + 1)}><ChevronRight/></Button>
        </div>}
      </Card>
      <Ask key={version} api={api} cloud={cloud} open={open}/>
    </div>
    {widget && <ChatSettings client={client} orgId={orgId} close={() => setWidget(false)}/>}
    {editing && <KnowledgeEditor api={api} id={editing} manager={manager} cloud={!!cloud}
      close={() => setEditing("")} done={message => {
        setEditing(""); setPage(1); setQ(""); setStatus("All articles"); setNotice(message); setVersion(v => v + 1);
      }}/>}
  </>;
}
