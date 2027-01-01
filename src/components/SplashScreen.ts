import { Capacitor } from '@capacitor/core';
import { SplashScreen as NativeSplashScreen } from '@capacitor/splash-screen';

const SPLASH_ELEMENT_ID = 'dt-splash-screen';
const MIN_DISPLAY_MS = 900;
const FADE_OUT_MS = 480;
const SAFETY_HIDE_MS = 3200;

let nativeHidden = false;
let webDismissScheduled = false;
let webDismissed = false;
let mountedAt = Date.now();
let safetyTimer: number | null = null;

/**
 * Hides the native Capacitor SplashScreen when running on Android/iOS.
 * Safe no-op on web browsers.
 */
export async function hideNativeSplashScreen(fadeOutDuration = 280): Promise<void> {
  if (nativeHidden) return;
  nativeHidden = true;
  try {
    if (Capacitor.isNativePlatform()) {
      await NativeSplashScreen.hide({ fadeOutDuration });
    }
  } catch {
    // Ignore if plugin is unavailable on the current platform/build.
  }
}

/**
 * Starts the fade-out animation for the in-app full-screen splash overlay
 * (`./splash-dungeon-table.png`) and removes it from the DOM afterward.
 */
export function dismissWebSplashScreen(immediate = false): void {
  if (webDismissed) return;
  const el = document.getElementById(SPLASH_ELEMENT_ID);
  if (!el) {
    webDismissed = true;
    void hideNativeSplashScreen(200);
    return;
  }

  if (immediate) {
    finishDismiss(el);
    return;
  }

  if (webDismissScheduled) return;
  webDismissScheduled = true;

  const elapsed = Date.now() - mountedAt;
  const waitMs = Math.max(0, MIN_DISPLAY_MS - elapsed);

  window.setTimeout(() => {
    finishDismiss(el);
  }, waitMs);
}

function finishDismiss(el: HTMLElement): void {
  if (webDismissed) return;
  webDismissed = true;
  if (safetyTimer !== null) {
    window.clearTimeout(safetyTimer);
    safetyTimer = null;
  }

  void hideNativeSplashScreen(250);
  el.classList.add('is-hidden');
  el.setAttribute('aria-hidden', 'true');

  window.setTimeout(() => {
    el.remove();
  }, FADE_OUT_MS + 60);
}

/**
 * Initializes the splash screen lifecycle as soon as the app mounts:
 * - Hides the native Android splash after the web splash paints
 * - Allows quick tap-to-skip after a brief moment
 * - Guarantees dismissal with a safety timer so the app can never stay blocked
 */
export function initSplashScreen(): void {
  mountedAt = Date.now();
  const el = document.getElementById(SPLASH_ELEMENT_ID);

  // Hide the native splash once the WebView has painted the first frame
  requestAnimationFrame(() => {
    void hideNativeSplashScreen(260);
  });

  if (!el) return;

  // Hide broken image cleanly if somehow missing offline, keeping dark branded fallback
  const img = el.querySelector('img');
  if (img) {
    img.addEventListener(
      'error',
      () => {
        img.classList.add('is-missing');
      },
      { once: true }
    );
  }

  // Allow users to tap/click to skip after initial reveal
  el.addEventListener('click', () => {
    if (Date.now() - mountedAt > 300) {
      dismissWebSplashScreen(true);
    }
  });

  // Safety net so splash can never lock the UI
  safetyTimer = window.setTimeout(() => {
    dismissWebSplashScreen(true);
  }, SAFETY_HIDE_MS);
}
