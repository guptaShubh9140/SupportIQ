import { useEffect, useRef, useState } from "react";
import { ArrowRight, ArrowUpRight, BookOpen, Check, CheckCircle2, Clock3, Headphones, Inbox, MessageCircle,
  PanelsTopLeft, Play, RotateCcw, ShieldCheck, Sparkles, Star, Workflow, X, Zap } from "lucide-react";
import { login, type Credentials, type Session } from "./auth/api";
import "./landing.css";

const roles = [
  ["owner", "Workspace owner", "Explore analytics, rules and billing", PanelsTopLeft],
  ["agent", "Support agent", "Review a draft and reply to a ticket", Headphones],
  ["customer", "Customer", "Ask for help or rate a resolution", MessageCircle],
  ["admin", "Platform admin", "Inspect subscriptions and system health", ShieldCheck],
] as const;
type Role = typeof roles[number][0];
type Demo = { orgId: string; accounts: Record<Role, Credentials> };
type Enter = (session: Session, path: string) => void;

function localDemo(): Demo | null {
  const value = document.querySelector<HTMLMetaElement>('meta[name="supportiq-demo"]')?.content;
  if (!value || location.hostname !== "127.0.0.1") return null;
  return JSON.parse(decodeURIComponent(value));
}

function DemoDialog({ demo, enter }: { demo: Demo; enter: Enter }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState<Role>();
  const [failure, setFailure] = useState("");
  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);
  function close() { if (!busy) window.location.replace("#/"); }
  async function choose(role: Role) {
    if (busy) return;
    setBusy(role);
    try {
      const session = await login(demo.accounts[role]);
      const paths = { owner: "overview", agent: "mine", customer: "support/" + demo.orgId, admin: "admin" };
      enter(session, paths[role]);
    } catch (error) {
      setFailure(error instanceof Error ? error.message : "Please reload and try again.");
      setBusy(undefined);
    }
  }
  return <dialog ref={dialog} className="lp-dialog" aria-labelledby="demo-title" onCancel={e => { e.preventDefault(); close(); }}>
    <button className="lp-close" aria-label="Close" disabled={!!busy} onClick={close}><X size={19}/></button>
    <small>LOCAL DEMO</small><h2 id="demo-title">Choose a role</h2>
    <p>Explore Orbit Studio with sample data. Sign out to switch roles. This workspace resets on restart.</p>
    {roles.map(([key, name, detail, Icon]) => <button className="lp-role" key={key} disabled={!!busy}
      aria-label={name} onClick={() => choose(key)}>
      <Icon/><span><strong>{name}</strong>{busy === key ? "Signing in..." : detail}</span><ArrowRight size={17}/>
    </button>)}
    {failure && <p role="alert">{failure}</p>}
  </dialog>;
}

const stages = ["Route", "Reply", "Resolve"];
function TicketPreview() {
  const [step, select] = useState(0);
  return <div className="lp-stage" id="ticket-preview">
    <div className="lp-halo" aria-hidden="true"/>
    <div className="lp-window">
      <div className="lp-bar"><Inbox size={17}/>Inbox <span>/</span> <b>#1042</b>
        <small data-done={step === 2}>{step === 2 ? "Resolved" : step === 1 ? "In progress" : "Open"}</small>
      </div>
      <div className="lp-thread">
        <div className="lp-person"><span>ND</span><strong>Neha Das</strong><small>Just now</small></div>
        <h3>Where can I download my invoice?</h3>
        <p>I need a copy of my latest invoice for our finance team. Can you help?</p>
        <div className="lp-answer" aria-live="polite" key={step}>
          {step === 0 ? <>
            <strong><Sparkles/>AI classification</strong>
            <div className="lp-tags"><span>Billing</span><span>High priority</span><span>Neutral</span></div>
            <p><Workflow/>Invoice rule assigned this ticket to Arjun Shah.</p>
          </> : step === 1 ? <>
            <strong><Sparkles/>Suggested reply</strong>
            <p>Hi Neha! Open Billing, select Payment history and choose Download invoice beside your latest payment.</p>
            <small><BookOpen/>Source &middot; Download an invoice</small>
          </> : <>
            <strong><CheckCircle2/>Customer feedback</strong>
            <div className="lp-stars">{[1,2,3,4,5].map(n => <Star key={n} fill="currentColor" size={17}/>)}</div>
            <p>&ldquo;Found it! Thanks for the quick reply.&rdquo;</p>
          </>}
        </div>
        <div className="lp-next">
          <span><Clock3 size={14}/>Sample ticket</span>
          <button onClick={() => select((step + 1) % 3)}>
            {["Preview reply", "See resolution", "Start over"][step]}{step === 2 ? <RotateCcw size={15}/> : <ArrowRight size={15}/>}
          </button>
        </div>
      </div>
    </div>
    <div className="lp-steps" role="group" aria-label="Ticket preview">
      {stages.map((title, i) => <button key={title} aria-pressed={step === i} onClick={() => select(i)}>
        <span>{i < step ? <Check size={12}/> : i + 1}</span>{title}
      </button>)}
    </div>
  </div>;
}

const features = [
  [Workflow, "Route the right requests", "Match keywords, priority or sentiment to assign tickets and schedule follow-ups."],
  [BookOpen, "Draft from your knowledge base", "Review a suggested reply alongside the article it came from before you send it."],
  [Clock3, "See what needs attention", "Track reply deadlines, escalations and satisfaction scores for each workspace."],
] as const;

const repo = "https://github.com/guptaShubh9140/SupportIQ";
const views = [
  ["overview", "Overview", "Track open tickets, response times and resolution trends."],
  ["ticket", "Agent inbox", "Compare a private note with a suggested reply and its source."],
  ["feedback", "Feedback", "Review satisfaction scores and customer comments after resolution."],
] as const;

function Gallery() {
  const [view, setView] = useState<typeof views[number]>(views[0]);
  const src = "/screenshots/" + view[0] + ".png";
  return <section className="lp-wrap lp-gallery" id="workspace" aria-label="Workspace screenshots">
    <h2>Inside the workspace</h2>
    <div role="group" aria-label="Choose a screenshot">
      {views.map(item => <button key={item[0]} aria-pressed={view === item}
        onClick={() => setView(item)}>{item[1]}</button>)}
    </div>
    <p aria-live="polite">{view[2]}</p>
    <a href={src} target="_blank" rel="noopener noreferrer" aria-label={"Open full-size screenshot of " + view[1]}>
      <img src={src} alt={view[1] + " with sample data"} loading="lazy"/>
    </a>
  </section>;
}

type LandingProps = { preview: true; launcher?: (explore: () => void) => React.ReactNode; chooseRole?: never; enter?: never } |
  { preview?: false; launcher?: never; chooseRole: boolean; enter: Enter };

export default function Landing({ chooseRole, enter, preview, launcher }: LandingProps) {
  const [demo] = useState(localDemo);
  const tour = useRef<HTMLDivElement>(null);
  const explore = () => {
    tour.current?.scrollIntoView({ block: "center", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
    tour.current?.querySelector("button")?.focus({ preventScroll: true });
  };
  const cta = preview ? <a className="lp-primary" href="#workspace">View workspace<ArrowRight size={17}/></a>
    : <a className="lp-primary" href={demo ? "#/demo" : "#/register"}>
    {demo ? "Try the demo" : "Create workspace"}<ArrowRight size={17}/></a>;
  return <div className="lp">
    <header><div className="lp-wrap lp-nav">
      <a className="lp-logo" href={preview ? "#" : "#/"}><img src="/mark.svg" alt="" width="35"/>SupportIQ</a>
      <nav><button onClick={() => document.getElementById("features")?.scrollIntoView()}>Features</button>
        {preview ? <a href={repo + "/blob/main/docs/ARCHITECTURE.md"}>Architecture <ArrowUpRight size={14}/></a>
          : <a href="#/help">Help Center <ArrowUpRight size={14}/></a>}</nav>
      {preview ? <a href={repo}>GitHub <ArrowUpRight size={14}/></a> : <a href="#/login">Sign in</a>}{cta}
    </div></header>
    <main>
      <section className="lp-hero"><div className="lp-wrap lp-split">
        <div className="lp-intro">
          <span className="lp-kicker"><Zap size={14} fill="currentColor"/>AI-powered help desk</span>
          <h1>Give every ticket<br/><em>a clear next step.</em></h1>
          <p>Bring customer conversations into one inbox. Route requests, draft replies with AI and follow up before a deadline slips.</p>
          {launcher?.(explore) ?? <>
            <div className="lp-buttons">{cta}<button className="lp-secondary" onClick={explore}><Play size={15} fill="currentColor"/>Explore a ticket</button></div>
            <small>{preview ? "Interactive preview with sample data. No account required." : demo ? "Local demo with four roles and disposable sample data." : "Already on a team? Sign in to open your workspace."}</small>
          </>}
        </div>
        <div ref={tour}><TicketPreview/></div>
      </div></section>
      <section className="lp-wrap lp-features" id="features" aria-label="Features">
        {features.map(([Icon, title, body]) => <article key={title}><span><Icon size={20}/></span><h2>{title}</h2><p>{body}</p></article>)}
      </section>
      {preview && <Gallery/>}
    </main>
    <footer><div className="lp-wrap"><span>SupportIQ</span>
      {preview ? <><a href={repo + "#run-the-local-demo"}>Run locally</a><a href={repo}>GitHub</a></>
        : <><a href="#/help">Help Center</a><a href="#/login">Sign in</a></>}</div></footer>
    {demo && chooseRole && <DemoDialog demo={demo} enter={enter}/>}
  </div>;
}
