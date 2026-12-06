import type { Popup } from 'leaflet';

/** Refresh translated text without moving the map or triggering a layer rebuild. */
export function refreshPopupWithoutPanning(popup: Popup): void {
  const autoPan = popup.options.autoPan;
  popup.options.autoPan = false;
  try {
    popup.update();
  } finally {
    popup.options.autoPan = autoPan;
  }
}

export function setPopupCloseLabel(popup: Popup, label: string): void {
  const close = popup.getElement()?.querySelector('.leaflet-popup-close-button');
  close?.setAttribute('title', label);
  close?.setAttribute('aria-label', label);
}
