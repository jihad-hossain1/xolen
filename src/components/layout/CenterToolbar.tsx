import React from "react";
import {
  Archive,
  ArrowLeftRight,
  ClipboardPaste,
  Copy,
  FilePlus,
  FolderPlus,
  MessageSquarePlus,
  MoveRight,
  MoveLeft,
  Pencil,
  RefreshCw,
  Replace,
  Scissors,
  Search,
  Trash2,
} from "lucide-react";
import { useXolenStore } from "../../store/useXolenStore";

interface CenterToolbarProps {
  onNewFolder: () => void;
  onNewFile: () => void;
  onRename: () => void;
  onBatchRename: () => void;
  onCreateZip: () => void;
  onSearch: () => void;
  onFeedback: () => void;
}

export const CenterToolbar: React.FC<CenterToolbarProps> = ({
  onNewFolder,
  onNewFile,
  onRename,
  onBatchRename,
  onCreateZip,
  onSearch,
  onFeedback,
}) => {
  const activePane = useXolenStore((s) => s.activePane);
  const platform = useXolenStore((s) => s.platform);
  const dualPane = useXolenStore((s) => s.config.dual_pane ?? false);
  const toolbarButtons = useXolenStore((s) => s.config.toolbar_buttons);
  const clipboard = useXolenStore((s) => s.clipboard);
  const transferToOtherPane = useXolenStore((s) => s.transferToOtherPane);
  const copyToClipboard = useXolenStore((s) => s.copyToClipboard);
  const pasteFromClipboard = useXolenStore((s) => s.pasteFromClipboard);
  const deleteSelected = useXolenStore((s) => s.deleteSelected);
  const swapPanes = useXolenStore((s) => s.swapPanes);
  const refreshBothPanes = useXolenStore((s) => s.refreshBothPanes);
  const isRefreshing = useXolenStore(
    (s) => s.panes.left.loadingPaths.length > 0 || s.panes.right.loadingPaths.length > 0,
  );

  const has = (id: string) => toolbarButtons.length === 0 || toolbarButtons.includes(id);
  const arrow = activePane === "left" ? "→" : "←";

  const btnClass =
    "flex shrink-0 min-w-[48px] flex-col items-center justify-center gap-0.5 rounded px-1.5 py-1.5 text-[10px] text-zinc-300 hover:bg-zinc-800 hover:text-amber-300 active:bg-zinc-700 transition-colors md:min-w-0 md:py-2";

  return (
    <aside
      className={`flex w-full shrink-0 flex-row items-center gap-1 overflow-x-auto border-t border-zinc-800 bg-zinc-900/95 px-1.5 py-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden md:w-16 md:flex-col md:items-stretch md:overflow-x-hidden md:overflow-y-auto md:border-t-0 md:px-1 md:py-2 ${
        dualPane ? "md:border-x border-b md:border-b-0" : "md:border-l"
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

      <div className="mx-0.5 h-6 border-l border-zinc-800 md:mx-0 md:my-1 md:h-auto md:border-l-0 md:border-t" />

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

      <div className="mx-0.5 h-6 border-l border-zinc-800 md:mx-0 md:my-1 md:h-auto md:border-l-0 md:border-t" />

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
          <RefreshCw className={`h-4 w-4 ${isRefreshing ? "animate-spin text-amber-400" : ""}`} />
          <span>Refresh</span>
        </button>
      )}

      <div className="mx-0.5 h-6 border-l border-zinc-800 md:mx-0 md:my-1 md:h-auto md:border-l-0 md:border-t" />

      <button
        type="button"
        onClick={onFeedback}
        className={btnClass}
        title="Send Feedback (bug, issue, feature request)"
      >
        <MessageSquarePlus className="h-4 w-4 text-amber-400" />
        <span>Feedback</span>
      </button>
    </aside>
  );
};
