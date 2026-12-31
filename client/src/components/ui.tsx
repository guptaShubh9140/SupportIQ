import { useEffect, useId, useRef, type ButtonHTMLAttributes, type ReactNode } from "react";
import { ChevronDown, X } from "lucide-react";

export function Button({ variant = "plain", className = "", ...props }: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "plain" | "icon" | "link";
}) {
  return <button type="button" {...props} className={"control " + variant + " " + className} />;
}

export function Card({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <section className={"panel " + className}>{children}</section>;
}

export function Avatar({ name }: { name: string }) {
  const colors = ["#7952cf", "#be527f", "#1c8293", "#ba6425", "#3e63c9", "#15876f"];
  const color = colors[name.charCodeAt(0) % colors.length];
  return <span className="avatar" aria-hidden="true" style={{ color, background: color + "20" }}>
    {name.split(" ").map(part => part[0]).slice(0, 2).join("").toUpperCase()}
  </span>;
}

export function Select({ value, options, label, change, icon }: {
  value: string; options: readonly string[]; label: string; change: (v: string) => void; icon?: ReactNode;
}) {
  return <label className="control plain selection">
    {icon}{value}<ChevronDown size={15}/>
    <select aria-label={label} value={value} onChange={e => change(e.target.value)}>
      {options.map(item => <option key={item}>{item}</option>)}
    </select>
  </label>;
}

export function Modal({ title, children, onClose, drawer = false }: {
  title: string; children: ReactNode; onClose: () => void; drawer?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const heading = useId();
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    dialog.querySelector<HTMLElement>('[data-initial-focus]')?.focus();
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { dialog.close(); document.body.style.overflow = previous; };
  }, []);
  return <dialog ref={ref} aria-labelledby={heading} className={drawer ? "sheet" : "modal"}
    onCancel={e => { e.preventDefault(); onClose(); }}
    onClick={e => {
      if (e.target !== e.currentTarget || !e.detail) return;
      const box = e.currentTarget.getBoundingClientRect();
      if (e.clientX < box.left || e.clientX > box.right || e.clientY < box.top || e.clientY > box.bottom) onClose();
    }}>
    <div className="flex items-center justify-between gap-2">
      <h2 id={heading}>{title}</h2>
      <Button variant="icon" aria-label="Close" onClick={onClose}><X size={19}/></Button>
    </div>
    {children}
  </dialog>;
}

export function Popover({ label, trigger, children, onClose, open, toggle }: {
  label: string; trigger: ReactNode; children: ReactNode; onClose: () => void; open: boolean; toggle: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const id = useId();
  useEffect(() => {
    if (!open) return;
    function outside(e: Event) { if (!ref.current?.contains(e.target as Node)) onClose(); }
    function escape(e: KeyboardEvent) {
      if (e.key === "Escape") { onClose(); ref.current?.querySelector("button")?.focus(); }
    }
    document.addEventListener("pointerdown", outside);
    document.addEventListener("focusin", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("focusin", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [open, onClose]);
  return <div ref={ref} className="relative">
    <button className="menu-trigger" aria-label={label} aria-expanded={open} aria-controls={open ? id : undefined}
      onClick={toggle}>{trigger}</button>
    {open && <div id={id} className="popover">{children}</div>}
  </div>;
}
