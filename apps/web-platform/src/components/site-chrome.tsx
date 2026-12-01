'use client';

import { usePathname } from 'next/navigation';
import { Suspense, type ReactNode } from 'react';
import { ConsoleShell } from './console/console-shell';
import { consoleRoleForPath } from './console/nav-config';

/**
 * Chooses the page chrome: logged-in workspaces get the console shell
 * (sidebar + top bar), public pages keep the marketing navbar and footer.
 */
export function SiteChrome({ navbar, footer, children }: { navbar: ReactNode; footer: ReactNode; children: ReactNode }) {
  const pathname = usePathname() ?? '/';
  const role = consoleRoleForPath(pathname);
  if (role) {
    return (
      <Suspense fallback={<div className="min-h-screen bg-[#070c18]" />}>
        <ConsoleShell role={role}>{children}</ConsoleShell>
      </Suspense>
    );
  }
  return (
    <>
      {navbar}
      <div className="flex-1">{children}</div>
      {footer}
    </>
  );
}
