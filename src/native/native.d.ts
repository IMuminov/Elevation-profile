/** What the Android app puts on the page (nothing in a browser). */
interface ElevationNativePort {
  postMessage(message: string): void;
  onmessage: ((e: { data: unknown }) => void) | null;
}
interface Window {
  ElevationNative?: ElevationNativePort;
}
