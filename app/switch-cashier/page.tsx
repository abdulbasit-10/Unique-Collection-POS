import Link from "next/link";
import { redirect } from "next/navigation";
import { staffSession } from "../../features/access/session";
import { CashierSwitchForm } from "../../features/access/switch-form";

export default async function SwitchCashierPage() {
  const session = await staffSession();
  if (!session) redirect("/sign-in");
  return <main className="operations"><Link href="/">Back to checkout</Link><h1>Switch cashier</h1><CashierSwitchForm /></main>;
}
