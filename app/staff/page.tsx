import { CounterDetail } from "../../features/presentation/counter-detail";
import { redirect } from "next/navigation";
import { database } from "../../prisma/client";
import { staffSession } from "../../features/access/session";
import { createStaff } from "../../features/access/staff-actions";
import { InventoryForm } from "../../features/inventory/form";

export default async function StaffPage() {
  const session = await staffSession();
  if (!session) redirect("/sign-in");
  if (session.staff.role !== "OWNER") redirect("/");
  const staff = await database.staffAccount.findMany({
    select: { id: true, username: true, displayName: true, role: true, active: true },
    orderBy: { username: "asc" },
  });
  return <CounterDetail session={session} section="/staff" description="Create cashier and manager accounts and review their access.">

    <div className="operations-grid">
    <InventoryForm title="Create staff account" action={createStaff} submit="Create account">
      <label>Username<input required name="username" maxLength={60} /></label>
      <label>Display name<input required name="display name" maxLength={100} /></label>
      <label>Password<input required name="password" type="password" minLength={12} maxLength={128} autoComplete="new-password" /></label>
      <label>Approval PIN (optional, six digits)<input name="PIN" type="password" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} /></label>
      <label>Role<select name="role"><option value="CASHIER">Cashier</option><option value="MANAGER">Manager</option></select></label>
    </InventoryForm>
    <section className="operations-card"><h2>Accounts</h2>
      <table><thead><tr><th>Staff member</th><th>Role</th><th>Status</th></tr></thead><tbody>
        {staff.map((entry) => <tr key={entry.id}><td><strong>{entry.displayName}</strong><small>{entry.username}</small></td><td>{entry.role}</td><td>{entry.active ? "Active" : "Inactive"}</td></tr>)}
      </tbody></table>
    </section>
    </div>
  </CounterDetail>;
}
