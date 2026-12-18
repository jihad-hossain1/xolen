import React, { useEffect, useMemo, useState } from "react";
import { Subtitles } from "lucide-react";
import { ipc } from "../../lib/ipc";
import type { VfsEntry } from "../../types/vfs";

interface VideoPlayerProps {
  entry: VfsEntry;
  siblings: VfsEntry[];
}

export const VideoPlayer: React.FC<VideoPlayerProps> = ({ entry, siblings }) => {
  const [selectedSubPath, setSelectedSubPath] = useState<string>("");
  const [vttBlobUrl, setVttBlobUrl] = useState<string | null>(null);

  const subtitleFiles = useMemo(
    () =>
      siblings.filter((s) =>
        ["srt", "vtt"].includes((s.extension ?? "").toLowerCase()),
      ),
    [siblings],
  );

  // Auto-select matching sibling subtitle (e.g. movie.mp4 -> movie.srt)
  useEffect(() => {
    const baseName = entry.name.replace(/\.[^.]+$/, "").toLowerCase();
    const match = subtitleFiles.find(
      (s) => s.name.replace(/\.[^.]+$/, "").toLowerCase() === baseName,
    );
    setSelectedSubPath(match?.path ?? "");
  }, [entry.name, subtitleFiles]);

  useEffect(() => {
    if (!selectedSubPath) {
      setVttBlobUrl(null);
      return;
    }
    let revoked = false;
    let url: string | null = null;
    ipc
      .loadSubtitleVtt(selectedSubPath)
      .then((vttText) => {
        if (revoked) return;
        const blob = new Blob([vttText], { type: "text/vtt" });
        url = URL.createObjectURL(blob);
        setVttBlobUrl(url);
      })
      .catch(() => setVttBlobUrl(null));

    return () => {
      revoked = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [selectedSubPath]);

  const videoSrc = ipc.assetUrl(entry.path);

  return (
    <div className="flex h-full flex-col bg-black">
      <div className="flex items-center justify-between border-b border-zinc-800 bg-zinc-900/80 px-3 py-1.5 text-xs">
        <span className="truncate text-zinc-300">{entry.name}</span>
        <div className="flex items-center gap-2">
          <Subtitles className="h-3.5 w-3.5 text-amber-400" />
          <select
            value={selectedSubPath}
            onChange={(e) => setSelectedSubPath(e.target.value)}
            className="rounded border border-zinc-700 bg-zinc-950 px-2 py-0.5 text-xs text-zinc-200"
          >
            <option value="">Subtitles: Off</option>
            {subtitleFiles.map((s) => (
              <option key={s.path} value={s.path}>
                {s.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="flex flex-1 items-center justify-center overflow-hidden p-2">
        <video
          key={videoSrc}
          src={videoSrc}
          controls
          autoPlay
          className="max-h-full max-w-full rounded"
        >
          {vttBlobUrl && (
            <track
              key={vttBlobUrl}
              kind="subtitles"
              src={vttBlobUrl}
              label="Subtitles"
              default
            />
          )}
        </video>
      </div>
    </div>
  );
};
