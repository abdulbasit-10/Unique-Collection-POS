import { Text } from "../../features/presentation/language";
import { CounterDetail } from "../../features/presentation/counter-detail";
import { redirect } from "next/navigation";
import { database } from "../../prisma/client";
import { staffSession } from "../../features/access/session";
import { createStaff } from "../../features/access/staff-actions";
import { revokeCounter, setStaffAccess } from "../../features/access/admin-actions";
import { InventoryForm } from "../../features/inventory/form";

export default async function StaffPage() {
  const session = await staffSession();
  if (!session) redirect("/sign-in");
  if (session.staff.role !== "OWNER") redirect("/");
  const [staff, counters] = await Promise.all([
    database.staffAccount.findMany({ select: { id: true, username: true, displayName: true, role: true, active: true }, orderBy: { username: "asc" } }),
    database.registeredCounter.findMany({ where: { locationId: session.counter.locationId },
      select: { id: true, name: true, active: true }, orderBy: { name: "asc" } }),
  ]);
  return <CounterDetail session={session} section="/staff" description="Create cashier and manager accounts and review their access.">

    <div className="operations-grid">
    <InventoryForm title="Create staff account" action={createStaff} submit="Create account">
      <label><Text>Username</Text><input required name="username" maxLength={60} /></label>
      <label><Text>Display name</Text><input required name="display name" maxLength={100} /></label>
      <label><Text>Password</Text><input required name="password" type="password" minLength={12} maxLength={128} autoComplete="new-password" /></label>
      <label><Text>Approval PIN (optional, six digits)</Text><input name="PIN" type="password" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} /></label>
      <label><Text>Role</Text><select name="role"><option value="CASHIER"><Text>Cashier</Text></option><option value="MANAGER"><Text>Manager</Text></option></select></label>
    </InventoryForm>
    <section className="operations-card"><h2><Text>Accounts</Text></h2>
      <table><thead><tr><th><Text>Staff member</Text></th><th><Text>Role</Text></th><th><Text>Status</Text></th></tr></thead><tbody>
        {staff.map((entry) => <tr key={entry.id}><td><strong>{entry.displayName}</strong><small>{entry.username}</small></td><td>{entry.role}</td><td>{entry.active ? "Active" : "Inactive"}</td></tr>)}
      </tbody></table>
    </section>
    <InventoryForm title="Staff access" action={setStaffAccess} submit="Save access">
      <label><Text>Account</Text><select name="staff" required><option value=""><Text>Select account</Text></option>{staff.filter((entry) => entry.role !== "OWNER").map((entry) =>
        <option key={entry.id} value={entry.id}>{entry.displayName} · {entry.active ? "Active" : "Disabled"}</option>)}</select></label>
      <label><Text>Access</Text><select name="access" required><option value=""><Text>Select status</Text></option><option value="enable"><Text>Enable</Text></option><option value="disable"><Text>Disable</Text></option></select></label>
    </InventoryForm>
    <section className="operations-card"><h2><Text>Registered counters</Text></h2>
      <ul>{counters.map((counter) => <li key={counter.id}>{counter.name} · {counter.id === session.counter.id ? "This counter" : counter.active ? "Active" : "Revoked"}</li>)}</ul>
    </section>
    {counters.some((counter) => counter.active && counter.id !== session.counter.id) &&
      <InventoryForm title="Revoke counter" action={revokeCounter} submit="Revoke access">
        <label><Text>Counter</Text><select name="counter" required><option value=""><Text>Select counter</Text></option>{counters.filter((counter) => counter.active && counter.id !== session.counter.id).map((counter) =>
          <option key={counter.id} value={counter.id}>{counter.name}</option>)}</select></label>
      </InventoryForm>}
    </div>
  </CounterDetail>;
}
