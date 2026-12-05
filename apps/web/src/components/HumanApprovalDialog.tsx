import { useEffect, useRef, useState, type RefObject } from 'react';
import { I18N_DICTIONARY, type HaqGuardAuditResult, type SupportedLocale } from '@haqguard/core';
import { Lock, ShieldCheck, X } from 'lucide-react';
import { BdiNum, PkrAmount } from './Bdi.js';

interface HumanApprovalDialogProps {
  isOpen: boolean;
  locale: SupportedLocale;
  audit: HaqGuardAuditResult;
  mainShellRef: RefObject<HTMLDivElement | null>;
  busy: boolean;
  onCancel: () => void;
  onConfirmApprove: () => Promise<void>;
}

export function HumanApprovalDialog({
  isOpen,
  locale,
  audit,
  mainShellRef,
  busy,
  onCancel,
  onConfirmApprove
}: HumanApprovalDialogProps) {
  const isUrdu = locale === 'ur';
  const t = I18N_DICTIONARY[locale];
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const previousActiveRef = useRef<HTMLElement | null>(null);
  const wasOpenRef = useRef(false);
  const confirmMutexRef = useRef(false);
  const [confirmedTruthfulness, setConfirmedTruthfulness] = useState(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    const shell = mainShellRef.current;
    if (!dialog) return;

    if (isOpen && !wasOpenRef.current) {
      previousActiveRef.current =
        document.activeElement instanceof HTMLElement ? document.activeElement : null;
      wasOpenRef.current = true;
      confirmMutexRef.current = false;
      setConfirmedTruthfulness(false);
      if (shell) shell.inert = true;
      if (!dialog.open && typeof dialog.showModal === 'function') {
        dialog.showModal();
      }
    } else if (!isOpen && wasOpenRef.current) {
      wasOpenRef.current = false;
      confirmMutexRef.current = false;
      if (shell) shell.inert = false;
      if (dialog.open && typeof dialog.close === 'function') {
        dialog.close();
      }
      const prev = previousActiveRef.current;
      previousActiveRef.current = null;
      if (prev && prev.isConnected) {
        prev.focus();
      }
    }

    return () => {
      if (shell) shell.inert = false;
    };
  }, [isOpen, mainShellRef]);

  async function handleConfirmClick() {
    if (
      confirmMutexRef.current ||
      busy ||
      !confirmedTruthfulness ||
      audit.complaintGate.complaintLocked
    ) {
      return;
    }
    confirmMutexRef.current = true;
    try {
      await onConfirmApprove();
    } finally {
      confirmMutexRef.current = false;
    }
  }

  return (
    <dialog
      ref={dialogRef}
      data-testid="human-gate-dialog"
      onCancel={(e) => {
        e.preventDefault();
        onCancel();
      }}
      onClose={() => {
        if (isOpen) onCancel();
      }}
      aria-labelledby="human-gate-title"
      className="hg-surface hg-sheet-spring-up fixed inset-x-0 bottom-0 top-auto m-0 flex max-h-[88dvh] w-full max-w-none flex-col overflow-hidden rounded-t-2xl rounded-b-none border-2 p-0 shadow-2xl backdrop:bg-slate-900/60 sm:inset-auto sm:m-auto sm:max-h-[90vh] sm:w-full sm:max-w-lg sm:rounded-2xl"
    >
      {/* Mobile Bottom-Sheet Drag Handle */}
      <div className="flex shrink-0 justify-center pt-3 pb-1 sm:hidden" aria-hidden="true">
        <div className="h-1.5 w-12 rounded-full bg-slate-300" />
      </div>

      {/* Pinned Header */}
      <div className="flex shrink-0 items-start justify-between gap-3 border-b px-5 pt-3 pb-3 sm:px-6 sm:pt-5">
        <div className="flex items-center gap-2 text-start">
          <ShieldCheck className="h-6 w-6 shrink-0" aria-hidden="true" />
          <h2 id="human-gate-title" className="text-lg font-extrabold">
            {t.humanGateTitle}
          </h2>
        </div>
        <button
          type="button"
          onClick={onCancel}
          aria-label={t.humanGateCancel}
          className="hg-surface-alt inline-flex min-h-[48px] min-w-[48px] items-center justify-center rounded-xl border p-2"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      {/* Scrollable Middle Content */}
      <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4 text-start sm:px-6">
        <p className="text-sm leading-relaxed">{t.humanGateBody}</p>

        <div className="hg-surface-alt rounded-xl border p-3 text-xs space-y-1">
          <div className="flex justify-between gap-2">
            <span>{isUrdu ? 'ادارہ:' : 'Utility:'}</span>
            <BdiNum className="font-bold">{audit.utilityInfo.code}</BdiNum>
          </div>
          <div className="flex justify-between gap-2">
            <span>{isUrdu ? 'حوالہ نمبر:' : 'Reference No.:'}</span>
            <BdiNum className="font-bold">
              {audit.input.referenceNumber || (isUrdu ? 'درج نہیں' : 'UNSET')}
            </BdiNum>
          </div>
          <div className="flex justify-between gap-2">
            <span>{isUrdu ? 'شناخت شدہ فرق:' : 'Identified Overcharge:'}</span>
            <PkrAmount paisa={audit.totalIdentifiedOverchargePaisa} className="font-bold" />
          </div>
          <div className="flex justify-between gap-2">
            <span>{isUrdu ? 'آف لائن مہر:' : 'Integrity Seal:'}</span>
            <BdiNum className="font-bold">{audit.sealCode}</BdiNum>
          </div>
        </div>

        {audit.complaintGate.complaintLocked ? (
          <div className="hg-warn-soft flex items-center gap-2 rounded-xl border-2 p-3 text-xs font-bold">
            <Lock className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{t.complaintLockedBanner}</span>
          </div>
        ) : (
          <label className="hg-accent-soft flex cursor-pointer items-start gap-2.5 rounded-xl border-2 p-3 text-sm font-semibold">
            <input
              data-testid="human-gate-checkbox"
              type="checkbox"
              checked={confirmedTruthfulness}
              onChange={(e) => setConfirmedTruthfulness(e.target.checked)}
              className="mt-1 h-5 w-5 shrink-0"
            />
            <span>
              {isUrdu
                ? 'میں تصدیق کرتا/کرتی ہوں کہ درج کردہ میٹر ریڈنگ، بل کے دن اور حوالہ نمبر درست ہیں، اور میں خود یہ درخواست پیش کروں گا/گی۔'
                : 'I confirm my wall-meter reading, billing days, and consumer reference number are accurate, and I am manually initiating this citizen request.'}
            </span>
          </label>
        )}
      </div>

      {/* Pinned Thumb-Zone Footer with Safe-Area Bottom Inset */}
      <div
        className="hg-surface shrink-0 border-t px-5 pt-3 sm:px-6"
        style={{
          paddingBottom: 'max(1rem, env(safe-area-inset-bottom, var(--hq-safe-area-bottom, 0px)))'
        }}
      >
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button
            type="button"
            data-testid="human-gate-cancel"
            onClick={onCancel}
            className="hg-surface-alt min-h-[48px] w-full rounded-xl border-2 px-4 py-2.5 text-sm font-bold sm:w-auto"
          >
            {t.humanGateCancel}
          </button>
          <button
            type="button"
            data-testid="human-gate-confirm"
            disabled={
              busy || !confirmedTruthfulness || audit.complaintGate.complaintLocked
            }
            onClick={() => void handleConfirmClick()}
            className="hg-accent min-h-[48px] w-full rounded-xl px-5 py-2.5 text-sm font-bold disabled:opacity-40 sm:w-auto"
          >
            {busy ? '...' : t.humanGateConfirm}
          </button>
        </div>
      </div>
    </dialog>
  );
}
