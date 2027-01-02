"use client";

import { UsersIcon, WalletIcon, XIcon } from "lucide-react";
import { usePathname } from "next/navigation";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FocusEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import { LogoMark } from "@/components/brand/logo";
import { STACK, StackLogo } from "@/components/brand/stack-logos";
import { FloatingDeco } from "@/components/brand/floating-deco";
import { ConnectButton } from "@/components/connect-button";
import { ContractConfigBanner } from "@/components/contract-config-banner";
import { MainNav } from "@/components/main-nav";
import { SiteFooter } from "@/components/site-footer";
import { PersonaHint, PersonaSwitcher } from "@/features/demo";

const ITEM =
  "flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-medium outline-none";
const ITEM_IDLE = "text-ink-muted";

const CLOSE_DELAY_MS = 200;
const FULL_EXIT_SLACK_PX = 24;
const PANEL_OPEN_MS = 320;
const PANEL_CLOSE_MS = 260;
const PANEL_EASE = "cubic-bezier(0.32, 0.72, 0, 1)";

type SidebarZone = "hidden" | "peek" | "full";

const ZONE_RANK: Record<SidebarZone, number> = { hidden: 0, peek: 1, full: 2 };

function labelClass(rail: boolean): string {
  return [
    "whitespace-nowrap transition-[opacity,translate] duration-[180ms] ease-out motion-reduce:transition-none",
    rail
      ? "-translate-x-1 opacity-0"
      : "translate-x-0 opacity-100 delay-[90ms]",
  ].join(" ");
}

function SidebarContent({
  rail = false,
  onNavigate,
}: {
  rail?: boolean;
  onNavigate?: () => void;
}) {
  const label = labelClass(rail);

  return (
    <div className="flex h-full min-h-0 flex-col p-4">
      <div className="flex items-center gap-2 px-[9px] pt-1 pb-2">
        <LogoMark size={22} />
        <span
          className={`text-lg font-semibold tracking-tight text-ink ${label}`}
        >
          Noda
        </span>
      </div>

      <MainNav rail={rail} onNavigate={onNavigate} />

      <div className="mt-2 flex flex-col gap-2 border-t border-rule pt-3">
        <div className={`${ITEM} ${ITEM_IDLE} cursor-default`}>
          <StackLogo item={STACK.bnb} size={18} />
          <span className={`text-xs leading-4 ${label}`}>
            BNB Smart Chain, chain 97
          </span>
        </div>
        {rail ? (
          <div className="flex flex-col items-center gap-2.5 pt-1 text-ink-muted">
            <UsersIcon className="size-[18px]" />
            <WalletIcon className="size-[18px]" />
          </div>
        ) : (
          <div className="flex min-w-0 flex-col gap-3">
            <div data-slot="persona-switcher" className="min-w-0">
              <PersonaSwitcher />
            </div>
            <ConnectButton />
          </div>
        )}
      </div>
    </div>
  );
}

function isDesktop(): boolean {
  return window.matchMedia("(min-width: 768px)").matches;
}

function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(
    () =>
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches,
  );
  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const onChange = () => setReduced(mq.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);
  return reduced;
}

function AppShellFrame({ children }: { children: ReactNode }) {
  const [zone, setZone] = useState<SidebarZone>("hidden");
  const [panelMs, setPanelMs] = useState<number>(PANEL_OPEN_MS);
  const [sheetOpen, setSheetOpen] = useState(false);
  const reducedMotion = usePrefersReducedMotion();
  const zoneRef = useRef<SidebarZone>("hidden");
  const closeTimer = useRef<number | null>(null);
  const overSidebar = useRef(false);
  const focusInSidebar = useRef(false);
  const lastPointerX = useRef(Number.POSITIVE_INFINITY);
  const asideRef = useRef<HTMLElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!sheetOpen) return;
    closeButtonRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setSheetOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [sheetOpen]);

  const commitZone = useCallback((next: SidebarZone) => {
    setPanelMs(
      ZONE_RANK[next] > ZONE_RANK[zoneRef.current]
        ? PANEL_OPEN_MS
        : PANEL_CLOSE_MS,
    );
    zoneRef.current = next;
    setZone(next);
  }, []);

  const cancelClose = useCallback(() => {
    if (closeTimer.current !== null) {
      window.clearTimeout(closeTimer.current);
      closeTimer.current = null;
    }
  }, []);

  const requestZone = useCallback(
    (raw: SidebarZone) => {
      const target =
        overSidebar.current || focusInSidebar.current ? "full" : raw;
      const current = zoneRef.current;
      if (target === current) {
        cancelClose();
        return;
      }
      if (ZONE_RANK[target] > ZONE_RANK[current]) {
        cancelClose();
        commitZone(target);
        return;
      }
      cancelClose();
      closeTimer.current = window.setTimeout(() => {
        closeTimer.current = null;
        commitZone(target);
      }, CLOSE_DELAY_MS);
    },
    [cancelClose, commitZone],
  );

  const zoneFromX = useCallback((x: number): SidebarZone => {
    const width = window.innerWidth;
    if (x < width / 8) return "full";
    if (zoneRef.current === "full" && x < width / 8 + FULL_EXIT_SLACK_PX) {
      return "full";
    }
    if (x < width / 4) return "peek";
    return "hidden";
  }, []);

  useEffect(() => {
    let raf = 0;
    const onPointerMove = (event: globalThis.PointerEvent) => {
      if (event.pointerType !== "mouse" || !isDesktop()) return;
      lastPointerX.current = event.clientX;
      if (raf !== 0) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        requestZone(zoneFromX(lastPointerX.current));
      });
    };
    window.addEventListener("pointermove", onPointerMove);
    return () => {
      window.removeEventListener("pointermove", onPointerMove);
      if (raf !== 0) cancelAnimationFrame(raf);
    };
  }, [requestZone, zoneFromX]);

  useEffect(() => cancelClose, [cancelClose]);

  useEffect(() => {
    if (zone === "hidden") return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      const hadFocus =
        asideRef.current?.contains(document.activeElement) ?? false;
      focusInSidebar.current = false;
      overSidebar.current = false;
      cancelClose();
      commitZone("hidden");
      if (hadFocus) menuButtonRef.current?.focus();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [zone, cancelClose, commitZone]);

  const openFromKeyboard = () => {
    cancelClose();
    commitZone("full");
    requestAnimationFrame(() => {
      asideRef.current?.querySelector<HTMLElement>("a, button")?.focus();
    });
  };

  const handleAsideEnter = (event: ReactPointerEvent) => {
    if (event.pointerType !== "mouse") return;
    overSidebar.current = true;
    requestZone("full");
  };

  const handleAsideLeave = (event: ReactPointerEvent) => {
    if (event.pointerType !== "mouse") return;
    overSidebar.current = false;
    requestZone(zoneFromX(event.clientX));
  };

  const handleAsideFocus = () => {
    focusInSidebar.current = true;
    requestZone("full");
  };

  const handleAsideBlur = (event: FocusEvent<HTMLElement>) => {
    if (event.currentTarget.contains(event.relatedTarget as Node | null))
      return;
    focusInSidebar.current = false;
    requestZone(zoneFromX(lastPointerX.current));
  };

  return (
    <div className="relative min-h-screen">
      <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-0">
        <FloatingDeco side="both" className="opacity-40" />
      </div>

      <div className="hidden md:block">
        <button
          ref={menuButtonRef}
          type="button"
          aria-controls="app-sidebar"
          aria-expanded={zone === "full"}
          className="sr-only focus:not-sr-only focus:fixed focus:top-4 focus:left-4 focus:z-50 focus:rounded-xl focus:border focus:border-rule focus:bg-surface focus:px-3 focus:py-2 focus:text-sm focus:shadow-card focus:outline-none focus-visible:ring-3 focus-visible:ring-brand-ink/20"
          onClick={openFromKeyboard}
        >
          Open menu
        </button>
      </div>

      <aside
        ref={asideRef}
        id="app-sidebar"
        inert={zone === "hidden"}
        className={`fixed top-4 bottom-4 left-4 z-40 hidden flex-col overflow-hidden rounded-2xl border border-rule bg-surface shadow-raised transition-[width,translate] md:flex ${
          zone === "full" ? "w-[264px]" : "w-[72px]"
        } ${
          zone === "hidden" ? "-translate-x-[calc(100%+10px)]" : "translate-x-0"
        }`}
        style={{
          transitionTimingFunction: PANEL_EASE,
          transitionDuration: reducedMotion ? "0ms" : `${panelMs}ms`,
        }}
        onPointerEnter={handleAsideEnter}
        onPointerLeave={handleAsideLeave}
        onFocus={handleAsideFocus}
        onBlur={handleAsideBlur}
      >
        <SidebarContent rail={zone !== "full"} />
      </aside>

      {sheetOpen ? (
        <div className="fixed inset-0 z-50 md:hidden">
          <button
            type="button"
            aria-label="Close menu"
            className="absolute inset-0 bg-ink/30 backdrop-blur-sm"
            onClick={() => setSheetOpen(false)}
          />
          <aside
            role="dialog"
            aria-modal="true"
            aria-label="Menu"
            className="absolute inset-y-0 left-0 flex w-72 flex-col border-r border-rule bg-surface shadow-raised"
          >
            <button
              ref={closeButtonRef}
              type="button"
              aria-label="Close menu"
              onClick={() => setSheetOpen(false)}
              className="absolute top-4 right-4 z-10 flex size-10 items-center justify-center rounded-xl border border-rule bg-surface text-ink-muted transition-colors hover:bg-surface-tint hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink"
            >
              <XIcon className="size-4" />
            </button>
            <div className="min-h-0 flex-1 overflow-y-auto">
              <SidebarContent onNavigate={() => setSheetOpen(false)} />
            </div>
          </aside>
        </div>
      ) : null}

      <div className="relative z-10 flex min-h-screen flex-col">
        <ContractConfigBanner />
        <main
          id="main-content"
          tabIndex={-1}
          className="mx-auto w-full max-w-2xl flex-1 px-4 pt-6 pb-12 focus:outline-none md:pt-16"
        >
          <div className="mb-5 flex md:pointer-fine:hidden">
            <button
              type="button"
              aria-label="Open menu"
              aria-haspopup="dialog"
              className="flex size-11 items-center justify-center rounded-xl border border-rule bg-surface text-ink shadow-card transition-colors hover:bg-surface-tint focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink"
              onClick={() => setSheetOpen(true)}
            >
              <LogoMark size={22} />
            </button>
          </div>
          <PersonaHint />
          {children}
        </main>
        <div className="mx-auto w-full max-w-2xl px-4">
          <SiteFooter />
        </div>
      </div>
    </div>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  if (pathname === "/") return <>{children}</>;
  return <AppShellFrame>{children}</AppShellFrame>;
}
