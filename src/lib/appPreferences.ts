// Persistent per-user App Preferences (App Settings customization panel)
// Stored safely in localStorage so user preferences apply instantly offline & across reloads.

export interface AppPreferences {
  density: 'comfortable' | 'compact';
  autoExpandShorthand: boolean;
  autoCollapseBillBasics: boolean;
  brandAwareMatching: boolean;
  confirmDestructiveActions: boolean;
  budgetWarningEnabled: boolean;
  budgetAlertPercent: number; // 50 - 100
  showToastAlerts: boolean;
  defaultLandingTab: 'home' | 'shopping' | 'history' | 'reports';
}

export const DEFAULT_APP_PREFERENCES: AppPreferences = {
  density: 'comfortable',
  autoExpandShorthand: true,
  autoCollapseBillBasics: true,
  brandAwareMatching: true,
  confirmDestructiveActions: true,
  budgetWarningEnabled: true,
  budgetAlertPercent: 85,
  showToastAlerts: true,
  defaultLandingTab: 'home',
};

const STORAGE_KEY_PREFIX = 'shopping_hisab_prefs_v1:';

export function loadAppPreferences(uid?: string | null): AppPreferences {
  if (typeof localStorage === 'undefined') return { ...DEFAULT_APP_PREFERENCES };
  try {
    const key = `${STORAGE_KEY_PREFIX}${uid || 'default'}`;
    const raw = localStorage.getItem(key);
    if (!raw) return { ...DEFAULT_APP_PREFERENCES };
    const parsed = JSON.parse(raw) as Partial<AppPreferences>;
    return {
      density: parsed.density === 'compact' ? 'compact' : 'comfortable',
      autoExpandShorthand: parsed.autoExpandShorthand !== false,
      autoCollapseBillBasics: parsed.autoCollapseBillBasics !== false,
      brandAwareMatching: parsed.brandAwareMatching !== false,
      confirmDestructiveActions: parsed.confirmDestructiveActions !== false,
      budgetWarningEnabled: parsed.budgetWarningEnabled !== false,
      budgetAlertPercent:
        typeof parsed.budgetAlertPercent === 'number' &&
        parsed.budgetAlertPercent >= 50 &&
        parsed.budgetAlertPercent <= 100
          ? Math.round(parsed.budgetAlertPercent)
          : DEFAULT_APP_PREFERENCES.budgetAlertPercent,
      showToastAlerts: parsed.showToastAlerts !== false,
      defaultLandingTab:
        parsed.defaultLandingTab === 'shopping' ||
        parsed.defaultLandingTab === 'history' ||
        parsed.defaultLandingTab === 'reports'
          ? parsed.defaultLandingTab
          : 'home',
    };
  } catch {
    return { ...DEFAULT_APP_PREFERENCES };
  }
}

export function saveAppPreferences(uid: string | null | undefined, prefs: AppPreferences): void {
  if (typeof localStorage === 'undefined') return;
  try {
    const key = `${STORAGE_KEY_PREFIX}${uid || 'default'}`;
    localStorage.setItem(key, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota errors
  }
}
