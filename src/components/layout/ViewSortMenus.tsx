import React, { useEffect, useRef, useState } from "react";
import {
  AlignJustify,
  ArrowUpDown,
  Check,
  ChevronRight,
  Eye,
  Grid2x2,
  Grid3x3,
  LayoutGrid,
  LayoutList,
  List,
  Rows3,
  SlidersHorizontal,
  SquareCheck,
} from "lucide-react";
import {
  GROUP_BY_OPTIONS,
  normalizeGroupBy,
  normalizeViewMode,
  VIEW_MODE_OPTIONS,
} from "../../lib/viewModes";
import { useXolenStore } from "../../store/useXolenStore";
import type { SortField, ViewModeStyle } from "../../types/vfs";

export const VIEW_ICONS: Record<ViewModeStyle, React.ReactNode> = {
  extra_large_icons: <LayoutGrid className="h-4 w-4 text-zinc-300" />,
  large_icons: <Grid2x2 className="h-3.5 w-3.5 text-zinc-300" />,
  medium_icons: <Grid3x3 className="h-3.5 w-3.5 text-zinc-300" />,
  small_icons: <LayoutGrid className="h-3 w-3 text-zinc-300" />,
  list: <List className="h-3.5 w-3.5 text-zinc-300" />,
  details: <AlignJustify className="h-3.5 w-3.5 text-zinc-300" />,
  tiles: <LayoutList className="h-3.5 w-3.5 text-zinc-300" />,
  content: <Rows3 className="h-3.5 w-3.5 text-zinc-300" />,
};

export const SORT_FIELDS: { id: SortField; label: string }[] = [
  { id: "name", label: "Name" },
  { id: "modified", label: "Date modified" },
  { id: "extension", label: "Type" },
  { id: "size", label: "Size" },
];

export const SortMenuPanel: React.FC<{ onClose?: () => void }> = ({ onClose }) => {
  const config = useXolenStore((s) => s.config);
  const setSort = useXolenStore((s) => s.setSort);
  const setGroupBy = useXolenStore((s) => s.setGroupBy);
  const [showGroup, setShowGroup] = useState(false);
  const groupBy = normalizeGroupBy(config.group_by);

  const itemBtn =
    "flex w-full items-center justify-between gap-2 rounded px-2.5 py-1.5 text-left text-xs text-zinc-200 hover:bg-zinc-800";

  return (
    <div className="space-y-0.5 py-1">
      {SORT_FIELDS.map((f) => (
        <button
          key={f.id}
          type="button"
          onClick={() => {
            void setSort(f.id, config.sort_order);
            onClose?.();
          }}
          className={itemBtn}
        >
          <span className="flex items-center gap-2">
            <span className="flex h-3 w-3 items-center justify-center">
              {config.sort_field === f.id && (
                <span className="h-1.5 w-1.5 rounded-full bg-amber-400" />
              )}
            </span>
            <span>{f.label}</span>
          </span>
        </button>
      ))}
      <div className="my-1 border-t border-zinc-800" />
      {(["asc", "desc"] as const).map((ord) => (
        <button
          key={ord}
          type="button"
          onClick={() => {
            void setSort(config.sort_field, ord);
            onClose?.();
          }}
          className={itemBtn}
        >
          <span className="flex items-center gap-2">
            <span className="flex h-3 w-3 items-center justify-center">
              {config.sort_order === ord && (
                <span className="h-1.5 w-1.5 rounded-full bg-amber-400" />
              )}
            </span>
            <span>{ord === "asc" ? "Ascending" : "Descending"}</span>
          </span>
        </button>
      ))}
      <div className="my-1 border-t border-zinc-800" />
      <button
        type="button"
        onClick={() => setShowGroup((v) => !v)}
        className={itemBtn}
      >
        <span className="pl-5">Group by</span>
        <ChevronRight
          className={`h-3.5 w-3.5 text-zinc-400 transition-transform ${showGroup ? "rotate-90" : ""}`}
        />
      </button>
      {showGroup && (
        <div className="ml-4 space-y-0.5 border-l border-zinc-800 pl-1">
          {GROUP_BY_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => {
                void setGroupBy(opt.id);
                onClose?.();
              }}
              className={itemBtn}
            >
              <span className="flex items-center gap-2">
                <span className="flex h-3 w-3 items-center justify-center">
                  {groupBy === opt.id && (
                    <span className="h-1.5 w-1.5 rounded-full bg-amber-400" />
                  )}
                </span>
                <span>{opt.label}</span>
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
};

export const ViewMenuPanel: React.FC<{ onClose?: () => void }> = ({ onClose }) => {
  const config = useXolenStore((s) => s.config);
  const setViewModeStyle = useXolenStore((s) => s.setViewModeStyle);
  const toggleCompactView = useXolenStore((s) => s.toggleCompactView);
  const toggleShowCheckboxes = useXolenStore((s) => s.toggleShowCheckboxes);
  const toggleShowExtensions = useXolenStore((s) => s.toggleShowExtensions);
  const toggleShowHidden = useXolenStore((s) => s.toggleShowHidden);
  const [showDisplay, setShowDisplay] = useState(false);

  const viewMode = normalizeViewMode(config.view_mode);
  const compactView = config.compact_view ?? false;
  const checkboxMode = config.checkbox_mode ?? "on_select";
  const showExtensions = config.show_extensions ?? true;

  const itemBtn =
    "flex w-full items-center justify-between gap-2 rounded px-2.5 py-1.5 text-left text-xs text-zinc-200 hover:bg-zinc-800";

  return (
    <div className="space-y-0.5 py-1">
      {VIEW_MODE_OPTIONS.map((opt) => (
        <button
          key={opt.id}
          type="button"
          onClick={() => {
            void setViewModeStyle(opt.id);
            onClose?.();
          }}
          className={itemBtn}
        >
          <span className="flex items-center gap-2">
            <span className="flex h-3 w-3 items-center justify-center">
              {viewMode === opt.id && (
                <span className="h-1.5 w-1.5 rounded-full bg-amber-400" />
              )}
            </span>
            {VIEW_ICONS[opt.id]}
            <span>{opt.label}</span>
          </span>
        </button>
      ))}
      <div className="my-1 border-t border-zinc-800" />
      <button
        type="button"
        onClick={() => setShowDisplay((v) => !v)}
        className={itemBtn}
      >
        <span className="flex items-center gap-2 pl-5">
          <SlidersHorizontal className="h-3.5 w-3.5 text-zinc-400" />
          <span>Show</span>
        </span>
        <ChevronRight
          className={`h-3.5 w-3.5 text-zinc-400 transition-transform ${showDisplay ? "rotate-90" : ""}`}
        />
      </button>
      {showDisplay && (
        <div className="ml-4 space-y-0.5 border-l border-zinc-800 pl-1">
          <button
            type="button"
            onClick={() => void toggleCompactView()}
            className={itemBtn}
          >
            <span className="flex items-center gap-2">
              <span className="flex h-3.5 w-3.5 items-center justify-center">
                {compactView && <Check className="h-3.5 w-3.5 text-amber-400" />}
              </span>
              <span>Compact view</span>
            </span>
          </button>
          <button
            type="button"
            onClick={() => void toggleShowCheckboxes()}
            className={itemBtn}
          >
            <span className="flex items-center gap-2">
              <span className="flex h-3.5 w-3.5 items-center justify-center">
                {checkboxMode === "always" && <Check className="h-3.5 w-3.5 text-amber-400" />}
              </span>
              <SquareCheck className="h-3.5 w-3.5 text-zinc-400" />
              <span>Item check boxes</span>
            </span>
          </button>
          <button
            type="button"
            onClick={() => void toggleShowExtensions()}
            className={itemBtn}
          >
            <span className="flex items-center gap-2">
              <span className="flex h-3.5 w-3.5 items-center justify-center">
                {showExtensions && <Check className="h-3.5 w-3.5 text-amber-400" />}
              </span>
              <span>File name extensions</span>
            </span>
          </button>
          <button
            type="button"
            onClick={() => void toggleShowHidden()}
            className={itemBtn}
          >
            <span className="flex items-center gap-2">
              <span className="flex h-3.5 w-3.5 items-center justify-center">
                {config.show_hidden && <Check className="h-3.5 w-3.5 text-amber-400" />}
              </span>
              <Eye className="h-3.5 w-3.5 text-zinc-400" />
              <span>Hidden items</span>
            </span>
          </button>
        </div>
      )}
    </div>
  );
};

export const ViewSortMenus: React.FC = () => {
  const config = useXolenStore((s) => s.config);
  const setSort = useXolenStore((s) => s.setSort);
  const setViewModeStyle = useXolenStore((s) => s.setViewModeStyle);
  const setGroupBy = useXolenStore((s) => s.setGroupBy);
  const toggleCompactView = useXolenStore((s) => s.toggleCompactView);
  const toggleShowCheckboxes = useXolenStore((s) => s.toggleShowCheckboxes);
  const toggleShowExtensions = useXolenStore((s) => s.toggleShowExtensions);
  const toggleShowHidden = useXolenStore((s) => s.toggleShowHidden);

  const [openMenu, setOpenMenu] = useState<"sort" | "view" | null>(null);
  const [showGroupSub, setShowGroupSub] = useState(false);
  const [showDisplaySub, setShowDisplaySub] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  const viewMode = normalizeViewMode(config.view_mode);
  const groupBy = normalizeGroupBy(config.group_by);
  const compactView = config.compact_view ?? false;
  const checkboxMode = config.checkbox_mode ?? "on_select";
  const showExtensions = config.show_extensions ?? true;

  useEffect(() => {
    if (!openMenu) return;
    const onOutside = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
        setShowGroupSub(false);
        setShowDisplaySub(false);
      }
    };
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpenMenu(null);
        setShowGroupSub(false);
        setShowDisplaySub(false);
      }
    };
    window.addEventListener("mousedown", onOutside);
    window.addEventListener("keydown", onEsc);
    return () => {
      window.removeEventListener("mousedown", onOutside);
      window.removeEventListener("keydown", onEsc);
    };
  }, [openMenu]);

  const itemBtn =
    "flex w-full items-center justify-between gap-2 rounded px-2.5 py-1.5 text-left text-xs text-zinc-200 hover:bg-zinc-800";

  return (
    <div ref={rootRef} className="relative flex shrink-0 items-center gap-1">
      {/* Sort ▾ */}
      <div className="relative">
        <button
          type="button"
          onClick={() => {
            setShowGroupSub(false);
            setShowDisplaySub(false);
            setOpenMenu((m) => (m === "sort" ? null : "sort"));
          }}
          className={`flex items-center gap-1 rounded border px-2 py-1 text-xs ${
            openMenu === "sort"
              ? "border-amber-500/60 bg-amber-500/15 text-amber-300"
              : "border-zinc-700 bg-zinc-800 text-zinc-200 hover:bg-zinc-700"
          }`}
          title="Sort and group items"
        >
          <ArrowUpDown className="h-3.5 w-3.5" />
          <span className="hidden md:inline">Sort</span>
        </button>

        {openMenu === "sort" && (
          <div className="absolute left-0 top-full z-50 mt-1 w-48 rounded-lg border border-zinc-700 bg-zinc-900 p-1 shadow-2xl">
            {SORT_FIELDS.map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => {
                  void setSort(f.id, config.sort_order);
                  setOpenMenu(null);
                }}
                className={itemBtn}
              >
                <span className="flex items-center gap-2">
                  <span className="flex h-3 w-3 items-center justify-center">
                    {config.sort_field === f.id && (
                      <span className="h-1.5 w-1.5 rounded-full bg-amber-400" />
                    )}
                  </span>
                  <span>{f.label}</span>
                </span>
              </button>
            ))}

            <div className="my-1 border-t border-zinc-800" />

            {(["asc", "desc"] as const).map((ord) => (
              <button
                key={ord}
                type="button"
                onClick={() => {
                  void setSort(config.sort_field, ord);
                  setOpenMenu(null);
                }}
                className={itemBtn}
              >
                <span className="flex items-center gap-2">
                  <span className="flex h-3 w-3 items-center justify-center">
                    {config.sort_order === ord && (
                      <span className="h-1.5 w-1.5 rounded-full bg-amber-400" />
                    )}
                  </span>
                  <span>{ord === "asc" ? "Ascending" : "Descending"}</span>
                </span>
              </button>
            ))}

            <div className="my-1 border-t border-zinc-800" />

            <div
              className="relative"
              onMouseEnter={() => setShowGroupSub(true)}
              onMouseLeave={() => setShowGroupSub(false)}
            >
              <button
                type="button"
                onClick={() => setShowGroupSub((v) => !v)}
                className={itemBtn}
              >
                <span className="flex items-center gap-2 pl-5">
                  <span>Group by</span>
                </span>
                <ChevronRight className="h-3.5 w-3.5 text-zinc-400" />
              </button>

              {showGroupSub && (
                <div className="absolute left-full top-0 z-50 pl-1">
                  <div className="w-44 rounded-lg border border-zinc-700 bg-zinc-900 p-1 shadow-2xl">
                    {GROUP_BY_OPTIONS.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          void setGroupBy(opt.id);
                          setShowGroupSub(false);
                          setOpenMenu(null);
                        }}
                        className={itemBtn}
                      >
                        <span className="flex items-center gap-2">
                          <span className="flex h-3 w-3 items-center justify-center">
                            {groupBy === opt.id && (
                              <span className="h-1.5 w-1.5 rounded-full bg-amber-400" />
                            )}
                          </span>
                          <span>{opt.label}</span>
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* View ▾ */}
      <div className="relative">
        <button
          type="button"
          onClick={() => {
            setShowGroupSub(false);
            setShowDisplaySub(false);
            setOpenMenu((m) => (m === "view" ? null : "view"));
          }}
          className={`flex items-center gap-1 rounded border px-2 py-1 text-xs ${
            openMenu === "view"
              ? "border-amber-500/60 bg-amber-500/15 text-amber-300"
              : "border-zinc-700 bg-zinc-800 text-zinc-200 hover:bg-zinc-700"
          }`}
          title="Change directory view style"
        >
          {VIEW_ICONS[viewMode]}
          <span className="hidden md:inline">View</span>
        </button>

        {openMenu === "view" && (
          <div className="absolute left-0 top-full z-50 mt-1 w-52 rounded-lg border border-zinc-700 bg-zinc-900 p-1 shadow-2xl">
            {VIEW_MODE_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  void setViewModeStyle(opt.id);
                  setOpenMenu(null);
                }}
                className={itemBtn}
              >
                <span className="flex items-center gap-2">
                  <span className="flex h-3 w-3 items-center justify-center">
                    {viewMode === opt.id && (
                      <span className="h-1.5 w-1.5 rounded-full bg-amber-400" />
                    )}
                  </span>
                  {VIEW_ICONS[opt.id]}
                  <span>{opt.label}</span>
                </span>
              </button>
            ))}

            <div className="my-1 border-t border-zinc-800" />

            <div
              className="relative"
              onMouseEnter={() => setShowDisplaySub(true)}
              onMouseLeave={() => setShowDisplaySub(false)}
            >
              <button
                type="button"
                onClick={() => setShowDisplaySub((v) => !v)}
                className={itemBtn}
              >
                <span className="flex items-center gap-2 pl-5">
                  <SlidersHorizontal className="h-3.5 w-3.5 text-zinc-400" />
                  <span>Show</span>
                </span>
                <ChevronRight className="h-3.5 w-3.5 text-zinc-400" />
              </button>

              {showDisplaySub && (
                <div className="absolute left-full top-0 z-50 pl-1">
                  <div className="w-52 rounded-lg border border-zinc-700 bg-zinc-900 p-1 shadow-2xl">
                    <button
                      type="button"
                      onClick={() => void toggleCompactView()}
                      className={itemBtn}
                    >
                      <span className="flex items-center gap-2">
                        <span className="flex h-3.5 w-3.5 items-center justify-center">
                          {compactView && <Check className="h-3.5 w-3.5 text-amber-400" />}
                        </span>
                        <span>Compact view</span>
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void toggleShowCheckboxes()}
                      className={itemBtn}
                    >
                      <span className="flex items-center gap-2">
                        <span className="flex h-3.5 w-3.5 items-center justify-center">
                          {checkboxMode === "always" && <Check className="h-3.5 w-3.5 text-amber-400" />}
                        </span>
                        <SquareCheck className="h-3.5 w-3.5 text-zinc-400" />
                        <span>Item check boxes</span>
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void toggleShowExtensions()}
                      className={itemBtn}
                    >
                      <span className="flex items-center gap-2">
                        <span className="flex h-3.5 w-3.5 items-center justify-center">
                          {showExtensions && <Check className="h-3.5 w-3.5 text-amber-400" />}
                        </span>
                        <span>File name extensions</span>
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void toggleShowHidden()}
                      className={itemBtn}
                    >
                      <span className="flex items-center gap-2">
                        <span className="flex h-3.5 w-3.5 items-center justify-center">
                          {config.show_hidden && <Check className="h-3.5 w-3.5 text-amber-400" />}
                        </span>
                        <Eye className="h-3.5 w-3.5 text-zinc-400" />
                        <span>Hidden items</span>
                      </span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
