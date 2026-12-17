import Link from "next/link";
import { ArrowLeftRight, BarChart3, ChevronRight, LayoutGrid, LogOut, Package, ReceiptText, Store, Tags, UserRoundCog, Users, Wallet } from "lucide-react";
import { signOut } from "../access/actions";
import type { staffSession } from "../access/session";
import { IdleLock } from "../access/idle-lock";
import { idleSeconds } from "../access/idle-policy";
import { may } from "../access/permissions";
import { LanguageToggle, Text } from "./language";

type Session = NonNullable<Awaited<ReturnType<typeof staffSession>>>;

const entries = {
  "/shift": { label: "Cash shift", icon: Wallet },
  "/receipts": { label: "Receipts", icon: ReceiptText },
  "/returns": { label: "Returns", icon: ArrowLeftRight },
  "/inventory": { label: "Inventory", icon: Package, access: "inventory" },
  "/reports": { label: "Reports", icon: BarChart3, access: "reports" },
  "/staff": { label: "Staff", icon: Users, access: "owner" },
  "/customers": { label: "Customers", icon: Users, access: "manager" },
  "/switch-cashier": { label: "Switch cashier", icon: UserRoundCog },
} as const;
type Section = keyof typeof entries;

export function CounterLinks({ role, active }: { role: Session["staff"]["role"]; active?: Section }) {
  return <>{(Object.keys(entries) as Section[]).map((href) => {
    const entry = entries[href];
    if ("access" in entry && (entry.access === "owner" ? role !== "OWNER" : entry.access === "manager" ? role === "CASHIER" : !may(role, entry.access))) return null;
    const Icon = entry.icon;
    return <Link key={href} href={href} aria-current={active === href ? "page" : undefined}>
      <Icon size={17} aria-hidden="true" /> <Text>{entry.label}</Text>
    </Link>;
  })}<form action={signOut}><button type="submit"><LogOut size={17} aria-hidden="true" /> <Text>Sign out</Text></button></form><LanguageToggle /><IdleLock seconds={idleSeconds()} /></>;
}

export function CounterDetail({ session, section, title, description, children }: {
  session: Session; section: Section; title?: string; description: string; children: React.ReactNode;
}) {
  const entry = entries[section];
  const heading = title ?? entry.label;
  const Icon = title === "Barcode labels" ? Tags : entry.icon;
  return <div className="shell counter-detail">
    <aside className="sidebar no-print">
      <Link href="/" className="brand detail-brand"><span className="monogram" aria-hidden="true">UC</span><span>Unique Collection<small><Text>Point of sale</Text></small></span></Link>
      <nav className="counter-controls" aria-label="POS workspace">
        <Link href="/"><LayoutGrid size={17} aria-hidden="true" /> <Text>Checkout</Text></Link>
        <CounterLinks role={session.staff.role} active={section} />
      </nav>
      <div className="store"><Store size={18} aria-hidden="true" /><span>{session.counter.name}<small>{session.staff.displayName}</small></span></div>
    </aside>
    <div className="detail-workspace">
      <header className="topbar no-print">
        <div><Link href="/"><Text>Checkout</Text></Link><ChevronRight size={15} aria-hidden="true" /><strong><Text>{heading}</Text></strong></div>
        <div className="detail-profile">{session.staff.displayName}</div>
      </header>
      <main className="operations detail-content">
        <header className="detail-hero no-print">
          <div><h1><Text>{heading}</Text></h1><p><Text>{description}</Text></p></div>
          <span className="detail-hero-icon" aria-hidden="true"><Icon size={28} strokeWidth={1.6} /></span>
        </header>
        {children}
      </main>
    </div>
  </div>;
}
