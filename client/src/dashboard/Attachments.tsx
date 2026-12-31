import { useEffect, useRef, useState } from "react";
import { Download, Eye, FileText, ImageIcon, Paperclip, X } from "lucide-react";
import { Button, Modal } from "../components/ui";
import { useAction } from "../workspaces/Actions";
import type { Attachment, ConversationApi, Message } from "./conversation";
import "./attachments.css";

function size(bytes: number) {
  if (bytes < 1024) return bytes + " B";
  return bytes < 1048576 ? Math.ceil(bytes / 1024) + " KB" : (bytes / 1048576).toFixed(1) + " MB";
}

function ImagePreview({ file, name }: { file: Blob; name: string }) {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    const source = URL.createObjectURL(file);
    setUrl(source);
    return () => URL.revokeObjectURL(source);
  }, [file]);
  return <img src={url} alt={name} className="attachment-image"/>;
}

function selectionError(files: File[]) {
  if (files.length > 3) return "Attach up to 3 files per message.";
  if (files.some(f => !f.size)) return "Empty files cannot be attached.";
  if (files.some(f => f.size > 5 * 1048576)) return "Each file must be 5 MB or smaller.";
  if (files.reduce((sum, file) => sum + file.size, 0) > 10 * 1048576) return "Choose files totalling 10 MB or less.";
  if (files.some(f => f.name.length > 150)) return "Shorten file names to 150 characters or fewer.";
  if (files.some(f => !/^.+\.(png|jpe?g|webp|pdf|txt)$/i.test(f.name))) return "Choose a PNG, JPEG, WebP, PDF or TXT file.";
  return "";
}

export function FilePicker({ files, change, busy }: {
  files: File[]; change: (files: File[]) => void; busy: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [error, setError] = useState("");
  return <div className="file-picker">
    <div className="file-controls">
      <input hidden multiple type="file" ref={input} disabled={busy} aria-label="Choose attachments"
        accept=".png,.jpg,.jpeg,.webp,.pdf,.txt" onChange={event => {
          const next = [...files, ...Array.from(event.target.files ?? [])];
          event.target.value = "";
          const reason = selectionError(next);
          setError(reason);
          if (!reason) change(next);
        }}/>
      <Button variant="link" disabled={busy || files.length === 3} onClick={() => input.current?.click()}>
        <Paperclip size={15}/>Attach files
      </Button>
      <small>PNG, JPG, WebP, PDF, TXT &middot; 3 files &middot; 5 MB each &middot; 10 MB total</small>
    </div>
    {files.map((file, index) => <div className="attachment-row" key={index + file.name}>
      {/^image\/(png|jpeg|webp)$/.test(file.type)
        ? <ImagePreview file={file} name={file.name}/> : <FileText size={18}/>}
      <span title={file.name}>{file.name}</span><small>{size(file.size)}</small>
      <Button variant="icon" aria-label={"Remove " + file.name} disabled={busy} onClick={() => {
        setError("");
        change(files.filter((_, i) => i !== index));
      }}><X/></Button>
    </div>)}
    {error && <p className="ws-error" role="alert">{error}</p>}
  </div>;
}

function MessageFile({ file, get }: { file: Attachment; get: () => Promise<Blob> }) {
  const [preview, setPreview] = useState<Blob>();
  const { busy, run, error } = useAction();
  const image = file.mime.startsWith("image/");
  const Icon = image ? ImageIcon : FileText;
  const download = () => run(async () => {
    const blob = await get();
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = file.name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 30000);
  });
  return <>
    <div className="attachment-row" aria-busy={busy}>
      <Icon size={18}/>
      <span title={file.name}>{file.name}</span>
      <small>{busy ? "Loading..." : size(file.size)}</small>
      {image && <Button variant="icon" disabled={busy} title="Preview" aria-label={"Preview " + file.name}
        onClick={() => run(async () => setPreview(await get()))}><Eye/></Button>}
      <Button variant="icon" disabled={busy} title="Download" aria-label={"Download " + file.name}
        onClick={download}><Download/></Button>
    </div>
    {error && <p className="ws-error" role="alert">{error}</p>}
    {preview && <Modal title="Image preview" onClose={() => setPreview(undefined)}>
      <ImagePreview file={preview} name={file.name}/>
      <p className="mt-3 wrap-anywhere">{file.name}</p>
    </Modal>}
  </>;
}

export function MessageFiles({ message, api }: { message: Message; api: ConversationApi }) {
  return message.attachments?.map(file =>
    <MessageFile key={file.id} file={file} get={() => api.download(message.id, file.id)}/>);
}
