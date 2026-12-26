"use client";

import { useSyncExternalStore } from "react";
import { useTheme } from "next-themes";
import { Moon, Sun } from "lucide-react";

/**
 * Minimal single-icon theme toggle, rendered in the header's action
 * cluster next to the primary CTA.
 *
 * One button toggles between the light and dark schemes (the resolved
 * scheme decides the icon and the label). There is deliberately no
 * three-icon pill: the control should be one quiet icon button.
 *
 * It renders a same-size skeleton until the client has hydrated: with
 * JavaScript off the button cannot change anything, so showing a live
 * control would be misleading. The skeleton keeps the header footprint
 * stable while hydrating.
 *
 * Hydration-safe: subscribes via an external store (the html element's
 * class attribute) so server and first client paint render the same
 * neutral skeleton, then the active icon is applied after mount without
 * setState-in-effect.
 */

// External store: tracks whether the component has mounted on the client.
// The server snapshot returns false (skeleton); the client snapshot
// returns true after the first read. This is a stable pattern that
// does not trigger setState-in-effect lint warnings.
let mounted = false;
const mountListeners = new Set<() => void>();
function notifyMount() {
  mounted = true;
  mountListeners.forEach((l) => l());
}
function subscribeMount(listener: () => void) {
  mountListeners.add(listener);
  // Schedule mount notification via microtask so it fires after hydration
  if (!mounted) {
    queueMicrotask(notifyMount);
  }
  return () => {
    mountListeners.delete(listener);
  };
}
function getClientSnapshot() {
  return mounted;
}
function getServerSnapshot() {
  return false;
}

export function ThemeToggle() {
  const { resolvedTheme, setTheme } = useTheme();
  const isMounted = useSyncExternalStore(
    subscribeMount,
    getClientSnapshot,
    getServerSnapshot
  );

  // Without JavaScript this button cannot do anything, so it is not
  // rendered at all. The hero's no-JS test asserts exactly this.
  if (!isMounted) {
    return (
      <div
        aria-hidden="true"
        className="h-10 w-10 rounded-lg border border-slate-200 bg-white/40 dark:border-slate-700 dark:bg-slate-800/60"
      />
    );
  }

  const isDark = resolvedTheme === "dark";
  const nextTheme = isDark ? "light" : "dark";
  const label = isDark ? "Switch to light theme" : "Switch to dark theme";

  return (
    <button
      type="button"
      onClick={() => setTheme(nextTheme)}
      aria-label={label}
      aria-pressed={isDark}
      title={label}
      suppressHydrationWarning
      className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition-colors hover:border-slate-300 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0B63CE] focus-visible:ring-offset-2 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:text-white"
    >
      {isDark ? (
        <Sun className="h-[18px] w-[18px]" aria-hidden="true" />
      ) : (
        <Moon className="h-[18px] w-[18px]" aria-hidden="true" />
      )}
      <span className="sr-only">Current theme: {resolvedTheme ?? "system"}</span>
    </button>
  );
}
