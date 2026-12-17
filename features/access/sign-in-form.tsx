"use client";

import { useActionState } from "react";
import { signIn } from "./actions";
import { Text } from "../presentation/language";

export function SignInForm({ registered }: { registered: boolean }) {
  const [message, action, pending] = useActionState(signIn, "");
  return <form className="operations-form" action={action}>
    <label><Text>Username</Text><input name="username" dir="ltr" required maxLength={60} autoComplete="username" /></label>
    <label><Text>Password</Text><input name="password" dir="ltr" type="password" required maxLength={128} autoComplete="current-password" /></label>
    {!registered && <p className="uc-auth-note"><Text>The owner needs to approve this browser before staff can sign in.</Text></p>}
    {message && <p className="uc-auth-alert" role="alert"><Text>{message}</Text></p>}
    <button className="primary" name="approveBrowser" value={registered ? "no" : "yes"} disabled={pending}>
      <Text>{pending ? "Signing in…" : registered ? "Sign in" : "Sign in and approve browser"}</Text>
    </button>
  </form>;
}
