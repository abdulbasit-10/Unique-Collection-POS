import { Text } from "../../../features/presentation/language";
import { redirect } from "next/navigation";
import { staffSession } from "../../../features/access/session";
import { CounterDetail } from "../../../features/presentation/counter-detail";
import { database } from "../../../prisma/client";

const date = new Intl.DateTimeFormat("en-PK", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Karachi" });
const typeNames: Record<string, string> = { SALE: "Sale invoice", RETURN: "Credit invoice", UNRECEIPTED_RETURN: "Return without receipt" };

export default async function FiscalQueuePage() {
  const session = await staffSession();
  if (!session) redirect("/sign-in");
  if (session.staff.role !== "OWNER") redirect("/");
  const where = { locationId: session.counter.locationId, status: { not: "POSTED" } };
  const [count, rows] = await database.$transaction([
    database.fiscalDocument.count({ where }),
    database.fiscalDocument.findMany({ where, orderBy: [{ recordedAt: "asc" }, { sourceId: "asc" }], take: 100 }),
  ], { isolationLevel: "RepeatableRead" });
  return <CounterDetail session={session} section="/reports" title="Fiscal queue" description="Review local invoices awaiting fiscal submission.">
    <section className="operations-card">
      <h2>{count} <Text>outstanding documents</Text></h2>
      <p><Text>External submission is deferred. Showing up to 100 documents, oldest first.</Text></p>
      <table><thead><tr><th><Text>Document</Text></th><th><Text>Recorded</Text></th><th><Text>Reference</Text></th><th><Text>Status</Text></th></tr></thead><tbody>
        {rows.map((row) => <tr key={`${row.sourceType}/${row.sourceId}`}><td><Text>{typeNames[row.sourceType] ?? row.sourceType}</Text></td>
          <td>{date.format(row.recordedAt)}</td><td><bdi>{row.sourceId}</bdi></td><td><Text>{row.status === "REVIEW" ? "Needs review" : row.status}</Text></td></tr>)}
      </tbody></table>
    </section>
  </CounterDetail>;
}
