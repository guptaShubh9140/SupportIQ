import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  ArrowRight, ArrowUpRight, CheckCircle2, CircleAlert, Eye, EyeOff, LoaderCircle, LockKeyhole, Mail, UserRound,
} from "lucide-react";
import { Button } from "../components/ui";
import { AuthError, login, register, type Session } from "./api";
import { validate, type Errors, type FormValues } from "./validation";
import "./auth.css";

const fields = {
  name: { label: "Full name", icon: UserRound, placeholder: "Your full name" },
  email: { label: "Email address", icon: Mail, placeholder: "you@company.com" },
  password: { label: "Password", icon: LockKeyhole, placeholder: "Enter your password" },
  confirm: { label: "Confirm password", icon: LockKeyhole, placeholder: "Re-enter your password" },
};

function AuthField({ name, creating, error, initial }: {
  name: keyof FormValues; creating: boolean; error?: string; initial?: string;
}) {
  const [visible, setVisible] = useState(false);
  const { label, icon: Icon, placeholder } = fields[name];
  const secret = name === "password" || name === "confirm";
  const hint = creating && name === "password";
  const autoComplete = secret ? (creating ? "new-password" : "current-password") : name === "email" ? "username" : "name";

  return <div className="auth-field">
    <label htmlFor={name}>{label}</label>
    <div className="auth-input" data-error={!!error}>
      <Icon size={18} aria-hidden="true"/>
      <input id={name} name={name} required autoComplete={autoComplete} defaultValue={initial}
        type={secret && !visible ? "password" : name === "email" ? "email" : "text"}
        aria-invalid={!!error} aria-describedby={error || hint ? name + "-info" : undefined}
        placeholder={hint ? "Create a password" : placeholder}/>
      {secret && <button type="button" onClick={() => setVisible(!visible)}
        aria-label={(visible ? "Hide " : "Show ") + label.toLowerCase()}>
        {visible ? <EyeOff size={19}/> : <Eye size={19}/>}
      </button>}
    </div>
    {(error || hint) && <p id={name + "-info"} className={error ? "auth-error" : "text-muted"}>
      {error ?? "Use at least 12 characters."}
    </p>}
  </div>;
}

type Props = {
  returnTo?: string;
  creating: boolean;
  notice: string;
  registeredEmail: string;
  onRegistered: (email: string) => void;
  onSignedIn: (session: Session) => void;
};

export default function AuthPage({ returnTo, creating, notice, registeredEmail, onRegistered, onSignedIn }: Props) {
  const [errors, setErrors] = useState<Errors>({});
  const [failure, setFailure] = useState("");
  const [busy, setBusy] = useState(false);
  const active = useRef(true);
  const request = useRef<AbortController | null>(null);
  useEffect(() => {
    active.current = true;
    return () => { active.current = false; request.current?.abort(); };
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    const get = (key: keyof FormValues) => String(data.get(key) ?? "");
    const name = get("name").trim();
    const email = get("email").trim().toLowerCase();
    const password = get("password");
    const invalid = validate({ name, email, password, confirm: get("confirm") }, creating);
    setErrors(invalid);
    setFailure("");
    const first = Object.keys(invalid)[0];
    if (first) {
      form.querySelector<HTMLInputElement>("#" + first)?.focus();
      return;
    }

    setBusy(true);
    const controller = new AbortController();
    request.current = controller;
    try {
      if (creating) {
        const { user } = await register({ name, email, password }, controller.signal);
        if (active.current) onRegistered(user.email);
      } else {
        const result = await login({ email, password }, controller.signal);
        if (active.current) onSignedIn(result);
      }
    } catch (error) {
      setFailure(error instanceof AuthError ? error.message : "Couldn't reach SupportIQ. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  const success = !creating && registeredEmail;
  return <main className="auth-page">
    <section className="auth-side" aria-labelledby="auth-title">
      <header>
        <a href="#/" className="auth-brand"><img src="/mark.svg" width="35" height="35" alt=""/>SupportIQ</a>
        <a className="auth-help" href="#/help">Help Center <ArrowUpRight size={16}/></a>
      </header>
      <div className="auth-body">
        <h1 id="auth-title">{creating ? "Create your account" : "Welcome back"}</h1>
        <p className="auth-intro">{creating ? "Get started with your SupportIQ workspace." : "Sign in to your SupportIQ workspace."}</p>
        {success && !failure && <p className="auth-message success" role="status">
          <CheckCircle2 size={18}/>Account created. Sign in with your new password.
        </p>}
        {(failure || (!creating && !success && notice)) && <p className="auth-message auth-error" role="alert">
          <CircleAlert size={18}/>{failure || notice}
        </p>}
        <form onSubmit={submit} noValidate aria-busy={busy} onInput={event => {
          const key = (event.target as HTMLInputElement).name as keyof FormValues;
          setErrors(prev => ({ ...prev, [key]: undefined, ...(key === "password" && { confirm: undefined }) }));
          setFailure("");
        }}>
          <fieldset disabled={busy}>
            {creating && <AuthField name="name" creating error={errors.name}/>}
            <AuthField name="email" creating={creating} error={errors.email} initial={registeredEmail}/>
            <AuthField name="password" creating={creating} error={errors.password}/>
            {creating && <AuthField name="confirm" creating error={errors.confirm}/>}
            <Button type="submit" className="auth-submit" variant="primary">
              {busy ? <><LoaderCircle className="animate-spin" size={18}/>{creating ? "Creating account..." : "Signing in..."}</>
                : <>{creating ? "Create account" : "Sign in"}<ArrowRight size={18}/></>}
            </Button>
          </fieldset>
        </form>
        <p className="auth-switch">{creating ? "Already have an account?" : "Don't have an account?"}{" "}
          <a href={returnTo ? returnTo + (creating ? "" : "/register") : creating ? "#/login" : "#/register"}>{creating ? "Sign in" : "Create account"}</a>
        </p>
      </div>
    </section>
    <aside className="auth-scene">
      <div className="auth-art" aria-hidden="true">
        <img src="/auth-orbit.svg" alt=""/>
        <img src="/mascot.svg" alt=""/>
      </div>
      <div className="auth-caption">
        <h2>Every ticket in focus.</h2>
        <p>Track requests, work with your team, and draft replies with AI.</p>
      </div>
    </aside>
  </main>;
}
