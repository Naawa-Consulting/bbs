"use client";

import { usePathname } from "next/navigation";
import TopNav from "./TopNav";
import ScopeBar from "./ScopeBar";
import { ScopeProvider } from "./ScopeProvider";
import SiteFooter from "./SiteFooter";

type AppShellProps = {
  children: React.ReactNode;
  layoutVariant?: "content" | "canvas";
};

export default function AppShell({ children, layoutVariant = "content" }: AppShellProps) {
  const pathname = usePathname();
  const isAuthPage = pathname?.startsWith("/auth");

  return (
    <ScopeProvider>
      <div className="flex min-h-screen flex-col bg-app">
        {!isAuthPage ? <TopNav /> : null}
        {!isAuthPage ? (
          <div className="pt-16">
            <ScopeBar />
          </div>
        ) : null}
        <main className={`flex-1 ${isAuthPage ? "pb-8 pt-0" : "pb-16 pt-6"}`}>
          <div
            className={`mx-auto w-full px-4 sm:px-6 lg:px-8 ${
              layoutVariant === "canvas" ? "max-w-[1800px]" : "max-w-[1440px]"
            }`}
          >
            {children}
          </div>
        </main>
        {!isAuthPage ? <SiteFooter /> : null}
      </div>
    </ScopeProvider>
  );
}
