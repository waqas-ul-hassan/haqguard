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
  const [confirmedTruthfulness, setConfirmedTruthfulness] = useState(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    const shell = mainShellRef.current;
    if (!dialog) return;

    if (isOpen && !wasOpenRef.current) {
      previousActiveRef.current =
        document.activeElement instanceof HTMLElement ? document.activeElement : null;
      wasOpenRef.current = true;
      setConfirmedTruthfulness(false);
      if (shell) shell.inert = true;
      if (!dialog.open && typeof dialog.showModal === 'function') {
        dialog.showModal();
      }
    } else if (!isOpen && wasOpenRef.current) {
      wasOpenRef.current = false;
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
      className="hg-surface m-auto w-full max-w-lg rounded-2xl border-2 p-6 shadow-xl backdrop:bg-slate-900/60"
    >
      <div className="space-y-4 text-start">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-6 w-6 shrink-0" aria-hidden="true" />
            <h2 id="human-gate-title" className="text-lg font-extrabold">
              {t.humanGateTitle}
            </h2>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label={t.humanGateCancel}
            className="hg-surface-alt inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border p-2"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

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
              className="mt-1 h-4 w-4"
            />
            <span>
              {isUrdu
                ? 'میں تصدیق کرتا/کرتی ہوں کہ درج کردہ میٹر ریڈنگ، بل کے دن اور حوالہ نمبر درست ہیں، اور میں خود یہ درخواست پیش کروں گا/گی۔'
                : 'I confirm my wall-meter reading, billing days, and consumer reference number are accurate, and I am manually initiating this citizen request.'}
            </span>
          </label>
        )}

        <div className="flex flex-wrap justify-end gap-2 pt-2">
          <button
            type="button"
            data-testid="human-gate-cancel"
            onClick={onCancel}
            className="hg-surface-alt min-h-[44px] rounded-xl border-2 px-4 py-2 text-sm font-bold"
          >
            {t.humanGateCancel}
          </button>
          <button
            type="button"
            data-testid="human-gate-confirm"
            disabled={
              busy || !confirmedTruthfulness || audit.complaintGate.complaintLocked
            }
            onClick={() => void onConfirmApprove()}
            className="hg-accent min-h-[44px] rounded-xl px-4 py-2 text-sm font-bold disabled:opacity-40"
          >
            {busy ? '...' : t.humanGateConfirm}
          </button>
        </div>
      </div>
    </dialog>
  );
}
