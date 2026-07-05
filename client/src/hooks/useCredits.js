import { useCallback, useSyncExternalStore } from "react";

const KEY = "cf-credits";
const DEFAULT_CREDITS = 90;
const listeners = new Set();

function read() {
  const value = Number(localStorage.getItem(KEY));
  return Number.isFinite(value) && localStorage.getItem(KEY) !== null ? value : DEFAULT_CREDITS;
}

function write(value) {
  localStorage.setItem(KEY, String(Math.max(0, value)));
  listeners.forEach((fn) => fn());
}

function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function useCredits() {
  const credits = useSyncExternalStore(subscribe, read);
  const spendCredits = useCallback((n) => write(read() - n), []);
  const addCredits = useCallback((n) => write(read() + n), []);
  return { credits, spendCredits, addCredits };
}
