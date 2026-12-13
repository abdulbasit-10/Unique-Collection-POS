import { cookies } from "next/headers";
import { ShieldCheck } from "lucide-react";
import { SignInForm } from "../../features/access/sign-in-form";
import { deviceCookie, registeredBrowser } from "../../features/access/session";
import { Brand, RetailArtwork } from "../../features/presentation/welcome";

export default async function SignInPage() {
  const registered = Boolean(await registeredBrowser((await cookies()).get(deviceCookie)?.value));
  return <div className="uc-presentation">
    <header className="uc-header"><Brand /></header>
    <main className="uc-login">
      <RetailArtwork />
      <section className="uc-login-card" aria-labelledby="counter-title">
        <span className="uc-feature-icon"><ShieldCheck size={22} /></span>
        <h1 id="counter-title">Counter sign-in</h1>
        <p>Sign in with your staff account to access the live counter.</p>
        <SignInForm registered={registered} />
      </section>
    </main>
  </div>;
}
