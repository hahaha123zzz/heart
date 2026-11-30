import { browserStorage } from "@/shared/storage";

export type Theme = "light" | "dark" | "glass" | "snow";
export type ThemePreference = "snow" | "dark" | "system";
export const THEME_STORAGE_KEY = "deeptutor-theme";
const MODE_KEY = "zhixue-theme-mode";
const themeListeners = new Set<(theme: Theme) => void>();
export const ACCENT_THEMES = [
  { id: "blue", label: "晴空蓝", color: "#3678F5" },
  { id: "green", label: "松石绿", color: "#209C71" },
  { id: "purple", label: "鸢尾紫", color: "#8655E5" },
  { id: "orange", label: "暖阳橙", color: "#E98032" },
  { id: "pink", label: "蔷薇粉", color: "#DD578B" },
] as const;
export type AccentTheme = typeof ACCENT_THEMES[number]["id"];
export function getAccentTheme(): AccentTheme {
  if (typeof window === "undefined") return "blue";
  try { return ACCENT_THEMES.find(t => t.id === localStorage.getItem("yijing:accent"))?.id || "blue"; } catch { return "blue"; }
}
export function setAccentTheme(theme: AccentTheme) {
  localStorage.setItem("yijing:accent", theme);
  document.documentElement.dataset.accent = theme;
}

export function subscribeToThemeChanges(listener: (theme: Theme) => void): () => void {
  themeListeners.add(listener);
  return () => { themeListeners.delete(listener); };
}

export function getStoredTheme(): Theme {
  if (typeof window === "undefined") return "snow";
  try {
    const value = localStorage.getItem(THEME_STORAGE_KEY);
    return value === "light" || value === "dark" || value === "glass" ? value : "snow";
  } catch { return "snow"; }
}

export function getThemePreference(): ThemePreference {
  if (typeof window === "undefined") return "snow";
  try { if (localStorage.getItem(MODE_KEY) === "system") return "system"; } catch { /* Use the stored color theme. */ }
  return getStoredTheme() === "dark" ? "dark" : "snow";
}

export function saveThemeToStorage(theme: Theme): boolean {
  if (typeof window === "undefined") return false;
  try { return browserStorage.writeRaw("local", THEME_STORAGE_KEY, theme); }
  catch { return false; }
}

export function getSystemTheme(): Theme {
  return typeof window !== "undefined" && window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "snow";
}

export function applyThemeToDocument(theme: Theme): void {
  if (typeof document === "undefined") return;
  document.documentElement.classList.remove("dark", "theme-glass", "theme-snow");
  if (theme === "dark") document.documentElement.classList.add("dark");
  if (theme === "glass") document.documentElement.classList.add("theme-glass");
  if (theme === "snow") document.documentElement.classList.add("theme-snow");
}

export function initializeTheme(): Theme {
  const theme = getThemePreference() === "system" ? getSystemTheme() : getStoredTheme();
  applyThemeToDocument(theme);
  return theme;
}

export function setTheme(theme: Theme): void {
  if (typeof window === "undefined") return;
  try { localStorage.removeItem(MODE_KEY); } catch { /* Applying a theme still works for this visit. */ }
  saveThemeToStorage(theme);
  applyThemeToDocument(theme);
  themeListeners.forEach(listener => listener(theme));
}

export function setThemePreference(preference: ThemePreference): boolean {
  try {
    localStorage.setItem(MODE_KEY, preference);
    const theme = preference === "system" ? getSystemTheme() : preference;
    if (!saveThemeToStorage(theme)) return false;
    applyThemeToDocument(theme);
    themeListeners.forEach(listener => listener(theme));
    return true;
  } catch { return false; }
}
