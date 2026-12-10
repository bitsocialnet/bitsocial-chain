import { createContext, useContext } from "react";
import { DEFAULT_LANGUAGE_CODE, type SupportedLanguageCode } from "./locales";

import type { Theme } from "./useTheme";

export const StaticPageContext = createContext<{ pathname: string; theme: Theme } | null>(null);

export function useStaticPage() {
  return useContext(StaticPageContext);
}

export function localizedPageHref(
  pathname: string,
  language: SupportedLanguageCode,
  theme: Theme = "light",
) {
  const localePath =
    language === DEFAULT_LANGUAGE_CODE ? pathname : `/languages/${language}${pathname}`;
  return theme === "dark" ? `/dark${localePath}` : localePath;
}
