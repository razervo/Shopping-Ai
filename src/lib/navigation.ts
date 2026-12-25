import { useEffect, useRef } from 'react';
import type { NavTab } from '../types';

const VALID_TABS: readonly NavTab[] = ['home', 'shopping', 'history', 'reports', 'profile'];

interface OverlayEntry {
  overlayId: string;
  closedByPop: boolean;
  close: () => void;
}

let overlaySeq = 0;
let ignoreNextPopCount = 0;
let currentTab: NavTab = 'home';
let installed = false;
let tabPopHandler: ((tab: NavTab) => void) | null = null;
const overlayStack: OverlayEntry[] = [];

function isValidTab(value: unknown): value is NavTab {
  return typeof value === 'string' && (VALID_TABS as readonly string[]).includes(value);
}

function handleGlobalPopState(event: PopStateEvent) {
  // Ignore synthetic popstate events triggered by UI close controls (X, Done, Escape, backdrop)
  if (ignoreNextPopCount > 0) {
    ignoreNextPopCount -= 1;
    return;
  }

  // Always dismiss the topmost open overlay (modal, share sheet, preview, or detail view) first
  if (overlayStack.length > 0) {
    const top = overlayStack.pop()!;
    top.closedByPop = true;
    top.close();
    return;
  }

  const nextTab = event.state?.shopmintTab;
  if (isValidTab(nextTab)) {
    currentTab = nextTab;
    tabPopHandler?.(nextTab);
    return;
  }

  // Fallback when returning to an untagged initial browser entry
  if (currentTab !== 'home') {
    currentTab = 'home';
    tabPopHandler?.('home');
  }
}

function ensureInstalled() {
  if (installed || typeof window === 'undefined') return;
  installed = true;
  window.addEventListener('popstate', handleGlobalPopState);
}

/**
 * Registers the root tab navigation popstate handler and tags the initial entry
 * so pressing Back after visiting multiple tabs returns step-by-step.
 */
export function registerTabNavigation(
  activeTab: NavTab,
  onPopTab: (tab: NavTab) => void,
): () => void {
  ensureInstalled();
  currentTab = activeTab;
  tabPopHandler = onPopTab;

  if (typeof window !== 'undefined') {
    const state = window.history.state;
    if (!state?.shopmintTab && !state?.shopmintOverlayId) {
      window.history.replaceState({ ...(state || {}), shopmintTab: activeTab }, '');
    }
  }

  return () => {
    if (tabPopHandler === onPopTab) {
      tabPopHandler = null;
    }
  };
}

/**
 * Pushes a tab transition onto browser history (guarded against duplicate entries).
 */
export function pushTabHistory(tab: NavTab) {
  ensureInstalled();
  currentTab = tab;
  if (typeof window === 'undefined') return;
  const state = window.history.state;
  if (!state?.shopmintOverlayId && state?.shopmintTab === tab) return;
  window.history.pushState({ shopmintTab: tab }, '');
}

/**
 * Replaces the current history entry's tab metadata without pushing a new entry
 * (used for redirects, sign-out, or automatic state resets).
 */
export function replaceTabHistory(tab: NavTab) {
  ensureInstalled();
  currentTab = tab;
  if (typeof window === 'undefined') return;
  const state = window.history.state;
  if (state?.shopmintOverlayId) return;
  window.history.replaceState({ ...(state || {}), shopmintTab: tab }, '');
}

/**
 * React hook that binds any modal, drawer, preview, or detail view to the
 * coordinated Back-button stack. Hardware Back closes only the topmost layer;
 * UI dismissal pops its own history entry without triggering parent navigation.
 */
export function useBackButtonLayer(isOpen: boolean, onClose: () => void, key = 'overlay') {
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!isOpen || typeof window === 'undefined') return;
    ensureInstalled();

    const entry: OverlayEntry = {
      overlayId: `${key}-${++overlaySeq}`,
      closedByPop: false,
      close: () => onCloseRef.current(),
    };

    const baseState = window.history.state || {};
    if (!baseState.shopmintTab && !baseState.shopmintOverlayId) {
      window.history.replaceState({ ...baseState, shopmintTab: currentTab }, '');
    }
    window.history.pushState(
      {
        shopmintTab: isValidTab(baseState.shopmintTab) ? baseState.shopmintTab : currentTab,
        shopmintOverlayId: entry.overlayId,
      },
      '',
    );
    overlayStack.push(entry);

    return () => {
      const idx = overlayStack.indexOf(entry);
      if (idx !== -1) {
        overlayStack.splice(idx, 1);
      }
      if (!entry.closedByPop && window.history.state?.shopmintOverlayId === entry.overlayId) {
        ignoreNextPopCount += 1;
        window.history.back();
      }
    };
  }, [isOpen, key]);
}
