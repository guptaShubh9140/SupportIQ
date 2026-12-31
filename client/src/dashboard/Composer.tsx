import { Sources } from "./Sources";
import { FilePicker } from "./Attachments";
import { useRef, useState } from "react";
import { LockKeyhole, Reply, Send, Sparkles, X } from "lucide-react";
import { Button, Select } from "../components/ui";
import { useAction } from "../workspaces/Actions";
import type { ConversationApi, Message, Suggestion } from "./conversation";

type Props = {
  api: ConversationApi; rights: { reply: boolean; note: boolean; suggest: boolean };
  onMessage: (message: Message) => void; unlinked: boolean; guest?: boolean;
};

export function Composer({ api, rights, onMessage, unlinked, guest }: Props) {
  const [mode, setMode] = useState<Message["kind"]>("reply");
  const [drafts, setDrafts] = useState({ reply: "", note: "" });
  const [selected, setSelected] = useState<Record<Message["kind"], File[]>>({ reply: [], note: [] });
  const [tone, setTone] = useState("Professional");
  const [preview, setPreview] = useState<Suggestion>();
  const input = useRef<HTMLTextAreaElement>(null);
  const post = useAction();
  const suggest = useAction();
  const busy = post.busy || suggest.busy;
  if (!rights.reply && !rights.note) return <p className="closed-thread">This ticket is closed. The conversation is read-only.</p>;

  const kind = rights.reply ? mode : "note";
  const note = kind === "note";
  const body = drafts[kind];
  const files = selected[kind];
  const setFiles = (items: File[]) => setSelected(old => ({ ...old, [kind]: items }));
  const canSend = !busy && (!!body.trim() || files.length > 0) && body.length <= 5000;
  const update = (value: string) => setDrafts(old => ({ ...old, [kind]: value }));
  const combined = [drafts.reply.trimEnd(), preview?.body].filter(Boolean).join("\n\n");
  const action = note ? "Add note" : unlinked ? "Save reply" : "Send reply";
  const hint = note ? "Only visible to workspace staff." : guest ? "Sent to the anonymous website visitor in this chat." : unlinked ? "No linked customer. Replies stay in this workspace."
    : rights.note ? "Visible to the customer in SupportIQ." : "Visible to the support team.";

  return <form className={"composer" + (note ? " private" : "")} onSubmit={event => {
    event.preventDefault();
    if (!canSend) return;
    void post.run(async () => {
      const { message } = await api.send(kind, body.trim(), files);
      setFiles([]);
      onMessage(message);
      update("");
      if (!note) setPreview(undefined);
    });
  }}>
    {rights.note && <div className="mode-switch">
      <button type="button" disabled={busy || !rights.reply} aria-pressed={!note} onClick={() => setMode("reply")}>
        <Reply size={16}/>Reply</button>
      <button type="button" disabled={busy} aria-pressed={note} onClick={() => setMode("note")}>
        <LockKeyhole size={15}/>Internal note</button>
    </div>}
    <div className="draft-box">
      <small>{!rights.reply ? "Only managers and the assigned agent can reply. " : ""}{hint}</small>
      <textarea ref={input} aria-label={note ? "Internal note" : "Reply"} maxLength={5000} rows={3}
        disabled={post.busy} placeholder={note ? "Leave a private note for your team..." : "Write your reply..."}
        value={body} onChange={e => update(e.target.value)}/>
      {preview && !note && rights.suggest && <div className="suggestion">
        <div className="flex items-center justify-between">
          <strong>{preview.source === "excerpt" ? "Article excerpt" : preview.source === "openai" ? "AI suggestion" : preview.fallbackReason ? "Local template (AI unavailable)" : "Local template"}</strong>
          <Button variant="icon" aria-label="Dismiss suggestion" onClick={() => setPreview(undefined)}><X/></Button>
        </div>
        <div className="whitespace-pre-wrap wrap-anywhere">{preview.body}</div>
          {preview.sources?.length ? <Sources sources={preview.sources}/> : null}
          {preview.sources && preview.fallbackReason && <small>Some AI features were unavailable. Check the cited text before sending.</small>}
        <div className="mt-2 flex items-center justify-between gap-2 flex-wrap">
          <small>Review before sending.</small>
          <Button disabled={busy || combined.length > 5000} onClick={() => {
            update(combined);
            setPreview(undefined);
            input.current?.focus();
          }}>{body.trim() ? "Append to reply" : "Use draft"}</Button>
        </div>
        {combined.length > 5000 && <small>Shorten your reply to fit the suggestion.</small>}
      </div>}
      <FilePicker key={kind} files={files} change={setFiles} busy={busy}/>
      {rights.suggest && !note && <div className="draft-tools">
        <Button variant="link" disabled={busy} onClick={() => suggest.run(async () => {
          setPreview((await api.suggest(tone.toLowerCase())).suggestion);
        })}><Sparkles size={16}/>{suggest.busy ? "Drafting..." : "Suggest reply"}</Button>
        <Select label="Reply tone" change={setTone} value={tone} options={["Professional", "Friendly", "Empathetic"]}/>
      </div>}
      {(post.error || (!note && suggest.error)) && <p className="ws-error" role="alert">{post.error || suggest.error}</p>}
      <div className="draft-submit"><small>{body.length} / 5000</small>
        <Button type="submit" variant="primary" disabled={!canSend}>
          {note ? <LockKeyhole size={15}/> : <Send size={15}/>}{post.busy ? (files.length ? "Uploading..." : "Saving...") : action}
        </Button>
      </div>
    </div>
  </form>;
}
