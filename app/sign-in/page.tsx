import { cookies } from "next/headers";
import { SignInForm } from "../../features/access/sign-in-form";
import { deviceCookie, registeredBrowser } from "../../features/access/session";

export default async function SignInPage() {
  const registered = Boolean(await registeredBrowser((await cookies()).get(deviceCookie)?.value));
  return <main className="operations"><h1>Counter sign-in</h1><SignInForm registered={registered} /></main>;
}
