import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowUp, BookOpen, Bot, Download, Headphones, MessageCircle, RotateCcw, X } from "lucide-react";
import { chatApi, ChatExpired, ChatUnavailable, type ChatState, type Config, type Outgoing } from "./api";
import "./chat.css";

type Props = { orgId: string; access?: string; storageKey?: string; close?: () => void; standalone?: boolean };
const empty: ChatState = { turns: [], messages: [] };
const message = (error: unknown) => error instanceof Error ? error.message : "Something went wrong. Please retry.";

function readToken(key?: string) {
  try { return key && sessionStorage.getItem(key) || ""; } catch { return ""; }
}

export function PortalChat({ orgId, access, userId }: { orgId: string; access: string; userId: string }) {
  const [enabled, setEnabled] = useState(false);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    let active = true;
    void chatApi(orgId, access).config().then(() => { if (active) setEnabled(true); })
      .catch(() => { if (active) setEnabled(false); });
    return () => { active = false; };
  }, [orgId, access]);
  if (!enabled) return null;
  return <div className="siq-launch">
    {open ? <SupportChat orgId={orgId} access={access} storageKey={"user:" + userId} close={() => setOpen(false)}/> :
      <button type="button" aria-label="Open support chat" onClick={() => setOpen(true)}><MessageCircle size={21}/>Chat with us</button>}
  </div>;
}

export function SupportChat({ orgId, storageKey, access, close, standalone }: Props) {
  const api = useMemo(() => chatApi(orgId, access), [orgId, access]);
  const key = storageKey && "supportiq:chat:" + orgId + ":" + storageKey;
  const token = useRef(readToken(key));
  const [config, setConfig] = useState<Config>();
  const [chat, setChat] = useState<ChatState>(empty);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [offline, setOffline] = useState(false);
  const [expired, setExpired] = useState(false);
  const [retry, setRetry] = useState(0);
  const [pending, setPending] = useState<Outgoing>();
  const [reset, setReset] = useState(false);
  const log = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const ticket = chat.ticket;
  const closed = ticket?.status === "closed";

  function remember(value: string) {
    token.current = value;
    if (key) {
      try { if (value) sessionStorage.setItem(key, value); else sessionStorage.removeItem(key); }
      catch { /* Embedded browsers can block storage. The current frame still works. */ }
    }
  }

  function fail(err: unknown) {
    setError(message(err));
    if (err instanceof ChatExpired || err instanceof ChatUnavailable) setExpired(true);
  }

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      try {
        const result = await api.config();
        const state = token.current ? await api.read(token.current) : empty;
        if (active) { setChat(state); setConfig(result); setError(""); }
      } catch (err) { if (active) fail(err); }
      finally { if (active) setLoading(false); }
    }
    void load();
    return () => { active = false; };
  }, [api, retry]);

  // A hidden or minimized widget does not poll. Ignore stale reads after a send.
  useEffect(() => {
    if (!ticket || busy || expired || loading) return;
    let active = true;
    let polling = false;
    async function poll() {
      if (polling || document.hidden || !log.current?.getClientRects().length) return;
      polling = true;
      try {
        const result = await api.read(token.current);
        if (active) { setChat(result); setOffline(false); }
      } catch (err) {
        if (active && (err instanceof ChatExpired || err instanceof ChatUnavailable)) fail(err);
        else if (active) setOffline(true);
      } finally { polling = false; }
    }
    const timer = window.setInterval(poll, 5000);
    document.addEventListener("visibilitychange", poll);
    return () => { active = false; window.clearInterval(timer); document.removeEventListener("visibilitychange", poll); };
  }, [api, ticket?.id, busy, expired, loading]);

  useEffect(() => {
    const box = log.current;
    if (box) box.scrollTop = box.scrollHeight;
  }, [chat.turns.length, chat.messages.at(-1)?.id, busy, loading]);

  async function send(human = false) {
    const question = text.trim() || (human ? "I'd like to talk to a person." : "");
    if (!question || busy || expired || closed) return;
    const outgoing = pending && pending.question === question && pending.human === human
      ? pending : { question, human, requestId: crypto.randomUUID() };
    setPending(outgoing);
    setBusy(true);
    setError("");
    try {
      if (!token.current) remember((await api.start()).token);
      setChat(await api.send(token.current, outgoing));
      setPending(undefined);
      setText("");
      setOffline(false);
    } catch (err) { fail(err); }
    finally { setBusy(false); requestAnimationFrame(() => input.current?.focus()); }
  }

  async function download(id: string, file: { id: string; name: string }) {
    try {
      const blob = await api.file(token.current, id, file.id);
      const link = document.createElement("a");
      link.href = URL.createObjectURL(blob);
      link.download = file.name;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 30000);
    } catch (err) { fail(err); }
  }

  function restart() {
    remember("");
    setChat(empty); setText(""); setPending(undefined); setExpired(false); setError("");
    setReset(false); setOffline(false); setRetry(v => v + 1);
  }

  return <section className={"siq-chat" + (standalone ? " siq-frame" : "")} aria-label="Support conversation"
    onKeyDown={event => { if (event.key === "Escape") close?.(); }}>
    <div className="siq-top">
      <span className="siq-mark">{ticket ? <Headphones size={23}/> : <Bot size={24}/>}</span>
      <div><strong>{config?.name ?? "Support"}</strong>
        <span>{ticket ? "Support team" : "Support assistant"}</span>
      </div>
      {token.current && <button type="button" disabled={busy} aria-label="Start a new chat" title="Start a new chat"
        onClick={() => setReset(true)}><RotateCcw size={17}/></button>}
      {close && <button type="button" aria-label="Minimize chat" onClick={close}><X size={21}/></button>}
    </div>
    <div className="siq-log" ref={log} role="log" aria-label="Chat messages">
      {loading && <div className="siq-meta">Opening chat...</div>}
      {config && <>
        <div className="siq-meta">Support assistant</div>
        <div className="siq-bubble">{config.greeting}</div>
        {chat.turns.map((turn, i) => <div key={i} className="siq-turn">
          <div className="siq-bubble siq-mine">{turn.question}</div>
          <div className="siq-bubble">{turn.answer}
            {turn.sources.map((title, j) => <span className="siq-source" key={j}><BookOpen size={13}/>{title}</span>)}
          </div>
        </div>)}
        {ticket && <div className="siq-ticket">
          <strong>Ticket #{ticket.id.slice(-6).toUpperCase()} &middot; {ticket.status.replace("_", " ")}</strong>
          {ticket.linked ? <a href={"#/support/" + orgId + "/" + ticket.id} onClick={close}>Open request</a> :
            <span>Keep this tab open for replies. Guest access lasts up to 24 hours.</span>}
        </div>}
        {chat.truncated && <div className="siq-meta">Showing the latest 100 replies</div>}
        {chat.messages.map(item => <div className="siq-turn" key={item.id}>
          {item.sender === "staff" && <div className="siq-meta">Support team</div>}
          <div className={"siq-bubble" + (item.sender === "customer" ? " siq-mine" : "")}>{item.body}
            {item.attachments?.map(file => <button type="button" key={file.id} className="siq-source"
              onClick={() => download(item.id, file)}><Download size={15}/>{file.name}</button>)}
          </div>
        </div>)}
        {busy && <><div className="siq-bubble siq-mine">{pending?.question}</div>
          <div className="siq-meta">{ticket ? "Sending..." : "Checking your request..."}</div></>}
      </>}
    </div>
    {offline && <div className="siq-info">Reconnecting to the support team...</div>}
    {error && <div role="alert" className="siq-info">{error}
      {!config && !expired && <button type="button" onClick={() => setRetry(v => v + 1)}>Retry</button>}</div>}
    {reset ? <div className="siq-info">Start over? You may lose access to this guest conversation.
      <div><button type="button" onClick={() => setReset(false)}>Cancel</button>
        <button type="button" onClick={restart}>Start over</button></div></div> :
      expired || closed ? <div className="siq-info"><button type="button" onClick={restart}>Start new chat</button></div> :
      config && !loading && <form className="siq-form" onSubmit={e => { e.preventDefault(); void send(); }}>
        {!ticket && <>
          <button className="siq-human" type="button" disabled={busy} onClick={() => send(true)}>
            <Headphones size={15}/>Talk to a person
          </button>
          <div className="siq-hint">{config.cloud && "AI replies use OpenAI. "}Unanswered questions open a ticket with this chat. Keep passwords private.</div>
        </>}
        <div className="siq-entry">
          <textarea ref={input} aria-label="Chat message" value={text} onChange={e => setText(e.target.value)}
            rows={2} maxLength={800} disabled={busy} placeholder={ticket ? "Message the team..." : "Ask a question..."}
            onKeyDown={event => {
              if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault(); void send();
              }
            }}/>
          <button type="submit" aria-label="Send message" disabled={busy || !text.trim()}><ArrowUp size={20}/></button>
        </div>
      </form>}
    <div className="siq-credit">Powered by <strong>SupportIQ</strong></div>
  </section>;
}
