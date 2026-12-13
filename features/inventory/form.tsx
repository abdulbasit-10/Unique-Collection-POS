"use client";

import { useActionState } from "react";
import type { ActionState } from "./actions";

export function InventoryForm({ action, children, title, submit, id }: {
  action: (state: ActionState, data: FormData) => Promise<ActionState>;
  children: React.ReactNode;
  title: string;
  id?: string;
  submit: string;
}) {
  const [state, submitAction, pending] = useActionState(action, { message: "", ok: false });
  return <section className="operations-card detail-form-card" id={id}><h2>{title}</h2><form className="operations-form" action={submitAction}>
    {children}
    {state.message && <p role={state.ok ? "status" : "alert"}>{state.message}</p>}
    <button className="primary" disabled={pending}>{pending ? "Saving…" : submit}</button>
  </form></section>;
}
