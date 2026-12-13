"use client";

import { useActionState } from "react";
import { signIn } from "./actions";

export function SignInForm({ registered }: { registered: boolean }) {
  const [message, action, pending] = useActionState(signIn, "");
  return <form className="operations-form" action={action}>
    <label>Username<input name="username" required maxLength={60} autoComplete="username" /></label>
    <label>Password<input name="password" type="password" required maxLength={128} autoComplete="current-password" /></label>
    {!registered && <p className="uc-auth-note">The owner needs to approve this browser before staff can sign in.</p>}
    {message && <p className="uc-auth-alert" role="alert">{message}</p>}
    <button className="primary" name="approveBrowser" value={registered ? "no" : "yes"} disabled={pending}>
      {pending ? "Signing in…" : registered ? "Sign in" : "Sign in and approve browser"}
    </button>
  </form>;
}
