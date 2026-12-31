import { BookOpen } from "lucide-react";
import type { Evidence } from "./knowledge";

export function Sources({ sources, open }: { sources: Evidence[]; open?: (id: string) => void }) {
  return <div className="mt-3 grid gap-2 text-[13px]">
    {sources.map((s, index) => <details key={s.articleId + '-' + s.passage} className="rounded-lg border border-[var(--edge)] bg-[var(--paper)] p-3">
      <summary className="cursor-pointer font-semibold text-[var(--purple)] wrap-anywhere">
        {index + 1}. {s.title}
      </summary>
      <small className="mt-2">Revision {s.revision} &middot; Passage {s.passage}</small>
      <div className="mt-1 whitespace-pre-wrap wrap-anywhere">{s.excerpt}</div>
      {open && <button type="button" className="control link mt-2" onClick={() => open(s.articleId)}>
        <BookOpen size={15}/>Open article
      </button>}
    </details>)}
  </div>;
}
