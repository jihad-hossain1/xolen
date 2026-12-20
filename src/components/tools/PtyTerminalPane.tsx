import React, { useEffect, useRef } from "react";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import "@xterm/xterm/css/xterm.css";
import { ipc } from "../../lib/ipc";
import type { SshHostExecOptions } from "../../types/vfs";

interface PtyTerminalPaneProps {
  sessionId: string;
  kind: "local" | "ssh";
  isVisible: boolean;
  cwd?: string | null;
  sshOpts?: SshHostExecOptions;
  startupCommand?: string | null;
  onExit?: (exitCode: number) => void;
  onError?: (msg: string) => void;
}

export const PtyTerminalPane: React.FC<PtyTerminalPaneProps> = ({
  sessionId,
  kind,
  isVisible,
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

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const term = new Terminal({
      cursorBlink: true,
      fontSize: 13,
      fontFamily:
        '"JetBrains Mono", "Fira Code", ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
      theme: {
        background: "#09090b",
        foreground: "#f4f4f5",
        cursor: "#f59e0b",
        selectionBackground: "rgba(245, 158, 11, 0.28)",
        black: "#18181b",
        red: "#f87171",
        green: "#4ade80",
        yellow: "#fbbf24",
        blue: "#60a5fa",
        magenta: "#e879f9",
        cyan: "#22d3ee",
        white: "#e4e4e7",
        brightBlack: "#52525b",
        brightRed: "#fca5a5",
        brightGreen: "#86efac",
        brightYellow: "#fde68a",
        brightBlue: "#93c5fd",
        brightMagenta: "#f0abfc",
        brightCyan: "#67e8f9",
        brightWhite: "#fafafa",
      },
      scrollback: 5000,
    });

    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(el);
    fit.fit();

    termRef.current = term;
    fitRef.current = fit;

    let unlistenOut: (() => void) | null = null;
    let unlistenExit: (() => void) | null = null;
    let disposed = false;

    const setup = async () => {
      unlistenOut = await ipc.onPtyOutput((payload) => {
        if (!disposed && payload.session_id === sessionId) {
          term.write(payload.data);
        }
      });

      unlistenExit = await ipc.onPtyExit((payload) => {
        if (!disposed && payload.session_id === sessionId) {
          term.writeln(
            `\r\n\x1b[90m[Process exited with code ${payload.exit_code}]\x1b[0m`,
          );
          onExit?.(payload.exit_code);
        }
      });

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
      void ipc.ptyWrite(sessionId, data);
    });

    const ro = new ResizeObserver(() => {
      if (!el.offsetWidth || !el.offsetHeight) return;
      try {
        fit.fit();
        void ipc.ptyResize(sessionId, term.cols, term.rows);
      } catch {
        // Ignore transient resize errors
      }
    });
    ro.observe(el);

    return () => {
      disposed = true;
      ro.disconnect();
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

  return (
    <div
      ref={containerRef}
      className="h-full w-full overflow-hidden bg-[#09090b] p-1.5"
    />
  );
};
