import React, { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { ipc } from "../../lib/ipc";
import { formatBytes } from "../../lib/format";
import type { HexChunk, VfsEntry } from "../../types/vfs";

interface HexViewerProps {
  entry: VfsEntry;
}

const PAGE_BYTES = 4096;

export const HexViewer: React.FC<HexViewerProps> = ({ entry }) => {
  const [offset, setOffset] = useState(0);
  const [jumpInput, setJumpInput] = useState("0x0");
  const [chunk, setChunk] = useState<HexChunk | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setOffset(0);
  }, [entry.uri]);

  useEffect(() => {
    let active = true;
    ipc
      .readHexChunk(entry.uri, offset, PAGE_BYTES)
      .then((res) => {
        if (active) {
          setChunk(res);
          setError(null);
        }
      })
      .catch((err) => {
        if (active) setError(String(err));
      });
    return () => {
      active = false;
    };
  }, [entry.uri, offset]);

  const handleJump = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = jumpInput.trim().toLowerCase();
    const parsed = cleaned.startsWith("0x")
      ? parseInt(cleaned.slice(2), 16)
      : parseInt(cleaned, 10);
    if (!Number.isNaN(parsed) && parsed >= 0) {
      const aligned = Math.floor(parsed / 16) * 16;
      setOffset(Math.min(aligned, Math.max(0, (chunk?.total_size ?? 0) - 16)));
    }
  };

  const rows: { addr: number; slice: number[] }[] = [];
  if (chunk) {
    for (let i = 0; i < chunk.bytes.length; i += 16) {
      rows.push({
        addr: chunk.offset + i,
        slice: chunk.bytes.slice(i, i + 16),
      });
    }
  }

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between border-b border-zinc-800 bg-zinc-900/70 px-3 py-1.5 text-xs">
        <form onSubmit={handleJump} className="flex items-center gap-2">
          <span className="text-zinc-400">Offset:</span>
          <input
            type="text"
            value={jumpInput}
            onChange={(e) => setJumpInput(e.target.value)}
            className="w-28 rounded border border-zinc-700 bg-zinc-950 px-2 py-0.5 font-mono text-zinc-100"
          />
          <button
            type="submit"
            className="rounded border border-zinc-700 bg-zinc-800 px-2 py-0.5 hover:bg-zinc-700"
          >
            Go
          </button>
        </form>

        <div className="flex items-center gap-2 text-zinc-400">
          <span className="font-mono">
            0x{offset.toString(16).toUpperCase().padStart(8, "0")} /{" "}
            {formatBytes(chunk?.total_size ?? entry.size)}
          </span>
          <button
            type="button"
            disabled={offset === 0}
            onClick={() => setOffset((o) => Math.max(0, o - PAGE_BYTES))}
            className="rounded border border-zinc-700 bg-zinc-800 p-1 hover:bg-zinc-700 disabled:opacity-40"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            disabled={!chunk || offset + PAGE_BYTES >= chunk.total_size}
            onClick={() => setOffset((o) => o + PAGE_BYTES)}
            className="rounded border border-zinc-700 bg-zinc-800 p-1 hover:bg-zinc-700 disabled:opacity-40"
          >
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {error ? (
        <div className="p-4 text-xs text-rose-400">{error}</div>
      ) : (
        <div className="flex-1 overflow-auto bg-zinc-950 p-3 font-mono text-xs leading-5">
          {rows.map((row) => {
            const addrHex = row.addr.toString(16).toUpperCase().padStart(8, "0");
            const hexCols = Array.from({ length: 16 }, (_, i) =>
              i < row.slice.length
                ? row.slice[i].toString(16).toUpperCase().padStart(2, "0")
                : "  ",
            );
            const ascii = row.slice
              .map((b) => (b >= 32 && b <= 126 ? String.fromCharCode(b) : "."))
              .join("");

            return (
              <div key={row.addr} className="flex gap-4 hover:bg-zinc-900/80">
                <span className="text-amber-400/80">{addrHex}</span>
                <span className="text-zinc-200">
                  {hexCols.slice(0, 8).join(" ")}
                  {"  "}
                  {hexCols.slice(8, 16).join(" ")}
                </span>
                <span className="text-emerald-400/90">{ascii}</span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
