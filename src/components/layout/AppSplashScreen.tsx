import React, { useEffect, useRef, useState } from "react";
import pkg from "../../../package.json";
import { useXolenStore } from "../../store/useXolenStore";
import { XolenLogo } from "../common/XolenLogo";

const MIN_DISPLAY_MS = 400;
const FADE_DURATION_MS = 260;
const SAFETY_TIMEOUT_MS = 5000;

export const AppSplashScreen: React.FC = () => {
  const startupReady = useXolenStore((s) => s.startupReady);
  const startupStatus = useXolenStore((s) => s.startupStatus);

  const mountedAtRef = useRef<number>(Date.now());
  const [fading, setFading] = useState(false);
  const [dismissed, setDismissed] = useState(false);

  // Hand off seamlessly from the pre-React #boot-splash element in index.html
  useEffect(() => {
    const bootEl = document.getElementById("boot-splash");
    if (bootEl) bootEl.remove();
  }, []);

  // Hard safety timeout so a backend/IPC hang can never trap the user
  useEffect(() => {
    const safety = window.setTimeout(() => {
      setFading(true);
    }, SAFETY_TIMEOUT_MS);
    return () => window.clearTimeout(safety);
  }, []);

  // Trigger smooth fade-out once initialization finishes + minimum display time elapsed
  useEffect(() => {
    if (!startupReady || fading) return;
    const elapsed = Date.now() - mountedAtRef.current;
    const remaining = Math.max(0, MIN_DISPLAY_MS - elapsed);
    const timer = window.setTimeout(() => {
      setFading(true);
    }, remaining);
    return () => window.clearTimeout(timer);
  }, [startupReady, fading]);

  // Unmount completely after fade-out completes
  useEffect(() => {
    if (!fading || dismissed) return;
    const timer = window.setTimeout(() => {
      setDismissed(true);
    }, FADE_DURATION_MS);
    return () => window.clearTimeout(timer);
  }, [fading, dismissed]);

  if (dismissed) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label="Loading XOLEN"
      className={`fixed inset-0 z-[100] flex flex-col items-center justify-center bg-zinc-950 text-zinc-100 transition-opacity duration-250 ${
        fading ? "pointer-events-none opacity-0" : "opacity-100"
      }`}
    >
      <div className="flex flex-col items-center gap-4 px-6 text-center">
        <div className="flex h-16 w-16 items-center justify-center rounded-2xl border border-zinc-800 bg-zinc-900/90 p-3 shadow-2xl">
          <XolenLogo className="h-9 w-auto animate-pulse" />
        </div>

        <div className="flex items-center gap-2">
          <span className="text-lg font-bold tracking-[0.16em] text-zinc-100">
            XOLEN
          </span>
          <span className="rounded-full border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-amber-300">
            v{pkg.version}
          </span>
        </div>

        <div className="h-1 w-44 overflow-hidden rounded-full bg-zinc-800">
          <div className="xolen-splash-bar h-full w-2/5 rounded-full bg-amber-500" />
        </div>

        <p className="min-h-[1rem] text-[11px] font-medium text-zinc-400">
          {startupStatus}
        </p>
      </div>
    </div>
  );
};
