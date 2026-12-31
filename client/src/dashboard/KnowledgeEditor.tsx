import { useState } from "react";
import { FileUp, Trash2 } from "lucide-react";
import { Button, Modal } from "../components/ui";
import { useAction } from "../workspaces/Actions";
import type { Article, KnowledgeApi } from "./knowledge";
import { useRemote } from "./useRemote";

type Props = {
  api: KnowledgeApi; id: string; manager: boolean; cloud: boolean;
  close: () => void; done: (message: string) => void;
};

export function KnowledgeEditor(props: Props) {
  const { api, id, close } = props;
  const { data, error, retry } = useRemote(async () => id === "new" ? { article: undefined } : api.read(id), [id, api]);
  if (data) return <ArticleForm {...props} existing={data.article}/>;
  return <Modal title="Article" onClose={close}>
    {error ? <p role="alert">{error}<Button onClick={retry}>Retry</Button></p> : <p>Loading article...</p>}
  </Modal>;
}

function ArticleForm({ existing, api, manager, cloud, done, close }: Props & { existing?: Article }) {
  const [title, setTitle] = useState(existing?.title ?? "");
  const [body, setBody] = useState(existing?.body ?? "");
  const [editing, setEditing] = useState(!existing);
  const [chatEnabled, setChatEnabled] = useState(existing?.chatEnabled ?? false);
  const [removing, setRemoving] = useState(false);
  const action = useAction();
  const published = existing?.status === "published";
  const valid = !!title.trim() && !!body.trim() && !action.busy;
  const save = (status: Article["status"]) => action.run(async () => {
    const result = await api.save({ title: title.trim(), body: body.trim(), status, chatEnabled: status === "published" && chatEnabled }, existing);
    done(status === "draft" ? "Draft saved" : cloud && result.article.index !== "semantic"
      ? "Published with local search. Save again to retry AI indexing." : "Article published");
  });

  return <Modal title={!existing ? "New article" : editing ? "Edit article" : "Article"} onClose={() => { if (!action.busy) close(); }}>
    <div className="kb-editor">
      {editing ? <>
        <label>Title
          <input data-initial-focus maxLength={140} value={title} disabled={action.busy} placeholder="Downloading an invoice"
            onChange={e => setTitle(e.target.value)}/>
        </label>
        <label>Article content
          <textarea rows={10} maxLength={20000} value={body} disabled={action.busy}
            placeholder="Write the steps, policy or troubleshooting instructions..." onChange={e => setBody(e.target.value)}/>
        </label>
        <div className="kb-actions">
          <label className="kb-import"><FileUp size={15}/>Import TXT or MD
            <input type="file" aria-label="Import document" accept=".txt,.md" disabled={action.busy || !!body}
              onChange={event => {
                const file = event.target.files?.[0];
                event.target.value = "";
                if (!file) return;
                void action.run(async () => {
                  if (file.size > 80000 || !/\.(txt|md)$/i.test(file.name)) throw new Error("Choose a TXT or Markdown file up to 80 KB.");
                  const text = new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer()).trim();
                  if (!text || text.includes("\0") || text.length > 20000) throw new Error("Use 1 to 20,000 characters of text.");
                  setBody(text);
                  if (!title) setTitle(file.name.replace(/\.[^.]+$/, "").slice(0, 140));
                });
              }}/>
          </label>
          <small>{body.length.toLocaleString()} / 20,000</small>
        </div>
        <label className="flex items-start gap-2">
          <input type="checkbox" checked={chatEnabled} disabled={action.busy} onChange={e => setChatEnabled(e.target.checked)}/>
          Allow public chat to answer from this article when published
        </label>
        <small>Published text can appear in customer replies. Leave out credentials and private instructions.
          {cloud && " Publishing sends article text to OpenAI for indexing."}</small>
        <div className="kb-actions">
          <Button disabled={!valid} onClick={() => save("draft")}>{published ? "Move to drafts" : "Save draft"}</Button>
          <Button variant="primary" disabled={!valid} onClick={() => save("published")}>
            {action.busy ? "Working..." : published ? "Update article" : "Publish article"}
          </Button>
        </div>
      </> : existing && <>
        <div><small>{published ? "Published" : "Draft"} &middot; Revision {existing.revision}{existing.chatEnabled && " / Public chat"}</small>
          <h3 className="text-xl font-semibold wrap-anywhere">{existing.title}</h3></div>
        <div className="whitespace-pre-wrap wrap-anywhere leading-6">{existing.body}</div>
        {manager && (removing ? <>
          <p>Delete this article and remove it from search?</p>
          <div className="kb-actions">
            <Button disabled={action.busy} onClick={() => setRemoving(false)}>Cancel</Button>
            <Button disabled={action.busy} onClick={() => action.run(async () => {
              await api.remove(existing);
              done("Article deleted");
            })}>Confirm deletion</Button>
          </div>
        </> : <div className="kb-actions">
          <Button variant="link" onClick={() => setRemoving(true)}><Trash2 size={15}/>Delete</Button>
          <Button variant="primary" onClick={() => setEditing(true)}>Edit article</Button>
        </div>)}
      </>}
      {action.error && <div role="alert" className="ws-error">{action.error}</div>}
    </div>
  </Modal>;
}
