"use client";

import { useActionState } from "react";
import { switchCashier } from "./actions";

export function CashierSwitchForm() {
  const [message, action, pending] = useActionState(switchCashier, "");
  return <form className="operations-form" action={action}>
    <label>Username<input name="username" required maxLength={60} autoComplete="username" /></label>
    <label>Personal PIN<input name="pin" type="password" required pattern="[0-9]{6}" maxLength={6} inputMode="numeric" autoComplete="off" /></label>
    {message && <p role="alert">{message}</p>}
    <button className="primary" disabled={pending}>Switch cashier</button>
  </form>;
}
