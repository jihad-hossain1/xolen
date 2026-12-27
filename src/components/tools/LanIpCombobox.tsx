import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ChevronDown,
  Globe,
  History,
  Laptop,
  Network,
  Plus,
  Search,
  Tag,
  Trash2,
  X,
} from "lucide-react";
import {
  buildIpSuggestions,
  validateIpOrCidr,
  type IpSuggestionOption,
} from "../../lib/lanIp";
import type { LanIpHistoryEntry, LanPeerInfo, NetworkInterfaceInfo } from "../../types/vfs";

interface LanIpComboboxProps {
  id?: string;
  mode: "bind" | "client";
  value: string;
  onChange: (next: string) => void;
  onCommit: (ip: string, label?: string | null) => void;
  placeholder: string;
  disabled?: boolean;
  history: LanIpHistoryEntry[];
  onRemoveHistory: (ip: string) => void;
  onEditHistoryLabel: (ip: string, label: string) => void;
  onClearHistory: () => void;
  interfaces: NetworkInterfaceInfo[];
  peers: LanPeerInfo[];
  commitLabel?: string;
}

export const LanIpCombobox: React.FC<LanIpComboboxProps> = ({
  id,
  mode,
  value,
  onChange,
  onCommit,
  placeholder,
  disabled = false,
  history,
  onRemoveHistory,
  onEditHistoryLabel,
  onClearHistory,
  interfaces,
  peers,
  commitLabel = "Add",
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [open, setOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [editingValue, setEditingValue] = useState<string | null>(null);
  const [editingLabel, setEditingLabel] = useState("");

  useEffect(() => {
    if (!open) return;
    const onDocDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
        setEditingValue(null);
      }
    };
    document.addEventListener("mousedown", onDocDown);
    return () => document.removeEventListener("mousedown", onDocDown);
  }, [open]);

  const effectiveQuery = searchQuery || (open && mode === "client" ? value : "");
  const options = useMemo(
    () =>
      buildIpSuggestions({
        mode,
        history,
        interfaces,
        peers,
        query: effectiveQuery,
      }),
    [mode, history, interfaces, peers, effectiveQuery],
  );

  const grouped = useMemo(() => {
    const sections: Array<{ key: string; heading: string; items: IpSuggestionOption[] }> = [];
    const presets = options.filter((o) => o.source === "preset");
    const saved = options.filter((o) => o.source === "history");
    const ifaces = options.filter((o) => o.source === "interface");
    const discovered = options.filter((o) => o.source === "peer");

    if (presets.length > 0) {
      sections.push({ key: "preset", heading: "Default", items: presets });
    }
    if (saved.length > 0) {
      sections.push({ key: "history", heading: "Saved History", items: saved });
    }
    if (mode === "bind") {
      if (ifaces.length > 0) {
        sections.push({
          key: "interface",
          heading: "This Device Interfaces",
          items: ifaces,
        });
      }
    } else {
      if (discovered.length > 0) {
        sections.push({ key: "peer", heading: "Discovered LAN Devices", items: discovered });
      }
      if (ifaces.length > 0) {
        sections.push({
          key: "interface",
          heading: "This Device Interfaces",
          items: ifaces,
        });
      }
    }
    return sections;
  }, [options, mode]);

  const validation = useMemo(() => {
    if (!value.trim()) return null;
    return validateIpOrCidr(value, mode === "client");
  }, [value, mode]);

  const handleSelectOption = (opt: IpSuggestionOption) => {
    onChange(opt.value);
    onCommit(opt.value, opt.label ?? null);
    setSearchQuery("");
    setOpen(false);
    setEditingValue(null);
  };

  const renderIcon = (opt: IpSuggestionOption) => {
    if (opt.source === "history") return <History className="h-3.5 w-3.5 text-amber-400" />;
    if (opt.source === "interface") return <Laptop className="h-3.5 w-3.5 text-sky-400" />;
    if (opt.source === "peer") return <Network className="h-3.5 w-3.5 text-emerald-400" />;
    return <Globe className="h-3.5 w-3.5 text-zinc-400" />;
  };

  return (
    <div ref={containerRef} className="relative w-full">
      <div className="flex items-center gap-1.5">
        <div className="relative min-w-0 flex-1">
          <input
            id={id}
            type="text"
            disabled={disabled}
            value={value}
            onFocus={() => {
              if (!disabled) setOpen(true);
            }}
            onChange={(e) => {
              onChange(e.target.value);
              if (!disabled) setOpen(true);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && mode === "client" && value.trim()) {
                e.preventDefault();
                onCommit(value.trim());
                setSearchQuery("");
                setOpen(false);
              } else if (e.key === "Escape") {
                setOpen(false);
              }
            }}
            placeholder={placeholder}
            className={`w-full rounded border bg-zinc-950 py-1.5 pl-2.5 pr-8 font-mono text-zinc-100 disabled:opacity-60 ${
              validation && !validation.valid
                ? "border-rose-500/70"
                : validation && !validation.isPrivate
                  ? "border-amber-500/70"
                  : "border-zinc-700"
            }`}
          />
          <button
            type="button"
            disabled={disabled}
            onClick={() => setOpen((v) => !v)}
            aria-label={mode === "bind" ? "Show bind IP options" : "Show allowed IP options"}
            title="Browse saved & discovered IP addresses"
            className="absolute right-1 top-1/2 -translate-y-1/2 rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100 disabled:opacity-40"
          >
            <ChevronDown className={`h-3.5 w-3.5 transition ${open ? "rotate-180" : ""}`} />
          </button>
        </div>

        {mode === "client" && (
          <button
            type="button"
            disabled={disabled || !value.trim()}
            onClick={() => {
              onCommit(value.trim());
              setSearchQuery("");
              setOpen(false);
            }}
            className="flex shrink-0 items-center gap-1 rounded border border-amber-500/50 bg-amber-500/15 px-2.5 py-1.5 font-medium text-amber-300 hover:bg-amber-500/25 disabled:opacity-40"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>{commitLabel}</span>
          </button>
        )}
      </div>

      {open && !disabled && (
        <div className="absolute left-0 right-0 z-30 mt-1 overflow-hidden rounded-lg border border-zinc-700 bg-zinc-900 shadow-2xl">
          <div className="flex items-center gap-1.5 border-b border-zinc-800 bg-zinc-950/70 px-2.5 py-1.5">
            <Search className="h-3.5 w-3.5 shrink-0 text-zinc-500" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search IP, interface, hostname, or label…"
              className="min-w-0 flex-1 bg-transparent text-[11px] text-zinc-100 outline-none placeholder:text-zinc-500"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                className="rounded p-0.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
                aria-label="Clear search"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>

          <div className="max-h-64 overflow-y-auto py-1">
            {grouped.length === 0 ? (
              <div className="px-3 py-4 text-center text-[11px] text-zinc-500">
                No matching IPs found. You can enter any valid IPv4/IPv6
                {mode === "client" ? " or CIDR" : ""} directly.
              </div>
            ) : (
              grouped.map((section) => (
                <div key={section.key} className="mb-1 last:mb-0">
                  <div className="flex items-center justify-between px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                    <span>{section.heading}</span>
                    {section.key === "history" && history.length > 0 && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onClearHistory();
                        }}
                        className="font-normal normal-case tracking-normal text-zinc-400 hover:text-rose-400"
                      >
                        Clear history
                      </button>
                    )}
                  </div>
                  {section.items.map((opt) => {
                    const isEditing = editingValue === opt.value;
                    return (
                      <div
                        key={`${section.key}-${opt.value}`}
                        className="group flex items-center gap-2 px-2.5 py-1.5 hover:bg-zinc-800"
                      >
                        <button
                          type="button"
                          onClick={() => handleSelectOption(opt)}
                          className="flex min-w-0 flex-1 items-center gap-2 text-left"
                        >
                          <span className="shrink-0">{renderIcon(opt)}</span>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <span className="truncate font-mono text-[11px] font-medium text-zinc-100">
                                {opt.title}
                              </span>
                              <span className="shrink-0 rounded bg-zinc-800 px-1 py-0.5 text-[9px] uppercase text-zinc-400 group-hover:bg-zinc-700">
                                {opt.badge}
                              </span>
                              {!opt.isPrivate && (
                                <span className="shrink-0 rounded bg-amber-500/20 px-1 py-0.5 text-[9px] text-amber-300">
                                  public
                                </span>
                              )}
                            </div>
                            <div className="truncate text-[10px] text-zinc-400">
                              {opt.subtitle}
                            </div>
                          </div>
                        </button>

                        {opt.isHistory && !isEditing && (
                          <div className="flex shrink-0 items-center gap-0.5 opacity-80 group-hover:opacity-100">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setEditingValue(opt.value);
                                setEditingLabel(opt.label ?? "");
                              }}
                              className="rounded p-1 text-zinc-400 hover:bg-zinc-700 hover:text-amber-300"
                              title="Edit label"
                              aria-label={`Edit label for ${opt.value}`}
                            >
                              <Tag className="h-3 w-3" />
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onRemoveHistory(opt.value);
                              }}
                              className="rounded p-1 text-zinc-400 hover:bg-zinc-700 hover:text-rose-400"
                              title="Remove from history"
                              aria-label={`Remove ${opt.value} from history`}
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          </div>
                        )}

                        {isEditing && (
                          <div
                            className="flex shrink-0 items-center gap-1"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <input
                              type="text"
                              value={editingLabel}
                              onChange={(e) => setEditingLabel(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === "Enter") {
                                  onEditHistoryLabel(opt.value, editingLabel);
                                  setEditingValue(null);
                                } else if (e.key === "Escape") {
                                  setEditingValue(null);
                                }
                              }}
                              placeholder="Label (e.g. My Phone)"
                              className="w-28 rounded border border-zinc-600 bg-zinc-950 px-1.5 py-0.5 text-[10px] text-zinc-100 outline-none focus:border-amber-500"
                              autoFocus
                            />
                            <button
                              type="button"
                              onClick={() => {
                                onEditHistoryLabel(opt.value, editingLabel);
                                setEditingValue(null);
                              }}
                              className="rounded bg-amber-500 px-1.5 py-0.5 text-[10px] font-medium text-zinc-950"
                            >
                              Save
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
};
