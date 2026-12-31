import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowUpRight, Bookmark, ChevronRight, FileText, Moon, Search, Sun, X } from "lucide-react";
import { articles, topics, type Article } from "./guides";

function readSaved(): string[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem("supportiq.saved") ?? "[]");
    return Array.isArray(value) ? value.filter(item => typeof item === "string") : [];
  } catch { return []; }
}

function HelpCenter() {
  const [dark, setDark] = useState(false);
  const [saved, setSaved] = useState(readSaved);
  const [filter, setFilter] = useState("");
  const [query, setQuery] = useState("");
  const [article, setArticle] = useState<Article | null>(null);
  const search = useRef<HTMLInputElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const term = query.trim().toLowerCase();

  useEffect(() => {
    const shortcut = (event: KeyboardEvent) => {
      if (event.key === "/" && !dialog.current?.open && event.target !== search.current
        && !event.metaKey && !event.ctrlKey && !event.altKey) {
        event.preventDefault();
        search.current?.focus();
      }
    };
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, []);

  function chooseTopic(title: string) {
    setQuery("");
    setFilter(title);
    document.getElementById("guides")?.scrollIntoView({ block: "start" });
  }

  function toggleSaved(title: string) {
    const next = saved.includes(title) ? saved.filter(item => item !== title) : [...saved, title];
    setSaved(next);
    try { localStorage.setItem("supportiq.saved", JSON.stringify(next)); } catch { /* session only */ }
  }

  function openArticle(item: Article) {
    setArticle(item);
    dialog.current?.showModal();
  }

  const browsing = !term && !filter;
  const results = browsing ? articles.filter((_, i) => [1, 3, 6, 12].includes(i)) : articles.filter(item => {
    if (term) {
      const text = [item.title, item.topic, ...item.paragraphs].join(" ").toLowerCase();
      return term.split(/\s+/).every(word => text.includes(word));
    }
    return filter === "Saved articles" ? saved.includes(item.title) : item.topic === filter;
  });

  return (
    <div className={dark ? "dark" : ""}>
      <div className="min-h-screen bg-white text-ink dark:bg-slate-950 dark:text-slate-100">
        <header className="shell flex h-18 items-center justify-between gap-2">
          <a href="#/" className="flex items-center gap-2 font-bold tracking-[-.055em] text-[23px]" aria-label="SupportIQ home">
            <img src="/mark.svg" width="35" height="35" alt="" />
            SupportIQ
            <span className="ml-2 hidden border-l border-slate-200 pl-4 text-base font-medium tracking-tight text-muted sm:block dark:text-slate-300">Help Center</span>
          </a>
          <div className="flex items-center gap-3 sm:gap-6">
            <button className="flex items-center gap-2 text-sm font-medium hover:text-brand" onClick={() => chooseTopic("Saved articles")} aria-label="Saved articles">
              <Bookmark size={18} /> <span className="hidden sm:inline">Saved articles</span>
              {saved.length > 0 && <span className="rounded-full bg-violet-100 px-2 text-xs leading-5 text-brand">{saved.length}</span>}
            </button>
            <button onClick={() => setDark(!dark)} className="icon-button border border-line dark:border-slate-700" aria-label={dark ? "Use light mode" : "Use dark mode"}>
              {dark ? <Sun size={18} /> : <Moon size={18} />}
            </button>
          </div>
        </header>
        <main>
          <section className="hero relative isolate flex items-center justify-center overflow-hidden px-5">
            <img className="orbit art" src="/orbit.svg" alt="" />
            <img className="mascot art" src="/mascot.svg" alt="" />
            <div className="hero-content relative w-full pb-3 text-center">
              <h1 className="text-[clamp(2.2rem,4.2vw,3.6rem)] leading-[1.13] font-bold tracking-[-.055em]">How can we help?</h1>
              <p className="mt-3 text-[15px] leading-6 text-muted sm:text-[17px] dark:text-slate-300">Find answers, guides, and tips for using SupportIQ.</p>
              <div className="search mt-7 flex items-center gap-3 rounded-2xl bg-white px-5 text-ink">
                <Search size={23} className="shrink-0 text-muted" />
                <input ref={search} aria-label="Search articles" type="text" placeholder="Search for articles..." value={query}
                  onChange={event => { setQuery(event.target.value); setFilter(""); }}
                  onKeyDown={event => {
                    if (event.key === "Escape") setQuery("");
                    if (event.key === "Enter" && term && results[0]) openArticle(results[0]);
                  }}
                  className="h-15 min-w-0 flex-1 text-base placeholder:text-[#77778e] focus:outline-none sm:h-16" />
                {query ? <button className="icon-button" aria-label="Clear search" onClick={() => { setQuery(""); search.current?.focus(); }}><X size={20}/></button>
                  : <kbd className="hidden rounded-md border border-line bg-slate-50 px-2.5 py-0.5 text-sm text-muted sm:block">/</kbd>}
              </div>
            </div>
          </section>
          <div id="guides" className="shell scroll-mt-6 pt-10 pb-16 sm:pt-12">
            {browsing && <section className="mb-11">
              <h2>Browse by topic</h2>
              <div className="mt-5 grid gap-4 md:grid-cols-2 min-[1160px]:grid-cols-3">
                {topics.map(({ title, icon: Icon, color, guides }) =>
                  <button key={title} onClick={() => chooseTopic(title)}
                    className="group flex items-center gap-4 rounded-2xl border border-line p-5 text-left transition hover:border-violet-300 hover:shadow-md sm:p-6 dark:border-slate-700 dark:hover:border-violet-400">
                    <span className={"grid size-12 shrink-0 place-items-center rounded-[14px] " + color}><Icon size={24} strokeWidth={1.9}/></span>
                    <span className="flex flex-col gap-1">
                      <strong className="text-[17px] font-semibold tracking-[-.025em]">{title}</strong>
                      <span className="text-sm text-muted dark:text-slate-400">{guides.length} articles</span>
                    </span>
                    <ChevronRight size={19} className="ml-auto text-[#9694aa] group-hover:text-brand"/>
                  </button>)}
              </div>
            </section>}
            <section>
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                <h2 aria-live="polite">{browsing ? "Popular articles" : term ? "Search results (" + results.length + ")" : filter}</h2>
                {!browsing && <button onClick={() => chooseTopic("")} className="flex items-center gap-2 text-sm font-semibold text-brand dark:text-violet-300"><ArrowLeft size={16}/>All topics</button>}
              </div>
              {!results.length && <p className="py-4 text-muted dark:text-slate-300">{term ? "No matching articles. Try a shorter search." : "Open an article and select Save article to find it here."}</p>}
              {results.map(item => <button key={item.title} className="group flex w-full items-center gap-3 border-b border-line py-4 text-left font-medium hover:text-brand dark:border-slate-800 dark:hover:text-violet-300" onClick={() => openArticle(item)}>
                <FileText size={19} className="shrink-0 text-brand dark:text-violet-300"/>{item.title}
                <ArrowUpRight className="ml-auto shrink-0 text-muted group-hover:text-brand" size={18}/>
              </button>)}
            </section>
          </div>
        </main>
        <dialog ref={dialog} aria-labelledby="article-title" className="m-auto w-[min(92%,560px)] rounded-3xl bg-white p-7 text-ink shadow-xl backdrop:bg-slate-950/35 dark:bg-slate-900 dark:text-white" onClick={event => {
          const bounds = event.currentTarget.getBoundingClientRect();
          if (event.clientX < bounds.left || event.clientX > bounds.right ||
            event.clientY < bounds.top || event.clientY > bounds.bottom) event.currentTarget.close();
        }}>
          {article && <>
            <div className="mb-4 flex items-center justify-between">
              <span className="text-sm font-semibold text-brand dark:text-violet-300">{article.topic}</span>
              <button className="icon-button" aria-label="Close article" onClick={() => dialog.current?.close()}><X size={20}/></button>
            </div>
            <h2 id="article-title">{article.title}</h2>
            {article.paragraphs.map(text => <p key={text} className="my-4 leading-7 text-muted dark:text-slate-300">{text}</p>)}
            <button className="mt-2 flex items-center gap-2 rounded-xl bg-brand px-4 py-3 text-sm font-semibold text-white hover:bg-violet-700" onClick={() => toggleSaved(article.title)}>
              <Bookmark size={16} fill={saved.includes(article.title) ? "currentColor" : "none"}/>{saved.includes(article.title) ? "Remove from saved" : "Save article"}
            </button>
          </>}
        </dialog>
      </div>
    </div>
  );
}
export default HelpCenter;
