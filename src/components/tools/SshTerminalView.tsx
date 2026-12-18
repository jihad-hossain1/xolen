import React, { useState } from "react";
import { Play, Terminal, Trash2, X } from "lucide-react";
import { ipc } from "../../lib/ipc";

interface SshTerminalViewProps {
  onClose: () => void;
}

interface CommandLog {
  id: number;
  command: string;
  stdout: string;
  stderr: string;
  exitCode: number;
}

export const SshTerminalView: React.FC<SshTerminalViewProps> = ({ onClose }) => {
  const [host, setHost] = useState("");
  const [port, setPort] = useState("22");
  const [username, setUsername] = useState("");
  const [command, setCommand] = useState("");
  const [running, setRunning] = useState(false);
  const [logs, setLogs] = useState<CommandLog[]>([]);

  const handleRun = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!host.trim() || !command.trim()) return;
    setRunning(true);
    const cmdText = command.trim();
    setCommand("");
    try {
      const res = await ipc.sshExec(
        host.trim(),
        port ? Number(port) : null,
        username.trim() || null,
        cmdText,
      );
      setLogs((prev) => [
        ...prev,
        {
          id: Date.now(),
          command: cmdText,
          stdout: res.stdout,
          stderr: res.stderr,
          exitCode: res.exit_code,
        },
      ]);
    } catch (err) {
      setLogs((prev) => [
        ...prev,
        {
          id: Date.now(),
          command: cmdText,
          stdout: "",
          stderr: String(err),
          exitCode: -1,
        },
      ]);
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4">
      <div className="flex h-[82vh] w-[88vw] max-w-4xl flex-col overflow-hidden rounded-lg border border-zinc-700 bg-zinc-900 shadow-2xl">
        <div className="flex items-center justify-between border-b border-zinc-800 px-4 py-2.5 text-xs">
          <div className="flex items-center gap-2">
            <Terminal className="h-4 w-4 text-emerald-400" />
            <span className="font-semibold text-zinc-100">SSH Shell</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setLogs([])}
              className="flex items-center gap-1 rounded border border-zinc-700 bg-zinc-800 px-2 py-0.5 text-zinc-300 hover:bg-zinc-700"
            >
              <Trash2 className="h-3 w-3" />
              Clear
            </button>
            <button type="button" onClick={onClose} className="text-zinc-400 hover:text-zinc-100">
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-2 border-b border-zinc-800 bg-zinc-950/80 p-3 text-xs">
          <input
            placeholder="Host (e.g. 192.168.1.50 or server.local)"
            value={host}
            onChange={(e) => setHost(e.target.value)}
            className="rounded border border-zinc-700 bg-zinc-900 px-2.5 py-1 font-mono text-zinc-100"
          />
          <input
            placeholder="Username (optional)"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            className="rounded border border-zinc-700 bg-zinc-900 px-2.5 py-1 font-mono text-zinc-100"
          />
          <input
            placeholder="Port (22)"
            value={port}
            onChange={(e) => setPort(e.target.value)}
            className="rounded border border-zinc-700 bg-zinc-900 px-2.5 py-1 font-mono text-zinc-100"
          />
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto bg-zinc-950 p-3 font-mono text-xs">
          {logs.length === 0 ? (
            <div className="text-zinc-500">
              Enter a remote SSH host (using your SSH keys / ~/.ssh/config) and run a command below.
            </div>
          ) : (
            logs.map((entry) => (
              <div key={entry.id} className="space-y-1">
                <div className="flex items-center justify-between text-amber-400">
                  <span>$ {entry.command}</span>
                  <span
                    className={`rounded px-1.5 py-0.5 text-[10px] ${
                      entry.exitCode === 0
                        ? "bg-emerald-500/20 text-emerald-300"
                        : "bg-rose-500/20 text-rose-300"
                    }`}
                  >
                    exit {entry.exitCode}
                  </span>
                </div>
                {entry.stdout && (
                  <pre className="whitespace-pre-wrap text-zinc-200">{entry.stdout}</pre>
                )}
                {entry.stderr && (
                  <pre className="whitespace-pre-wrap text-rose-400">{entry.stderr}</pre>
                )}
              </div>
            ))
          )}
        </div>

        <form onSubmit={handleRun} className="flex gap-2 border-t border-zinc-800 bg-zinc-900 p-2.5 text-xs">
          <input
            type="text"
            placeholder="Command to execute (e.g. ls -la, uname -a, df -h)"
            value={command}
            onChange={(e) => setCommand(e.target.value)}
            className="flex-1 rounded border border-zinc-700 bg-zinc-950 px-3 py-1.5 font-mono text-zinc-100 outline-none focus:border-emerald-500"
          />
          <button
            type="submit"
            disabled={running}
            className="flex items-center gap-1.5 rounded bg-emerald-600 px-3 py-1.5 font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
          >
            <Play className="h-3.5 w-3.5" />
            {running ? "Running..." : "Run"}
          </button>
        </form>
      </div>
    </div>
  );
};
