"use client";

import { useActionState } from "react";
import type { ActionState } from "./actions";
import { Text } from "../presentation/language";

export function InventoryForm({ action, children, title, submit, id }: {
  action: (state: ActionState, data: FormData) => Promise<ActionState>;
  children: React.ReactNode;
  title: string;
  id?: string;
  submit: string;
}) {
  const [state, submitAction, pending] = useActionState(action, { message: "", ok: false });
  return <section className="operations-card detail-form-card" id={id}><h2><Text>{title}</Text></h2><form className="operations-form" action={submitAction}>
    {children}
    {state.message && <p role={state.ok ? "status" : "alert"}><Text>{state.message}</Text></p>}
    <button className="primary" disabled={pending}><Text>{pending ? "Saving…" : submit}</Text></button>
  </form></section>;
}
