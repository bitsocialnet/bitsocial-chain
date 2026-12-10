import { createContext, useContext } from "react";
import { DEFAULT_LANGUAGE_CODE, LANGUAGE_QUERY_PARAM, type SupportedLanguageCode } from "./locales";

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

export function updateExplicitLanguage(url: URL, language: SupportedLanguageCode) {
  const localizedPath = /^\/(dark\/)?languages\/[^/]+(\/.*)$/.exec(url.pathname);
  if (localizedPath) {
    url.pathname = localizedPageHref(
      localizedPath[2],
      language,
      localizedPath[1] ? "dark" : "light",
    );
  }
  if (
    url.searchParams.has(LANGUAGE_QUERY_PARAM) ||
    (localizedPath && language === DEFAULT_LANGUAGE_CODE)
  ) {
    url.searchParams.set(LANGUAGE_QUERY_PARAM, language);
  }
}
