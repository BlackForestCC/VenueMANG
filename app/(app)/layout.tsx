import Sidebar from "@/components/sidebar";
import { requireUser } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { todayLong } from "@/lib/utils";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const settings = getSettings();

  return (
    <div className="min-h-screen lg:pl-60">
      <Sidebar orgName={settings.org_name} user={user} />
      <header className="no-print sticky top-0 z-10 flex flex-wrap items-center justify-between gap-2 border-b border-ink-200 bg-white/85 px-4 py-3 pl-14 backdrop-blur lg:px-8 lg:pl-8">
        <p className="text-xs text-ink-500">{todayLong()}</p>
        <div className="flex items-center gap-3 text-xs text-ink-500">
          <a href="/inquire" target="_blank" className="hover:text-brand-700">
            Public inquiry form ↗
          </a>
          <span className="hidden h-4 w-px bg-ink-200 sm:block" />
          <span className="hidden sm:block">{settings.org_email}</span>
        </div>
      </header>
      <main className="mx-auto w-full max-w-[1400px] px-4 py-6 lg:px-8">{children}</main>
    </div>
  );
}
