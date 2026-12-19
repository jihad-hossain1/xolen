import React from "react";
import {
  Archive,
  ArrowLeftRight,
  ClipboardPaste,
  Copy,
  FilePlus,
  FolderPlus,
  MoveRight,
  MoveLeft,
  Pencil,
  RefreshCw,
  Replace,
  Scissors,
  Search,
  Trash2,
} from "lucide-react";
import { useXplorarStore } from "../../store/useXplorarStore";

interface CenterToolbarProps {
  onNewFolder: () => void;
  onNewFile: () => void;
  onRename: () => void;
  onBatchRename: () => void;
  onCreateZip: () => void;
  onSearch: () => void;
}

export const CenterToolbar: React.FC<CenterToolbarProps> = ({
  onNewFolder,
  onNewFile,
  onRename,
  onBatchRename,
  onCreateZip,
  onSearch,
}) => {
  const activePane = useXplorarStore((s) => s.activePane);
  const platform = useXplorarStore((s) => s.platform);
  const dualPane = useXplorarStore((s) => s.config.dual_pane ?? true);
  const toolbarButtons = useXplorarStore((s) => s.config.toolbar_buttons);
  const clipboard = useXplorarStore((s) => s.clipboard);
  const transferToOtherPane = useXplorarStore((s) => s.transferToOtherPane);
  const copyToClipboard = useXplorarStore((s) => s.copyToClipboard);
  const pasteFromClipboard = useXplorarStore((s) => s.pasteFromClipboard);
  const deleteSelected = useXplorarStore((s) => s.deleteSelected);
  const swapPanes = useXplorarStore((s) => s.swapPanes);
  const refreshBothPanes = useXplorarStore((s) => s.refreshBothPanes);

  const has = (id: string) => toolbarButtons.length === 0 || toolbarButtons.includes(id);
  const arrow = activePane === "left" ? "→" : "←";

  const btnClass =
    "flex flex-col items-center justify-center gap-0.5 rounded px-1.5 py-2 text-[10px] text-zinc-300 hover:bg-zinc-800 hover:text-amber-300 active:bg-zinc-700 transition-colors";

  return (
    <aside
      className={`flex w-16 shrink-0 flex-col items-stretch gap-1 bg-zinc-900/95 px-1 py-2 overflow-y-auto ${
        dualPane ? "border-x border-zinc-800" : "border-l border-zinc-800"
      }`}
    >
      {dualPane ? (
        <>
          {has("copy") && (
            <button
              type="button"
              onClick={() => void transferToOtherPane("copy")}
              className={btnClass}
              title={`Copy selected to other pane (F5)`}
            >
              <Copy className="h-4 w-4 text-amber-400" />
              <span>Copy {arrow}</span>
            </button>
          )}

          {has("move") && (
            <button
              type="button"
              onClick={() => void transferToOtherPane("move")}
              className={btnClass}
              title={`Move selected to other pane (F6)`}
            >
              {activePane === "left" ? (
                <MoveRight className="h-4 w-4 text-sky-400" />
              ) : (
                <MoveLeft className="h-4 w-4 text-sky-400" />
              )}
              <span>Move {arrow}</span>
            </button>
          )}
        </>
      ) : (
        <>
          {has("copy") && (
            <button
              type="button"
              onClick={() => copyToClipboard("copy")}
              className={btnClass}
              title="Copy to clipboard (Ctrl+C)"
            >
              <Copy className="h-4 w-4 text-amber-400" />
              <span>Copy</span>
            </button>
          )}

          {has("move") && (
            <button
              type="button"
              onClick={() => copyToClipboard("cut")}
              className={btnClass}
              title="Cut to clipboard (Ctrl+X)"
            >
              <Scissors className="h-4 w-4 text-sky-400" />
              <span>Cut</span>
            </button>
          )}

          <button
            type="button"
            disabled={!clipboard || clipboard.paths.length === 0}
            onClick={() => void pasteFromClipboard()}
            className={`${btnClass} disabled:opacity-35`}
            title="Paste here (Ctrl+V)"
          >
            <ClipboardPaste className="h-4 w-4 text-emerald-400" />
            <span>Paste</span>
          </button>
        </>
      )}

      <div className="my-1 border-t border-zinc-800" />

      {has("new_folder") && (
        <button type="button" onClick={onNewFolder} className={btnClass} title="New folder (F7)">
          <FolderPlus className="h-4 w-4 text-emerald-400" />
          <span>Folder</span>
        </button>
      )}

      {has("new_file") && (
        <button type="button" onClick={onNewFile} className={btnClass} title="New empty file">
          <FilePlus className="h-4 w-4 text-emerald-300" />
          <span>File</span>
        </button>
      )}

      {has("rename") && (
        <button type="button" onClick={onRename} className={btnClass} title="Rename focused item (F2)">
          <Pencil className="h-4 w-4" />
          <span>Rename</span>
        </button>
      )}

      {has("batch_rename") && (
        <button
          type="button"
          onClick={onBatchRename}
          className={btnClass}
          title="Batch rename selected items"
        >
          <Replace className="h-4 w-4 text-violet-400" />
          <span>Batch</span>
        </button>
      )}

      {has("zip") && (
        <button
          type="button"
          onClick={onCreateZip}
          className={btnClass}
          title="Compress selected items to ZIP"
        >
          <Archive className="h-4 w-4 text-purple-400" />
          <span>ZIP</span>
        </button>
      )}

      {has("delete") && (
        <button
          type="button"
          onClick={() => void deleteSelected(!platform.supports_trash)}
          className={btnClass}
          title={platform.supports_trash ? "Move selected to Trash (Delete)" : "Delete selected"}
        >
          <Trash2 className="h-4 w-4 text-rose-400" />
          <span>{platform.supports_trash ? "Trash" : "Delete"}</span>
        </button>
      )}

      <div className="my-1 border-t border-zinc-800" />

      {has("search") && (
        <button type="button" onClick={onSearch} className={btnClass} title="Search (Ctrl+F)">
          <Search className="h-4 w-4" />
          <span>Find</span>
        </button>
      )}

      {dualPane && has("swap") && (
        <button type="button" onClick={swapPanes} className={btnClass} title="Swap left & right panes">
          <ArrowLeftRight className="h-4 w-4" />
          <span>Swap</span>
        </button>
      )}

      {has("refresh") && (
        <button
          type="button"
          onClick={() => void refreshBothPanes()}
          className={btnClass}
          title="Refresh both panes (Ctrl+R)"
        >
          <RefreshCw className="h-4 w-4" />
          <span>Refresh</span>
        </button>
      )}
    </aside>
  );
};
