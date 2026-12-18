import React, { useEffect, useRef, useState } from "react";
import { Music, Pause, Play, SkipBack, SkipForward, X } from "lucide-react";
import { ipc } from "../../lib/ipc";
import { useViewerStore } from "../../store/useViewerStore";

export const AudioMiniPlayer: React.FC = () => {
  const queue = useViewerStore((s) => s.audioQueue);
  const setAudioIndex = useViewerStore((s) => s.setAudioIndex);
  const closeAudioPlayer = useViewerStore((s) => s.closeAudioPlayer);

  const audioRef = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(true);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);

  const track = queue ? queue.tracks[queue.currentIndex] : null;
  const src = track ? ipc.assetUrl(track.path) : "";

  useEffect(() => {
    if (!audioRef.current || !src) return;
    audioRef.current.play().then(() => setPlaying(true)).catch(() => setPlaying(false));
  }, [src]);

  if (!queue || !track) return null;

  const fmt = (sec: number) => {
    if (!Number.isFinite(sec)) return "0:00";
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${m}:${String(s).padStart(2, "0")}`;
  };

  return (
    <div className="flex items-center gap-3 border-t border-amber-500/40 bg-zinc-900 px-3 py-1.5 text-xs">
      <audio
        ref={audioRef}
        src={src}
        onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
        onLoadedMetadata={(e) => setDuration(e.currentTarget.duration)}
        onEnded={() => setAudioIndex(queue.currentIndex + 1)}
      />

      <div className="flex items-center gap-2 min-w-0 w-56">
        <Music className="h-4 w-4 shrink-0 text-amber-400" />
        <div className="truncate">
          <div className="truncate font-medium text-zinc-100">{track.name}</div>
          <div className="text-[10px] text-zinc-500">
            Track {queue.currentIndex + 1} of {queue.tracks.length}
          </div>
        </div>
      </div>

      <div className="flex items-center gap-1">
        <button
          type="button"
          onClick={() => setAudioIndex(queue.currentIndex - 1)}
          className="rounded p-1 text-zinc-300 hover:bg-zinc-800"
        >
          <SkipBack className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={() => {
            if (!audioRef.current) return;
            if (playing) {
              audioRef.current.pause();
              setPlaying(false);
            } else {
              void audioRef.current.play();
              setPlaying(true);
            }
          }}
          className="rounded bg-amber-500 p-1.5 text-zinc-950 hover:bg-amber-400"
        >
          {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
        </button>
        <button
          type="button"
          onClick={() => setAudioIndex(queue.currentIndex + 1)}
          className="rounded p-1 text-zinc-300 hover:bg-zinc-800"
        >
          <SkipForward className="h-4 w-4" />
        </button>
      </div>

      <div className="flex flex-1 items-center gap-2">
        <span className="w-9 text-right font-mono text-[11px] text-zinc-400">
          {fmt(currentTime)}
        </span>
        <input
          type="range"
          min={0}
          max={duration || 1}
          value={currentTime}
          onChange={(e) => {
            const next = Number(e.target.value);
            if (audioRef.current) audioRef.current.currentTime = next;
            setCurrentTime(next);
          }}
          className="h-1 flex-1 accent-amber-500"
        />
        <span className="w-9 font-mono text-[11px] text-zinc-400">{fmt(duration)}</span>
      </div>

      <button
        type="button"
        onClick={closeAudioPlayer}
        className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
        title="Close music player"
      >
        <X className="h-4 w-4" />
      </button>
    </div>
  );
};
