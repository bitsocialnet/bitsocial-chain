import { renderToStaticMarkup } from "react-dom/server";
import { createInstance, type i18n as I18n, type ResourceLanguage } from "i18next";
import { I18nextProvider } from "react-i18next";
import { LazyMotion, domAnimation } from "framer-motion";
import App from "@/App";
import ChartApp from "@/chart/ChartApp";
import NamesApp from "@/names/NamesApp";
import RichListApp from "@/rich-list/RichListApp";
import { GraphicsModeProvider } from "@/lib/graphics-mode";
import { DEFAULT_LANGUAGE_CODE, SUPPORTED_LANGUAGES, type SupportedLanguage } from "@/lib/locales";
import { CHART_PATH, NAMES_PATH, RICH_LIST_PATH } from "@/lib/site";
import { localizedPageHref, StaticPageContext } from "@/lib/static-page";
import { ThemeProvider, type Theme } from "@/lib/useTheme";

const pages = [
  { pathname: "/", Page: App, metaKey: "meta" },
  { pathname: CHART_PATH, Page: ChartApp, metaKey: "chart.meta" },
  { pathname: RICH_LIST_PATH, Page: RichListApp, metaKey: "richList.meta" },
  { pathname: NAMES_PATH, Page: NamesApp, metaKey: "names.meta" },
] as const;

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (character) => {
    return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[character]!;
  });
}

// Most readers have JavaScript, and for them this page would only flash by before the app replaces it.
// Hide it while the app starts, and show it after all if the app is slow or never starts.
const hideWhileAppStarts = `<script>
      document.documentElement.dataset.starting = "";
      setTimeout(() => delete document.documentElement.dataset.starting, 2000 - performance.now());
    </script>`;

type ReadTranslations = (language: string) => Promise<ResourceLanguage>;

async function createPageI18n(
  code: SupportedLanguage["code"],
  english: ResourceLanguage,
  readTranslations: ReadTranslations,
) {
  const locale = code === DEFAULT_LANGUAGE_CODE ? english : await readTranslations(code);
  const i18n = createInstance();
  await i18n.init({
    lng: code,
    fallbackLng: DEFAULT_LANGUAGE_CODE,
    resources: { en: { translation: english }, [code]: { translation: locale } },
    interpolation: { escapeValue: false },
    showSupportNotice: false,
  });
  return i18n;
}

function renderPage(
  { pathname, Page, metaKey }: (typeof pages)[number],
  { code, dir }: SupportedLanguage,
  i18n: I18n,
  theme: Theme,
) {
  const links = /\bhref="(\/(?:chart\/|rich-list\/|names\/)?)(?=[#"]|\?for=)/g;
  const markup = renderToStaticMarkup(
    <I18nextProvider i18n={i18n}>
      <StaticPageContext.Provider value={{ pathname, theme }}>
        <ThemeProvider initialTheme={theme}>
          <GraphicsModeProvider>
            <LazyMotion features={domAnimation}>
              <div className="chain-static-page">
                <Page />
              </div>
            </LazyMotion>
          </GraphicsModeProvider>
        </ThemeProvider>
      </StaticPageContext.Provider>
    </I18nextProvider>,
  ).replace(links, (_attribute, href: string) => `href="${localizedPageHref(href, code, theme)}`);

  return {
    source: pathname,
    pathname: localizedPageHref(pathname, code, theme),
    decorate(template: string) {
      const marker = '<div id="root"></div>';
      if (!template.includes(marker)) throw new Error(`Missing root in Chain page ${pathname}`);
      return template
        .replace(
          /(<html\b[^>]*\blang=")en"/,
          (_attribute, prefix: string) =>
            `${prefix}${code}" dir="${dir ?? "ltr"}"${theme === "dark" ? ' class="dark" data-static-theme="dark"' : ""}`,
        )
        .replace(
          /<title>[^<]*<\/title>/,
          () => `<title>${escapeHtml(i18n.t(`${metaKey}.title`))}</title>`,
        )
        .replace(
          /(<meta\s+name="description"\s+content=")[^"]*"/,
          (_attribute, prefix: string) =>
            `${prefix}${escapeHtml(i18n.t(`${metaKey}.description`))}"`,
        )
        .replace(/(\b(?:href|src)=")(?:\.\.\/|\.\/)+/g, "$1/")
        .replace(marker, () => `${hideWhileAppStarts}\n    <div id="root">${markup}</div>`);
    },
  };
}

export async function renderStaticPage(
  pathname: string,
  languageCode: string,
  theme: Theme,
  readTranslations: ReadTranslations,
) {
  const page = pages.find((entry) => entry.pathname === pathname);
  const language = SUPPORTED_LANGUAGES.find(({ code }) => code === languageCode);
  if (!page || !language) return null;
  const english = await readTranslations(DEFAULT_LANGUAGE_CODE);
  return renderPage(
    page,
    language,
    await createPageI18n(language.code, english, readTranslations),
    theme,
  );
}

export async function* renderStaticPages(readTranslations: ReadTranslations) {
  const english = await readTranslations(DEFAULT_LANGUAGE_CODE);

  for (const language of SUPPORTED_LANGUAGES) {
    const i18n = await createPageI18n(language.code, english, readTranslations);
    for (const page of pages) {
      yield renderPage(page, language, i18n, "light");
      yield renderPage(page, language, i18n, "dark");
    }
  }
}
