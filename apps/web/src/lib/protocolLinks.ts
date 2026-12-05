export const PITC_PRIMARY_EMAIL = 'ccms@pitc.com.pk';
export const PITC_QA_CC_EMAIL = 'qaccms@pitc.com.pk';
export const MAX_HANDOFF_URL_LENGTH = 1800;
export const BLOB_REVOKE_DELAY_MS = 10_000;

export type DevicePlatform = 'ios' | 'android' | 'desktop';

export interface DeviceEnvironment {
  userAgent?: string;
  maxTouchPoints?: number;
  platform?: string;
}

export interface EmailHandoffOptions {
  to?: string;
  cc?: string;
  subject: string;
  body: string;
  maxUrlLength?: number;
}

export interface EmailHandoffResult {
  to: string;
  cc?: string;
  subject: string;
  body: string;
  gmailUrl: string;
  mailtoUrl: string;
  fullText: string;
  wasCapped: boolean;
}

export interface SmsHandoffState {
  recipient: string;
  body: string;
  platform: DevicePlatform;
  smsUri: string;
  shouldOpenModal: boolean;
}

export interface WhatsAppUrlResult {
  url: string;
  fullText: string;
  wasCapped: boolean;
}

/**
 * Truncates `text` at Unicode code-point boundaries so that `prefix + encodeURIComponent(truncated)`
 * never exceeds `maxTotalLength`. Never splits UTF-16 surrogate pairs or `%XX` percent-escapes.
 */
export function truncateEncodedForUrl(
  prefix: string,
  text: string,
  maxTotalLength: number = MAX_HANDOFF_URL_LENGTH
): { encoded: string; truncated: boolean } {
  const fullEncoded = encodeURIComponent(text);
  if (prefix.length + fullEncoded.length <= maxTotalLength) {
    return { encoded: fullEncoded, truncated: false };
  }

  let acc = '';
  for (const codePoint of text) {
    const next = encodeURIComponent(codePoint);
    if (prefix.length + acc.length + next.length > maxTotalLength) {
      break;
    }
    acc += next;
  }

  return { encoded: acc, truncated: true };
}

/**
 * Copies text to the system clipboard using `navigator.clipboard.writeText` with a
 * `<textarea>` + `document.execCommand('copy')` fallback for offline/restricted webviews.
 */
export async function copyTextToClipboard(text: string): Promise<boolean> {
  if (
    typeof navigator !== 'undefined' &&
    navigator.clipboard &&
    typeof navigator.clipboard.writeText === 'function'
  ) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to legacy textarea fallback
    }
  }

  if (typeof document === 'undefined' || !document.body) {
    return false;
  }

  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.setAttribute('readonly', '');
  textarea.style.position = 'fixed';
  textarea.style.opacity = '0';
  textarea.style.pointerEvents = 'none';
  document.body.appendChild(textarea);

  try {
    textarea.focus();
    textarea.select();
    textarea.setSelectionRange(0, text.length);
    if (typeof document.execCommand === 'function') {
      return document.execCommand('copy');
    }
    return false;
  } catch {
    return false;
  } finally {
    document.body.removeChild(textarea);
  }
}

/**
 * Builds Gmail Web Compose URL (capped at `maxUrlLength`, default 1800 chars),
 * safe `mailto:` URI (with `%20` spaces, never `+`), and full plain-text email for clipboard fallback.
 * Defaults PITC routing to `ccms@pitc.com.pk` (To) and `qaccms@pitc.com.pk` (CC).
 */
export function buildEmailHandoff(options: EmailHandoffOptions): EmailHandoffResult {
  const to = (options.to ?? PITC_PRIMARY_EMAIL).trim() || PITC_PRIMARY_EMAIL;
  const rawCc = options.cc === undefined ? PITC_QA_CC_EMAIL : options.cc.trim();
  const cc = rawCc && rawCc.toLowerCase() !== to.toLowerCase() ? rawCc : undefined;
  const subject = options.subject;
  const body = options.body;
  const maxUrlLength = options.maxUrlLength ?? MAX_HANDOFF_URL_LENGTH;

  const fullText = [
    `To: ${to}`,
    ...(cc ? [`CC: ${cc}`] : []),
    `Subject: ${subject}`,
    '',
    body
  ].join('\n');

  const gmailParams = [
    'view=cm',
    'fs=1',
    `to=${encodeURIComponent(to)}`,
    ...(cc ? [`cc=${encodeURIComponent(cc)}`] : []),
    `su=${encodeURIComponent(subject)}`,
    'body='
  ].join('&');
  const gmailPrefix = `https://mail.google.com/mail/?${gmailParams}`;
  const { encoded: cappedBodyEncoded, truncated } = truncateEncodedForUrl(
    gmailPrefix,
    body,
    maxUrlLength
  );
  const gmailUrl = `${gmailPrefix}${cappedBodyEncoded}`;

  const mailtoQuery = [
    ...(cc ? [`cc=${encodeURIComponent(cc)}`] : []),
    `subject=${encodeURIComponent(subject)}`,
    `body=${encodeURIComponent(body)}`
  ].join('&');
  const mailtoUrl = `mailto:${to}?${mailtoQuery}`;

  return {
    to,
    cc,
    subject,
    body,
    gmailUrl,
    mailtoUrl,
    fullText,
    wasCapped: truncated
  };
}

/**
 * Opens Gmail Web Compose in a new tab with `noopener,noreferrer`.
 * If the Gmail URL was capped at 1800 chars, auto-copies the full email text to clipboard.
 */
export async function openGmailCompose(
  options: EmailHandoffOptions,
  opener?: (url: string) => void
): Promise<EmailHandoffResult & { copiedToClipboard: boolean }> {
  const result = buildEmailHandoff(options);
  let copiedToClipboard = false;
  if (result.wasCapped) {
    copiedToClipboard = await copyTextToClipboard(result.fullText);
  }

  if (opener) {
    opener(result.gmailUrl);
  } else if (typeof window !== 'undefined' && typeof window.open === 'function') {
    window.open(result.gmailUrl, '_blank', 'noopener,noreferrer');
  }

  return {
    ...result,
    copiedToClipboard
  };
}

/**
 * Navigates to a `mailto:` URI in-place WITHOUT `target="_blank"` so browsers do not leave orphan blank tabs.
 */
export function openMailtoSafe(mailtoUrl: string, navigate?: (url: string) => void): void {
  if (navigate) {
    navigate(mailtoUrl);
    return;
  }
  if (typeof window !== 'undefined') {
    window.location.href = mailtoUrl;
  }
}

/**
 * Detects whether the current device is iOS (including iPadOS desktop-mode Safari), Android, or Desktop.
 */
export function detectDevicePlatform(env?: DeviceEnvironment): DevicePlatform {
  const ua =
    env?.userAgent ?? (typeof navigator !== 'undefined' ? navigator.userAgent : '') ?? '';
  const maxTouchPoints =
    env?.maxTouchPoints ??
    (typeof navigator !== 'undefined' ? navigator.maxTouchPoints ?? 0 : 0);
  const platform =
    env?.platform ?? (typeof navigator !== 'undefined' ? navigator.platform : '') ?? '';

  if (/iPad|iPhone|iPod/i.test(ua)) {
    return 'ios';
  }
  // iPadOS 13+ Safari reports Macintosh UA with multi-touch points > 1
  if ((/Macintosh/i.test(ua) || /MacIntel/i.test(platform)) && maxTouchPoints > 1) {
    return 'ios';
  }
  if (/Android/i.test(ua)) {
    return 'android';
  }
  return 'desktop';
}

/**
 * Builds an OS-appropriate `sms:` URI (`&body=` on iOS, `?body=` on Android/default) using `%20` spaces.
 */
export function buildSmsUri(
  recipient: string,
  body: string,
  platform: DevicePlatform = 'android'
): string {
  const cleanRecipient = recipient.replace(/[^\d+]/g, '');
  const separator = platform === 'ios' ? '&' : '?';
  return `sms:${cleanRecipient}${separator}body=${encodeURIComponent(body)}`;
}

/**
 * Resolves smart SMS handoff state: mobile platforms navigate directly, desktop opens `SmsHandoffModal`.
 */
export function resolveSmsHandoff(
  recipient: string,
  body: string,
  detectPlatform: () => DevicePlatform = () => detectDevicePlatform()
): SmsHandoffState {
  const platform = detectPlatform();
  const smsUri = buildSmsUri(recipient, body, platform);
  return {
    recipient: recipient.replace(/[^\d+]/g, ''),
    body,
    platform,
    smsUri,
    shouldOpenModal: platform === 'desktop'
  };
}

/**
 * Triggers smart SMS handoff:
 * - On iOS/Android: navigates in-place to OS-correct `sms:` URI (no `target="_blank"`).
 * - On Desktop: invokes `onOpenDesktopModal(state)` to display `SmsHandoffModal`.
 */
export function triggerSmsHandoff(
  recipient: string,
  body: string,
  options?: {
    detectPlatform?: () => DevicePlatform;
    onOpenDesktopModal?: (state: SmsHandoffState) => void;
    navigate?: (uri: string) => void;
  }
): SmsHandoffState {
  const state = resolveSmsHandoff(recipient, body, options?.detectPlatform);
  if (state.shouldOpenModal) {
    options?.onOpenDesktopModal?.(state);
  } else if (options?.navigate) {
    options.navigate(state.smsUri);
  } else if (typeof window !== 'undefined') {
    window.location.href = state.smsUri;
  }
  return state;
}

/**
 * Builds a `https://wa.me/` URL strictly capped at `maxLength` (default 1800 chars)
 * without splitting UTF-16 surrogate pairs or `%XX` percent-escapes.
 */
export function buildWhatsAppUrl(
  phone: string,
  text: string,
  maxLength: number = MAX_HANDOFF_URL_LENGTH
): WhatsAppUrlResult {
  const cleanPhone = phone.replace(/[^\d]/g, '');
  const prefix = cleanPhone
    ? `https://wa.me/${cleanPhone}?text=`
    : 'https://wa.me/?text=';
  const { encoded, truncated } = truncateEncodedForUrl(prefix, text, maxLength);

  return {
    url: `${prefix}${encoded}`,
    fullText: text,
    wasCapped: truncated
  };
}

/**
 * Opens a `wa.me` link and auto-copies `fullText` to clipboard whenever the URL was capped.
 */
export async function openWhatsAppHandoff(
  phone: string,
  text: string,
  options?: {
    maxLength?: number;
    opener?: (url: string) => void;
  }
): Promise<WhatsAppUrlResult & { copiedToClipboard: boolean }> {
  const result = buildWhatsAppUrl(phone, text, options?.maxLength);
  let copiedToClipboard = false;
  if (result.wasCapped) {
    copiedToClipboard = await copyTextToClipboard(result.fullText);
  }

  if (options?.opener) {
    options.opener(result.url);
  } else if (typeof window !== 'undefined' && typeof window.open === 'function') {
    window.open(result.url, '_blank', 'noopener,noreferrer');
  }

  return {
    ...result,
    copiedToClipboard
  };
}

/**
 * Triggers a Blob file download and delays `URL.revokeObjectURL(url)` by `10_000ms`
 * so `.ics`/`.json` downloads do not fail on Firefox, Safari, or mobile browsers.
 */
export function triggerSafeBlobDownload(
  blob: Blob,
  filename: string,
  revokeDelayMs: number = BLOB_REVOKE_DELAY_MS
): string | null {
  if (
    typeof URL === 'undefined' ||
    typeof URL.createObjectURL !== 'function' ||
    typeof document === 'undefined'
  ) {
    return null;
  }

  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.style.display = 'none';
  if (document.body) {
    document.body.appendChild(anchor);
  }
  anchor.click();
  if (anchor.parentNode) {
    anchor.parentNode.removeChild(anchor);
  }

  globalThis.setTimeout(() => {
    if (typeof URL.revokeObjectURL === 'function') {
      URL.revokeObjectURL(url);
    }
  }, revokeDelayMs);

  return url;
}
