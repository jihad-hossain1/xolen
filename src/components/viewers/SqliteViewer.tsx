import React, { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, Database, Table2 } from "lucide-react";
import { ipc } from "../../lib/ipc";
import type { SqlitePageResult, SqliteTableInfo, VfsEntry } from "../../types/vfs";

interface SqliteViewerProps {
  entry: VfsEntry;
}

const PAGE_SIZE = 100;

export const SqliteViewer: React.FC<SqliteViewerProps> = ({ entry }) => {
  const [tables, setTables] = useState<SqliteTableInfo[]>([]);
  const [activeTable, setActiveTable] = useState<string | null>(null);
  const [page, setPage] = useState<SqlitePageResult | null>(null);
  const [offset, setOffset] = useState(0);
  const [showSchema, setShowSchema] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setError(null);
    ipc
      .sqliteTables(entry.path)
      .then((list) => {
        setTables(list);
        if (list.length > 0) {
          setActiveTable(list[0].name);
          setOffset(0);
        }
      })
      .catch((err) => setError(String(err)));
  }, [entry.path]);

  useEffect(() => {
    if (!activeTable) return;
    ipc
      .sqlitePage(entry.path, activeTable, PAGE_SIZE, offset)
      .then(setPage)
      .catch((err) => setError(String(err)));
  }, [entry.path, activeTable, offset]);

  const currentMeta = tables.find((t) => t.name === activeTable);

  return (
    <div className="flex h-full overflow-hidden">
      {/* Table Sidebar */}
      <aside className="w-56 shrink-0 overflow-y-auto border-r border-zinc-800 bg-zinc-900/60 p-2">
        <div className="mb-2 flex items-center gap-1.5 px-2 text-xs font-semibold text-zinc-300">
          <Database className="h-3.5 w-3.5 text-amber-400" />
          <span>Tables ({tables.length})</span>
        </div>
        {tables.map((t) => (
          <button
            key={t.name}
            type="button"
            onClick={() => {
              setActiveTable(t.name);
              setOffset(0);
            }}
            className={`flex w-full items-center justify-between rounded px-2 py-1.5 text-left text-xs ${
              activeTable === t.name
                ? "bg-amber-500/20 text-amber-200"
                : "text-zinc-300 hover:bg-zinc-800"
            }`}
          >
            <span className="flex items-center gap-1.5 truncate">
              <Table2 className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
              <span className="truncate">{t.name}</span>
            </span>
            <span className="shrink-0 font-mono text-[10px] text-zinc-500">{t.row_count}</span>
          </button>
        ))}
      </aside>

      {/* Table Data */}
      <div className="flex min-w-0 flex-1 flex-col">
        {error && <div className="bg-rose-500/15 px-3 py-2 text-xs text-rose-300">{error}</div>}

        <div className="flex items-center justify-between border-b border-zinc-800 bg-zinc-900/40 px-3 py-1.5 text-xs">
          <div className="flex items-center gap-2">
            <span className="font-semibold text-zinc-200">{activeTable ?? "Select a table"}</span>
            {currentMeta?.sql && (
              <button
                type="button"
                onClick={() => setShowSchema((s) => !s)}
                className="rounded border border-zinc-700 bg-zinc-800 px-2 py-0.5 text-[11px] text-zinc-300 hover:bg-zinc-700"
              >
                {showSchema ? "Hide Schema" : "Show Schema"}
              </button>
            )}
          </div>

          {page && (
            <div className="flex items-center gap-2 text-zinc-400">
              <span>
                Rows {page.offset + 1}–{Math.min(page.offset + page.rows.length, page.total_rows)}{" "}
                of {page.total_rows}
              </span>
              <button
                type="button"
                disabled={offset === 0}
                onClick={() => setOffset((o) => Math.max(0, o - PAGE_SIZE))}
                className="rounded border border-zinc-700 bg-zinc-800 p-1 disabled:opacity-40"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                disabled={offset + PAGE_SIZE >= page.total_rows}
                onClick={() => setOffset((o) => o + PAGE_SIZE)}
                className="rounded border border-zinc-700 bg-zinc-800 p-1 disabled:opacity-40"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </div>

        {showSchema && currentMeta?.sql && (
          <pre className="border-b border-zinc-800 bg-zinc-950 p-3 font-mono text-[11px] text-emerald-400 overflow-x-auto">
            {currentMeta.sql}
          </pre>
        )}

        <div className="flex-1 overflow-auto">
          {page && (
            <table className="w-full border-collapse text-left text-xs">
              <thead className="sticky top-0 bg-zinc-900">
                <tr>
                  {page.columns.map((col) => (
                    <th
                      key={col}
                      className="border-b border-r border-zinc-800 px-2.5 py-1.5 font-mono text-zinc-300"
                    >
                      {col}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {page.rows.map((row, idx) => (
                  <tr key={idx} className="border-b border-zinc-800/60 hover:bg-zinc-900/60">
                    {row.map((cell, cIdx) => (
                      <td
                        key={cIdx}
                        className="max-w-xs truncate border-r border-zinc-800/50 px-2.5 py-1 font-mono text-zinc-300"
                        title={cell}
                      >
                        {cell}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
};
