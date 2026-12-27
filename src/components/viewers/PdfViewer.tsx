import React, { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, ZoomIn, ZoomOut } from "lucide-react";
import * as pdfjsLib from "pdfjs-dist";
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { ipc } from "../../lib/ipc";
import { classifyZoomKeyEvent, createWheelStepAccumulator } from "../../lib/uiZoom";
import type { VfsEntry } from "../../types/vfs";

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

interface PdfViewerProps {
  entry: VfsEntry;
}

export const PdfViewer: React.FC<PdfViewerProps> = ({ entry }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const [pdfDoc, setPdfDoc] = useState<pdfjsLib.PDFDocumentProxy | null>(null);
  const [pageNum, setPageNum] = useState(1);
  const [numPages, setNumPages] = useState(0);
  const [scale, setScale] = useState(1.25);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setError(null);
    setPdfDoc(null);

    ipc
      .readBase64(entry.uri, 50 * 1024 * 1024)
      .then((b64) => {
        const binary = atob(b64);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
        return pdfjsLib.getDocument({ data: bytes }).promise;
      })
      .then((doc) => {
        if (!cancelled) {
          setPdfDoc(doc);
          setNumPages(doc.numPages);
          setPageNum(1);
        }
      })
      .catch((err) => {
        if (!cancelled) setError(String(err));
      });

    return () => {
      cancelled = true;
    };
  }, [entry.uri]);

  useEffect(() => {
    if (!pdfDoc || !canvasRef.current) return;
    let cancelled = false;

    pdfDoc.getPage(pageNum).then((page) => {
      if (cancelled || !canvasRef.current) return;
      const viewport = page.getViewport({ scale });
      const canvas = canvasRef.current;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      canvas.height = viewport.height;
      canvas.width = viewport.width;
      void page.render({ canvas, canvasContext: ctx, viewport }).promise;
    });

    return () => {
      cancelled = true;
    };
  }, [pdfDoc, pageNum, scale]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const zoomAction = classifyZoomKeyEvent(e);
      if (!zoomAction) return;
      e.preventDefault();
      e.stopPropagation();
      if (zoomAction === "in") setScale((s) => Math.min(3.5, Math.round((s + 0.25) * 100) / 100));
      else if (zoomAction === "out") setScale((s) => Math.max(0.5, Math.round((s - 0.25) * 100) / 100));
      else setScale(1);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);

  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const consumeWheel = createWheelStepAccumulator();
    const onWheel = (e: WheelEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      e.preventDefault();
      e.stopPropagation();
      const dir = consumeWheel(e);
      if (dir !== 0) {
        setScale((s) => Math.max(0.5, Math.min(3.5, Math.round((s + dir * 0.25) * 100) / 100)));
      }
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between border-b border-zinc-800 bg-zinc-900/70 px-3 py-1.5 text-xs">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setScale((s) => Math.max(0.5, s - 0.25))}
            className="rounded border border-zinc-700 bg-zinc-800 p-1 hover:bg-zinc-700"
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </button>
          <span className="w-12 text-center font-mono text-zinc-300">
            {Math.round(scale * 100)}%
          </span>
          <button
            type="button"
            onClick={() => setScale((s) => Math.min(3.5, s + 0.25))}
            className="rounded border border-zinc-700 bg-zinc-800 p-1 hover:bg-zinc-700"
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="flex items-center gap-2 text-zinc-300">
          <button
            type="button"
            disabled={pageNum <= 1}
            onClick={() => setPageNum((p) => Math.max(1, p - 1))}
            className="rounded border border-zinc-700 bg-zinc-800 p-1 disabled:opacity-40"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
          </button>
          <span className="font-mono">
            Page {pageNum} / {numPages || "—"}
          </span>
          <button
            type="button"
            disabled={pageNum >= numPages}
            onClick={() => setPageNum((p) => Math.min(numPages, p + 1))}
            className="rounded border border-zinc-700 bg-zinc-800 p-1 disabled:opacity-40"
          >
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <div
        ref={viewportRef}
        data-zoom-scope="local"
        className="flex flex-1 items-start justify-center overflow-auto bg-zinc-950 p-4"
      >
        {error ? (
          <div className="text-xs text-rose-400">{error}</div>
        ) : !pdfDoc ? (
          <div className="text-xs text-zinc-500">Loading PDF...</div>
        ) : (
          <canvas ref={canvasRef} className="rounded shadow-2xl" />
        )}
      </div>
    </div>
  );
};
