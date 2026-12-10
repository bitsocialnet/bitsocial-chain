import { createContext, useContext, useEffect, useState } from "react";

export type Theme = "light" | "dark";

function getInitialTheme(): Theme {
  if (typeof window === "undefined") {
    return "dark";
  }

  try {
    const stored = window.localStorage.getItem("bso-theme");
    if (stored === "light" || stored === "dark") {
      return stored;
    }
  } catch {
    // Storage throws when the browser blocks site data; the system scheme decides then.
  }

  return document.documentElement.dataset?.staticTheme === "dark" ||
    !window.matchMedia("(prefers-color-scheme: light)").matches
    ? "dark"
    : "light";
}

function applyTheme(theme: Theme) {
  document.documentElement.classList.toggle("dark", theme === "dark");
}

const ThemeContext = createContext<{
  theme: Theme;
  toggle: () => void;
} | null>(null);

export function ThemeProvider({
  children,
  initialTheme,
}: {
  children: React.ReactNode;
  initialTheme?: Theme;
}) {
  const [theme, setTheme] = useState<Theme>(() => initialTheme ?? getInitialTheme());

  useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  // Only the reader's own choice is stored, so without one the theme follows the system each load.
  const toggle = () => {
    const next = theme === "dark" ? "light" : "dark";
    try {
      window.localStorage.setItem("bso-theme", next);
    } catch {
      // The current page can still apply the selected theme.
    }
    const url = new URL(window.location.href);
    if (url.searchParams.has("theme")) {
      const page = url.pathname.replace(/^\/dark(?=\/|$)/, "") || "/";
      url.pathname = next === "dark" ? `/dark${page}` : page;
      url.searchParams.set("theme", next);
      window.history.replaceState(window.history.state, "", url);
    }
    setTheme(next);
  };

  return <ThemeContext.Provider value={{ theme, toggle }}>{children}</ThemeContext.Provider>;
}

export function useTheme() {
  const context = useContext(ThemeContext);
  if (!context) {
    throw new Error("useTheme must be used within ThemeProvider");
  }

  return context;
}
