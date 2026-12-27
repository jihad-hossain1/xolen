import React, { useEffect, useRef, useState } from "react";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import "@xterm/xterm/css/xterm.css";
import { ipc } from "../../lib/ipc";
import { getTerminalTheme } from "../../lib/terminalThemes";
import { applyStickyModifiers, clampTerminalFontSize } from "../../lib/androidTerminalKeys";
import { classifyZoomKeyEvent, createWheelStepAccumulator } from "../../lib/uiZoom";
import type { TerminalCursorMetrics } from "../../lib/terminalSuggestions";
import type { SshHostExecOptions } from "../../types/vfs";

export interface StickyModifierState {
  ctrl: boolean;
  alt: boolean;
  onConsume?: () => void;
}

interface PtyTerminalPaneProps {
  sessionId: string;
  kind: "local" | "ssh";
  isVisible: boolean;
  themeId?: string | null;
  fontSize?: number;
  fontFamily?: string;
  stickyModifiersRef?: React.MutableRefObject<StickyModifierState>;
  interceptDataRef?: React.MutableRefObject<((data: string) => string) | null>;
  touchCursorMode?: boolean;
  onRegisterFocus?: (focusFn: () => void) => void;
  onCursorPositionChange?: (metrics: TerminalCursorMetrics) => void;
  cwd?: string | null;
  sshOpts?: SshHostExecOptions;
  startupCommand?: string | null;
  onExit?: (exitCode: number) => void;
  onError?: (msg: string) => void;
}

const DEFAULT_FONT_FAMILY =
  '"JetBrains Mono", "Fira Code", ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';

export const PtyTerminalPane: React.FC<PtyTerminalPaneProps> = ({
  sessionId,
  kind,
  isVisible,
  themeId,
  fontSize = 13,
  fontFamily = DEFAULT_FONT_FAMILY,
  stickyModifiersRef,
  interceptDataRef,
  touchCursorMode = false,
  onRegisterFocus,
  onCursorPositionChange,
  cwd,
  sshOpts,
  startupCommand,
  onExit,
  onError,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const termRef = useRef<Terminal | null>(null);
  const fitRef = useRef<FitAddon | null>(null);
  const startedRef = useRef(false);
  const touchOriginRef = useRef<{ x: number; y: number } | null>(null);
  const onCursorChangeRef = useRef(onCursorPositionChange);
  onCursorChangeRef.current = onCursorPositionChange;
  const [localFontSize, setLocalFontSize] = useState(fontSize);
  const themeDef = getTerminalTheme(themeId);

  useEffect(() => {
    setLocalFontSize(fontSize);
  }, [fontSize]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const term = new Terminal({
      cursorBlink: true,
      fontSize,
      fontFamily,
      theme: themeDef.theme,
      scrollback: 5000,
      smoothScrollDuration: 0,
      scrollSensitivity: 1.5,
      fastScrollSensitivity: 5,
    });

    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(el);
    fit.fit();

    termRef.current = term;
    fitRef.current = fit;
    onRegisterFocus?.(() => term.focus());

    let cursorRafId: { current: number | null } = { current: null };

    const emitCursor = () => {
      const cb = onCursorChangeRef.current;
      if (!cb || disposed) return;
      const screenEl = el.querySelector(".xterm-screen") as HTMLElement | null;
      if (!screenEl || !term.cols || !term.rows) return;
      const containerRect = el.getBoundingClientRect();
      const screenRect = screenEl.getBoundingClientRect();
      if (!screenRect.width || !screenRect.height) return;
      cb({
        cursorX: term.buffer.active.cursorX,
        cursorY: term.buffer.active.cursorY,
        cellWidth: screenRect.width / term.cols,
        cellHeight: screenRect.height / term.rows,
        offsetLeft: screenRect.left - containerRect.left,
        offsetTop: screenRect.top - containerRect.top,
        containerWidth: containerRect.width,
        containerHeight: containerRect.height,
      });
    };

    const scheduleCursorEmit = () => {
      if (!onCursorChangeRef.current || disposed || cursorRafId.current !== null) return;
      cursorRafId.current = window.requestAnimationFrame(() => {
        cursorRafId.current = null;
        emitCursor();
      });
    };

    const cursorDisp = term.onCursorMove(() => scheduleCursorEmit());

    let unlistenOut: (() => void) | null = null;
    let unlistenExit: (() => void) | null = null;
    let disposed = false;

    const setup = async () => {
      const offOut = await ipc.onPtyOutput((payload) => {
        if (!disposed && payload.session_id === sessionId) {
          if (onCursorChangeRef.current) {
            term.write(payload.data, scheduleCursorEmit);
          } else {
            term.write(payload.data);
          }
        }
      });
      if (disposed) {
        offOut();
        return;
      }
      unlistenOut = offOut;

      const offExit = await ipc.onPtyExit((payload) => {
        if (!disposed && payload.session_id === sessionId) {
          term.writeln(
            `\r\n\x1b[90m[Process exited with code ${payload.exit_code}]\x1b[0m`,
          );
          onExit?.(payload.exit_code);
        }
      });
      if (disposed) {
        offExit();
        return;
      }
      unlistenExit = offExit;

      if (disposed || startedRef.current) return;
      startedRef.current = true;

      const cols = Math.max(20, term.cols || 80);
      const rows = Math.max(5, term.rows || 24);

      try {
        if (kind === "ssh" && sshOpts) {
          await ipc.ptyStartSsh(
            sessionId,
            cols,
            rows,
            sshOpts,
            startupCommand ?? null,
          );
        } else {
          await ipc.ptyStartLocal(sessionId, cols, rows, cwd ?? null);
        }
      } catch (err) {
        const msg = String(err);
        term.writeln(`\x1b[31mFailed to start terminal session: ${msg}\x1b[0m`);
        onError?.(msg);
      }
    };

    void setup();

    const dataDisp = term.onData((data) => {
      let payload = data;
      const mods = stickyModifiersRef?.current;
      if (mods && (mods.ctrl || mods.alt)) {
        payload = applyStickyModifiers(payload, mods.ctrl, mods.alt);
        mods.onConsume?.();
      }
      const interceptor = interceptDataRef?.current;
      if (interceptor) {
        payload = interceptor(payload);
      }
      if (payload) {
        void ipc.ptyWrite(sessionId, payload);
      }
    });

    const ro = new ResizeObserver(() => {
      if (!el.offsetWidth || !el.offsetHeight) return;
      try {
        fit.fit();
        void ipc.ptyResize(sessionId, term.cols, term.rows);
        emitCursor();
      } catch {
        // Ignore transient resize errors
      }
    });
    ro.observe(el);

    return () => {
      disposed = true;
      if (cursorRafId.current !== null) {
        window.cancelAnimationFrame(cursorRafId.current);
        cursorRafId.current = null;
      }
      ro.disconnect();
      cursorDisp.dispose();
      dataDisp.dispose();
      unlistenOut?.();
      unlistenExit?.();
      term.dispose();
      termRef.current = null;
      fitRef.current = null;
    };
    // Intentionally initialize PTY once per sessionId
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId]);

  // Silky 60/120fps pixel-level kinetic touch scrolling for Android/iOS WebViews
  useEffect(() => {
    const el = containerRef.current;
    if (!el || touchCursorMode) return;

    let active = false;
    let dragging = false;
    let startY = 0;
    let lastY = 0;
    let lineRemainder = 0;
    let rafId: number | null = null;
    // Rolling recent touch samples (~90ms window) for accurate, jitter-free flick velocity
    let samples: Array<{ y: number; t: number }> = [];

    const stopMomentum = () => {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
    };

    const getViewport = (): HTMLElement | null =>
      el.querySelector(".xterm-viewport") as HTMLElement | null;

    const getCellHeight = (term: Terminal): number => {
      const screenEl = el.querySelector(".xterm-screen") as HTMLElement | null;
      if (screenEl && term.rows > 0) {
        const h = screenEl.getBoundingClientRect().height / term.rows;
        if (h > 4) return h;
      }
      return Math.max(14, (term.options.fontSize ?? 13) * 1.25);
    };

    const scrollByPx = (deltaFingerY: number): boolean => {
      const term = termRef.current;
      if (!term) return false;

      if (term.buffer.active.type === "alternate") {
        const cellH = getCellHeight(term);
        lineRemainder += -deltaFingerY / cellH;
        const wholeLines =
          lineRemainder > 0 ? Math.floor(lineRemainder) : Math.ceil(lineRemainder);
        if (wholeLines !== 0) {
          lineRemainder -= wholeLines;
          const seq = wholeLines > 0 ? "\x1b[B" : "\x1b[A";
          const count = Math.min(Math.abs(wholeLines), 5);
          void ipc.ptyWrite(sessionId, seq.repeat(count));
        }
        return true;
      }

      const vp = getViewport();
      if (vp && vp.scrollHeight > vp.clientHeight) {
        const prev = vp.scrollTop;
        const maxScroll = vp.scrollHeight - vp.clientHeight;
        const next = Math.max(0, Math.min(maxScroll, prev - deltaFingerY));
        vp.scrollTop = next;
        return Math.abs(next - prev) > 0.05;
      }

      // Fallback if viewport hasn't overflowed yet
      const cellH = getCellHeight(term);
      lineRemainder += -deltaFingerY / cellH;
      const wholeLines =
        lineRemainder > 0 ? Math.floor(lineRemainder) : Math.ceil(lineRemainder);
      if (wholeLines !== 0) {
        lineRemainder -= wholeLines;
        term.scrollLines(wholeLines);
      }
      return true;
    };

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) return;
      stopMomentum();
      active = true;
      dragging = false;
      const y = e.touches[0].clientY;
      const now = performance.now();
      startY = y;
      lastY = y;
      lineRemainder = 0;
      samples = [{ y, t: now }];
    };

    const onTouchMove = (e: TouchEvent) => {
      if (!active || e.touches.length !== 1) return;
      const y = e.touches[0].clientY;
      const now = performance.now();
      if (!dragging) {
        if (Math.abs(y - startY) < 3) return;
        dragging = true;
      }
      e.preventDefault();
      const dy = y - lastY;
      lastY = y;
      samples.push({ y, t: now });
      const cutoff = now - 90;
      while (samples.length > 2 && samples[0].t < cutoff) {
        samples.shift();
      }
      scrollByPx(dy);
    };

    const onTouchEnd = () => {
      if (!active) return;
      active = false;
      if (!dragging) return;
      dragging = false;

      if (samples.length < 2) return;
      const first = samples[0];
      const last = samples[samples.length - 1];
      const elapsed = Math.max(1, last.t - first.t);
      // Cap extreme velocity spikes while preserving crisp fast flicks
      let v = Math.max(-4.5, Math.min(4.5, (last.y - first.y) / elapsed));
      if (Math.abs(v) < 0.06) return;

      let prevFrame = performance.now();
      const step = (now: number) => {
        const dt = Math.min(32, Math.max(1, now - prevFrame));
        prevFrame = now;
        const moved = scrollByPx(v * dt);
        // Silky native-feel deceleration (~0.95 per 16ms frame)
        v *= Math.pow(0.95, dt / 16);
        if (moved && Math.abs(v) > 0.02) {
          rafId = window.requestAnimationFrame(step);
        } else {
          rafId = null;
        }
      };
      rafId = window.requestAnimationFrame(step);
    };

    el.addEventListener("touchstart", onTouchStart, { passive: true });
    el.addEventListener("touchmove", onTouchMove, { passive: false });
    el.addEventListener("touchend", onTouchEnd, { passive: true });
    el.addEventListener("touchcancel", onTouchEnd, { passive: true });

    return () => {
      stopMomentum();
      el.removeEventListener("touchstart", onTouchStart);
      el.removeEventListener("touchmove", onTouchMove);
      el.removeEventListener("touchend", onTouchEnd);
      el.removeEventListener("touchcancel", onTouchEnd);
    };
  }, [sessionId, touchCursorMode]);

  useEffect(() => {
    const term = termRef.current;
    if (!term) return;
    term.options.theme = themeDef.theme;
  }, [themeDef]);

  useEffect(() => {
    const term = termRef.current;
    if (!term) return;
    term.options.fontSize = localFontSize;
    term.options.fontFamily = fontFamily;
    try {
      fitRef.current?.fit();
      void ipc.ptyResize(sessionId, term.cols, term.rows);
    } catch {
      // Ignore transient resize errors
    }
  }, [localFontSize, fontFamily, sessionId]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const onKey = (e: KeyboardEvent) => {
      if (!isVisible) return;
      const active = document.activeElement;
      const targetNode = e.target as Node | null;
      if (!el.contains(active) && !(targetNode && el.contains(targetNode))) return;
      const zoomAction = classifyZoomKeyEvent(e);
      if (!zoomAction) return;
      e.preventDefault();
      e.stopPropagation();
      if (zoomAction === "in") setLocalFontSize((s) => clampTerminalFontSize(s + 1));
      else if (zoomAction === "out") setLocalFontSize((s) => clampTerminalFontSize(s - 1));
      else setLocalFontSize(fontSize);
    };

    const consumeWheel = createWheelStepAccumulator();
    const onWheel = (e: WheelEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      e.preventDefault();
      e.stopPropagation();
      const dir = consumeWheel(e);
      if (dir !== 0) {
        setLocalFontSize((s) => clampTerminalFontSize(s + dir));
      }
    };

    window.addEventListener("keydown", onKey, true);
    el.addEventListener("wheel", onWheel, { passive: false, capture: true });
    return () => {
      window.removeEventListener("keydown", onKey, true);
      el.removeEventListener("wheel", onWheel, { capture: true });
    };
  }, [isVisible, fontSize]);

  useEffect(() => {
    if (!isVisible) return;
    const id = window.setTimeout(() => {
      try {
        fitRef.current?.fit();
        const term = termRef.current;
        if (term) {
          term.focus();
          void ipc.ptyResize(sessionId, term.cols, term.rows);
        }
      } catch {
        // Ignore fit while hidden
      }
    }, 30);
    return () => window.clearTimeout(id);
  }, [isVisible, sessionId]);

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (!touchCursorMode || e.touches.length !== 1) return;
    touchOriginRef.current = {
      x: e.touches[0].clientX,
      y: e.touches[0].clientY,
    };
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (!touchCursorMode || !touchOriginRef.current || e.touches.length !== 1) {
      return;
    }
    const STEP = 24;
    const dx = e.touches[0].clientX - touchOriginRef.current.x;
    const dy = e.touches[0].clientY - touchOriginRef.current.y;
    if (Math.abs(dx) < STEP && Math.abs(dy) < STEP) return;
    e.preventDefault();
    if (Math.abs(dx) >= Math.abs(dy)) {
      void ipc.ptyWrite(sessionId, dx > 0 ? "\x1b[C" : "\x1b[D");
    } else {
      void ipc.ptyWrite(sessionId, dy > 0 ? "\x1b[B" : "\x1b[A");
    }
    touchOriginRef.current = {
      x: e.touches[0].clientX,
      y: e.touches[0].clientY,
    };
  };

  const handleTouchEnd = () => {
    touchOriginRef.current = null;
  };

  return (
    <div
      data-zoom-scope="local"
      style={{ backgroundColor: themeDef.theme.background }}
      className="h-full w-full overflow-hidden p-1.5"
    >
      <div
        ref={containerRef}
        onTouchStart={touchCursorMode ? handleTouchStart : undefined}
        onTouchMove={touchCursorMode ? handleTouchMove : undefined}
        onTouchEnd={touchCursorMode ? handleTouchEnd : undefined}
        className={`h-full w-full overflow-hidden ${
          touchCursorMode ? "touch-none" : ""
        }`}
      />
    </div>
  );
};
