"use client";

import { useActionState } from "react";
import { switchCashier } from "./actions";
import { Text } from "../presentation/language";

export function CashierSwitchForm() {
  const [message, action, pending] = useActionState(switchCashier, "");
  return <form className="operations-form" action={action}>
    <label><Text>Username</Text><input name="username" dir="ltr" required maxLength={60} autoComplete="username" /></label>
    <label><Text>Personal PIN</Text><input name="pin" dir="ltr" type="password" required pattern="[0-9]{6}" maxLength={6} inputMode="numeric" autoComplete="off" /></label>
    {message && <p role="alert"><Text>{message}</Text></p>}
    <button className="primary" disabled={pending}><Text>Switch cashier</Text></button>
  </form>;
}
