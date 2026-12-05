import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Laptop,
  Maximize2,
  RotateCw,
  Smartphone,
  Tablet,
  X
} from 'lucide-react';
import { BdiNum } from './Bdi.js';

export type DevicePresetId = 'android' | 'tablet' | 'laptop' | 'fullscreen';

export interface DevicePreset {
  id: DevicePresetId;
  label: string;
  width: number;
  height: number;
  rotatable: boolean;
}

export const DEVICE_PRESETS: readonly DevicePreset[] = [
  { id: 'android', label: 'Android', width: 375, height: 812, rotatable: true },
  { id: 'tablet', label: 'Tablet', width: 768, height: 1024, rotatable: true },
  { id: 'laptop', label: 'Laptop', width: 1440, height: 900, rotatable: true },
  { id: 'fullscreen', label: 'Fullscreen', width: 0, height: 0, rotatable: false }
];

export interface OverflowOffender {
  tag: string;
  id: string;
  testId: string;
  overflowPx: number;
}

export interface OverflowReport {
  overflowPx: number;
  offenders: OverflowOffender[];
}

export interface DevicePreviewShellProps {
  children?: ReactNode;
  initialOpen?: boolean;
}

function getPreviewUrlFlags(): { isPreviewParam: boolean; isPreviewFrame: boolean } {
  if (typeof window === 'undefined') {
    return { isPreviewParam: false, isPreviewFrame: false };
  }
  const params = new URLSearchParams(window.location.search);
  return {
    isPreviewParam: params.get('preview') === '1',
    isPreviewFrame: params.get('previewFrame') === '1'
  };
}

function buildIsolatedFrameSrc(): string {
  if (typeof window === 'undefined') return '?previewFrame=1';
  const url = new URL(window.location.href);
  url.searchParams.delete('preview');
  url.searchParams.set('previewFrame', '1');
  return url.toString();
}

export function computeFitScale(
  containerWidth: number,
  containerHeight: number,
  targetWidth: number,
  targetHeight: number
): number {
  if (
    containerWidth <= 0 ||
    containerHeight <= 0 ||
    targetWidth <= 0 ||
    targetHeight <= 0
  ) {
    return 1;
  }
  const padW = Math.max(16, containerWidth - 32);
  const padH = Math.max(16, containerHeight - 32);
  return Math.min(1, padW / targetWidth, padH / targetHeight);
}

function inspectIframeOverflow(iframe: HTMLIFrameElement | null): OverflowReport {
  if (!iframe) return { overflowPx: 0, offenders: [] };
  try {
    const doc = iframe.contentDocument;
    if (!doc || !doc.documentElement) return { overflowPx: 0, offenders: [] };
    const root = doc.documentElement;
    const clientW = root.clientWidth;
    const scrollW = root.scrollWidth;
    const overflowPx = Math.max(0, Math.ceil(scrollW - clientW));
    if (overflowPx <= 0) {
      return { overflowPx: 0, offenders: [] };
    }

    const offenders: OverflowOffender[] = [];
    const nodes = doc.body?.querySelectorAll('*') ?? [];
    for (let i = 0; i < nodes.length && offenders.length < 8; i += 1) {
      const el = nodes[i];
      if (!(el instanceof Element)) continue;
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) continue;
      const rightExcess = Math.ceil(rect.right - clientW);
      const leftExcess = Math.ceil(-rect.left);
      const excess = Math.max(rightExcess, leftExcess);
      if (excess > 0) {
        offenders.push({
          tag: el.tagName.toLowerCase(),
          id: el.id || '',
          testId: el.getAttribute('data-testid') || '',
          overflowPx: excess
        });
      }
    }
    return { overflowPx, offenders };
  } catch {
    return { overflowPx: 0, offenders: [] };
  }
}

export function DevicePreviewShell({ children, initialOpen }: DevicePreviewShellProps) {
  const { isPreviewParam, isPreviewFrame } = useMemo(() => getPreviewUrlFlags(), []);
  const [isOpen, setIsOpen] = useState<boolean>(() =>
    isPreviewFrame ? false : Boolean(initialOpen ?? isPreviewParam)
  );

  // Zero overhead when inactive or inside isolated preview iframe
  if (!isOpen || isPreviewFrame) {
    return children ? <>{children}</> : null;
  }

  return <ActiveDevicePreviewOverlay onClose={() => setIsOpen(false)} />;
}

function ActiveDevicePreviewOverlay({ onClose }: { onClose: () => void }) {
  const [presetId, setPresetId] = useState<DevicePresetId>('android');
  const [rotated, setRotated] = useState(false);
  const [scale, setScale] = useState(1);
  const [overflowReport, setOverflowReport] = useState<OverflowReport>({
    overflowPx: 0,
    offenders: []
  });
  const [popoverOpen, setPopoverOpen] = useState(false);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);

  const preset = useMemo(
    () => DEVICE_PRESETS.find((p) => p.id === presetId) ?? DEVICE_PRESETS[0]!,
    [presetId]
  );

  const frameDims = useMemo(() => {
    if (preset.id === 'fullscreen') {
      return { width: 0, height: 0 };
    }
    return rotated && preset.rotatable
      ? { width: preset.height, height: preset.width }
      : { width: preset.width, height: preset.height };
  }, [preset, rotated]);

  const frameSrc = useMemo(() => buildIsolatedFrameSrc(), []);

  const runOverflowCheck = useCallback(() => {
    setOverflowReport(inspectIframeOverflow(iframeRef.current));
  }, []);

  // ResizeObserver auto-fit scaling
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage || preset.id === 'fullscreen') {
      setScale(1);
      return;
    }

    const updateScale = () => {
      const rect = stage.getBoundingClientRect();
      setScale(computeFitScale(rect.width, rect.height, frameDims.width, frameDims.height));
    };

    updateScale();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(updateScale);
    observer.observe(stage);
    return () => observer.disconnect();
  }, [frameDims.height, frameDims.width, preset.id]);

  // Re-check horizontal overflow whenever preset/rotation/scale changes
  useEffect(() => {
    const timer = globalThis.setTimeout(runOverflowCheck, 180);
    return () => globalThis.clearTimeout(timer);
  }, [frameDims.width, frameDims.height, runOverflowCheck]);

  const presetIcons: Record<DevicePresetId, typeof Smartphone> = {
    android: Smartphone,
    tablet: Tablet,
    laptop: Laptop,
    fullscreen: Maximize2
  };

  return (
    <div
      data-testid="device-preview-shell"
      className="fixed inset-0 z-50 flex flex-col bg-slate-950 text-slate-100"
    >
      {/* Top Toolbar */}
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 bg-slate-900 px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-extrabold tracking-wide text-slate-300">
            HaqGuard Device Shell
          </span>
          <div className="flex flex-wrap items-center gap-1">
            {DEVICE_PRESETS.map((p) => {
              const Icon = presetIcons[p.id];
              const active = p.id === presetId;
              return (
                <button
                  key={p.id}
                  type="button"
                  data-testid={`preview-preset-${p.id}`}
                  onClick={() => {
                    setPresetId(p.id);
                    setRotated(false);
                  }}
                  className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-bold ${
                    active
                      ? 'border-indigo-400 bg-indigo-600 text-white'
                      : 'border-slate-700 bg-slate-800 text-slate-200'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{p.label}</span>
                </button>
              );
            })}
          </div>

          {preset.rotatable && (
            <button
              type="button"
              data-testid="preview-rotate-btn"
              onClick={() => setRotated((r) => !r)}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-xs font-bold text-slate-200"
            >
              <RotateCw className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Rotate</span>
            </button>
          )}
        </div>

        <div className="relative flex flex-wrap items-center gap-2">
          {preset.id !== 'fullscreen' && (
            <span className="rounded-md bg-slate-800 px-2 py-1 text-xs text-slate-300">
              <BdiNum>{`${frameDims.width}×${frameDims.height}`}</BdiNum> •{' '}
              <BdiNum>{`${Math.round(scale * 100)}%`}</BdiNum>
            </span>
          )}

          {/* Live Horizontal-Overflow Detector Badge */}
          <button
            type="button"
            data-testid="preview-overflow-badge"
            onClick={() => {
              runOverflowCheck();
              setPopoverOpen((o) => !o);
            }}
            className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-extrabold ${
              overflowReport.overflowPx === 0
                ? 'border-emerald-500/40 bg-emerald-950 text-emerald-300'
                : 'border-rose-500/60 bg-rose-950 text-rose-200'
            }`}
          >
            {overflowReport.overflowPx === 0 ? (
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            ) : (
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            )}
            <BdiNum>
              {overflowReport.overflowPx === 0
                ? '0px Overflow'
                : `+${overflowReport.overflowPx}px Overflow`}
            </BdiNum>
          </button>

          {popoverOpen && (
            <div
              data-testid="preview-overflow-popover"
              role="dialog"
              aria-label="Horizontal overflow inspector"
              className="absolute end-0 top-11 z-50 w-72 rounded-xl border border-slate-700 bg-slate-900 p-3 text-start text-xs shadow-xl"
            >
              <div className="mb-2 flex items-center justify-between font-bold">
                <span>Overflow Inspector</span>
                <button
                  type="button"
                  onClick={() => setPopoverOpen(false)}
                  aria-label="Close overflow popover"
                  className="rounded p-1 text-slate-400 hover:text-white"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
              {overflowReport.overflowPx === 0 ? (
                <p className="text-emerald-300">
                  No horizontal overflow detected (<BdiNum>0px</BdiNum>).
                </p>
              ) : overflowReport.offenders.length === 0 ? (
                <p className="text-rose-200">
                  Document scrollWidth exceeds clientWidth by{' '}
                  <BdiNum>{`+${overflowReport.overflowPx}px`}</BdiNum>.
                </p>
              ) : (
                <ul className="space-y-1">
                  {overflowReport.offenders.map((off, idx) => (
                    <li
                      key={`${off.tag}-${idx}`}
                      className="flex items-center justify-between rounded bg-slate-800 px-2 py-1"
                    >
                      <span className="truncate font-mono">
                        {off.tag}
                        {off.id ? `#${off.id}` : ''}
                        {off.testId ? ` [${off.testId}]` : ''}
                      </span>
                      <BdiNum className="font-bold text-rose-300">{`+${off.overflowPx}px`}</BdiNum>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          <button
            type="button"
            data-testid="preview-close-btn"
            onClick={onClose}
            aria-label="Close device preview"
            className="inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded-lg border border-slate-700 bg-slate-800 p-1.5 text-slate-200"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </header>

      {/* Scaled Viewport Stage */}
      <div
        ref={stageRef}
        className="flex flex-1 items-center justify-center overflow-hidden p-4"
      >
        {preset.id === 'fullscreen' ? (
          <iframe
            ref={iframeRef}
            data-testid="preview-iframe"
            title="HaqGuard Device Preview"
            src={frameSrc}
            onLoad={runOverflowCheck}
            className="h-full w-full rounded-lg border border-slate-700 bg-white"
          />
        ) : (
          <div
            dir="ltr"
            style={{
              width: `${Math.round(frameDims.width * scale)}px`,
              height: `${Math.round(frameDims.height * scale)}px`
            }}
            className="relative flex items-center justify-center"
          >
            <iframe
              ref={iframeRef}
              data-testid="preview-iframe"
              title="HaqGuard Device Preview"
              src={frameSrc}
              onLoad={runOverflowCheck}
              style={{
                width: `${frameDims.width}px`,
                height: `${frameDims.height}px`,
                transform: `scale(${scale})`,
                transformOrigin: 'top left'
              }}
              className="absolute start-0 top-0 rounded-2xl border-4 border-slate-700 bg-white shadow-2xl"
            />
          </div>
        )}
      </div>
    </div>
  );
}
