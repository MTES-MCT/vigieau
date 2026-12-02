export const TALLY_FORM_URL = 'https://tally.so/embed/w881YY';
export const TALLY_FEEDBACK_IFRAME_TITLE = 'VigiEau - retours utilisateurs';
export const TALLY_OPEN_EVENT = 'vigieau:open-feedback';

export function openAccessibleTallyPopup(window: Window): boolean {
  if (window.self !== window.top) return false;
  window.dispatchEvent(new Event(TALLY_OPEN_EVENT));
  return true;
}

export function isTallySubmission(event: MessageEvent, frame: Window | null): boolean {
  if (!frame || event.source !== frame || event.origin !== new URL(TALLY_FORM_URL).origin) return false;
  try {
    const message = typeof event.data === 'string' ? JSON.parse(event.data) : event.data;
    return message?.event === 'Tally.FormSubmitted';
  } catch {
    return false;
  }
}
