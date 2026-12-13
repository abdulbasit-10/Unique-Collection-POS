import { CounterDetail } from "../../features/presentation/counter-detail";
import { redirect } from "next/navigation";
import { staffSession } from "../../features/access/session";
import { CashierSwitchForm } from "../../features/access/switch-form";

export default async function SwitchCashierPage() {
  const session = await staffSession();
  if (!session) redirect("/sign-in");
  return <CounterDetail session={session} section="/switch-cashier" description="Use your staff username and PIN to take over this counter."><section className="operations-card detail-narrow"><h2>Staff verification</h2><CashierSwitchForm /></section></CounterDetail>;
}
