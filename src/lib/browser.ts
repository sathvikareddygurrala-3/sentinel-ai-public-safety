export interface BrowserLocation {
  lat: number;
  lng: number;
  accuracy?: number;
}

/** Ask the browser for the user's location. Runs only after an explicit user action. */
export function getBrowserLocation(): Promise<BrowserLocation> {
  return new Promise((resolve, reject) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      reject(new Error('This browser does not support location access. Enter the location manually or pick it on the map.'));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: pos.coords.accuracy }),
      (err) => {
        const message = err.code === 1
          ? 'Location permission was denied. Enter the location manually or pick it on the map.'
          : err.code === 3
            ? 'Location request timed out. Try again or pick the location on the map.'
            : 'Your location is not available right now. Enter it manually or pick it on the map.';
        reject(new Error(message));
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 30000 },
    );
  });
}

/** Open a downloaded blob in a new tab. The URL is released after a short delay. */
export function openBlob(blob: Blob): void {
  const url = URL.createObjectURL(blob);
  window.open(url, '_blank', 'noopener,noreferrer');
  window.setTimeout(() => URL.revokeObjectURL(url), 60000);
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10000);
}
