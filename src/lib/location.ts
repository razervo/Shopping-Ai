// Browser/Android Chrome/PWA Geolocation helper with explicit permission diagnostics
// Never returns fake or guessed locations; always surfaces actionable error reasons.

export type GeoPermissionStatus = 'granted' | 'prompt' | 'denied' | 'unsupported' | 'insecure';

export interface DetectedLocation {
  latitude: number;
  longitude: number;
  accuracyMeters: number;
  postalCode?: string;
  locality?: string;
  district?: string;
  state?: string;
  lookupFailed?: boolean;
}

export interface LocationError {
  code: 'INSECURE' | 'UNSUPPORTED' | 'PERMISSION_DENIED' | 'BLOCKED' | 'UNAVAILABLE' | 'TIMEOUT';
  message: string;
  guidance: string;
}

export function isSecureLocationContext(): boolean {
  if (typeof window === 'undefined') return false;
  if (window.isSecureContext) return true;
  const host = window.location.hostname;
  return host === 'localhost' || host === '127.0.0.1';
}

export async function queryGeolocationPermission(): Promise<GeoPermissionStatus> {
  if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
    return 'unsupported';
  }
  if (!isSecureLocationContext()) {
    return 'insecure';
  }
  if ('permissions' in navigator && typeof navigator.permissions?.query === 'function') {
    try {
      const status = await navigator.permissions.query({
        name: 'geolocation' as PermissionName,
      });
      if (status.state === 'granted' || status.state === 'denied' || status.state === 'prompt') {
        return status.state;
      }
    } catch {
      // Some older WebViews/Safari versions do not support querying 'geolocation'
    }
  }
  return 'prompt';
}

export async function requestCurrentLocation(): Promise<
  { ok: true; data: DetectedLocation } | { ok: false; error: LocationError }
> {
  if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
    return {
      ok: false,
      error: {
        code: 'UNSUPPORTED',
        message: 'Location detection is not supported in this browser or device.',
        guidance: 'Enter your 6-digit PIN code and locality manually below.',
      },
    };
  }

  if (!isSecureLocationContext()) {
    return {
      ok: false,
      error: {
        code: 'INSECURE',
        message: 'Location access requires a secure HTTPS connection.',
        guidance: 'Open Shopping Hisab over HTTPS or enter your PIN code and locality manually.',
      },
    };
  }

  const preStatus = await queryGeolocationPermission();
  if (preStatus === 'denied') {
    return {
      ok: false,
      error: {
        code: 'BLOCKED',
        message: 'Location permission is blocked in your browser or app settings.',
        guidance:
          'On Android Chrome: tap the lock/sliders icon in the address bar → Permissions → Location → Allow, then tap Retry. You can also enter your PIN code manually.',
      },
    };
  }

  const position = await new Promise<GeolocationPosition>((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(resolve, reject, {
      enableHighAccuracy: true,
      timeout: 12000,
      maximumAge: 30000,
    });
  }).catch((err: GeolocationPositionError | unknown) => {
    return err as GeolocationPositionError;
  });

  if (!('coords' in position)) {
    const code = typeof position?.code === 'number' ? position.code : 0;
    if (code === 1) {
      const postStatus = await queryGeolocationPermission();
      const blocked = postStatus === 'denied';
      return {
        ok: false,
        error: {
          code: blocked ? 'BLOCKED' : 'PERMISSION_DENIED',
          message: blocked
            ? 'Location permission was blocked.'
            : 'Location permission was denied.',
          guidance: blocked
            ? 'Enable Location in browser/app settings (Site settings → Location → Allow) and tap Retry, or enter your PIN code and locality manually.'
            : 'You can tap Retry to allow location access, or enter your 6-digit PIN code and locality manually.',
        },
      };
    }
    if (code === 2) {
      return {
        ok: false,
        error: {
          code: 'UNAVAILABLE',
          message: 'Your device could not determine a GPS/network location.',
          guidance:
            'Make sure Location Services (GPS) is turned on in Android Quick Settings and try again, or enter your PIN code manually.',
        },
      };
    }
    if (code === 3) {
      return {
        ok: false,
        error: {
          code: 'TIMEOUT',
          message: 'Location request timed out.',
          guidance:
            'Move closer to a window or enable Wi-Fi/GPS accuracy and tap Retry, or type your PIN code and locality manually.',
        },
      };
    }
    return {
      ok: false,
      error: {
        code: 'UNAVAILABLE',
        message: 'Could not retrieve your current location.',
        guidance: 'Enter your 6-digit PIN code and locality manually below.',
      },
    };
  }

  const { latitude, longitude, accuracy } = position.coords;

  try {
    const res = await fetch(
      `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(
        String(latitude),
      )}&lon=${encodeURIComponent(String(longitude))}&addressdetails=1`,
    );
    if (!res.ok) throw new Error('Reverse geocode failed');
    const data = (await res.json()) as {
      address?: {
        postcode?: string;
        suburb?: string;
        neighbourhood?: string;
        quarter?: string;
        village?: string;
        town?: string;
        city?: string;
        state_district?: string;
        county?: string;
        state?: string;
      };
    };
    const addr = data.address || {};
    const rawPin = (addr.postcode || '').replace(/\D/g, '').slice(0, 6);
    return {
      ok: true,
      data: {
        latitude,
        longitude,
        accuracyMeters: Math.round(accuracy || 0),
        postalCode: rawPin.length === 6 ? rawPin : undefined,
        locality: addr.suburb || addr.neighbourhood || addr.quarter || addr.village || addr.town || undefined,
        district: addr.state_district || addr.city || addr.town || addr.county || undefined,
        state: addr.state || undefined,
        lookupFailed: false,
      },
    };
  } catch {
    return {
      ok: true,
      data: {
        latitude,
        longitude,
        accuracyMeters: Math.round(accuracy || 0),
        lookupFailed: true,
      },
    };
  }
}
