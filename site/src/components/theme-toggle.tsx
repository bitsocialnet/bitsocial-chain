import { Moon, Sun } from "lucide-react";
import { useRef } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { normalizeLanguageCode } from "@/lib/locales";
import { localizedPageHref, useStaticPage } from "@/lib/static-page";
import { useTheme } from "@/lib/useTheme";
import { cn } from "@/lib/utils";

export function NoJsThemeToggle({ mobile }: { mobile?: boolean }) {
  const { i18n, t } = useTranslation();
  const page = useStaticPage();
  if (!page) return null;

  const language = normalizeLanguageCode(i18n.resolvedLanguage ?? i18n.language);
  const themes = ["light", "dark"] as const;

  return themes.map((currentTheme) => {
    const nextTheme = currentTheme === "dark" ? "light" : "dark";
    const href = `${localizedPageHref(page.pathname, language, nextTheme)}?theme=${nextTheme}`;
    const Icon = currentTheme === "dark" ? Moon : Sun;
    return (
      <a
        key={currentTheme}
        href={href}
        data-static-theme-toggle
        aria-label={t("nav.theme")}
        className={cn(
          currentTheme === "dark" ? "hidden dark:inline-flex" : "inline-flex dark:hidden",
          mobile
            ? "w-full items-center justify-center gap-2 rounded-full glass-card px-3 py-3 font-display text-sm text-muted-foreground transition-all hover:border-muted-foreground/40 hover:text-foreground"
            : "h-11 w-11 items-center justify-center rounded-full text-muted-foreground transition-all duration-200 hover:bg-border/70 hover:text-foreground focus-visible:bg-border/70",
        )}
      >
        <Icon aria-hidden="true" className="h-4 w-4 shrink-0" />
        <span className={mobile ? undefined : "sr-only"}>{t("nav.theme")}</span>
      </a>
    );
  });
}

export function ThemeToggle({ mobile }: { mobile?: boolean }) {
  const { theme, toggle } = useTheme();
  const { t } = useTranslation();
  const buttonRef = useRef<HTMLButtonElement>(null);
  const isDark = theme === "dark";

  const handleToggle = () => {
    toggle();
    requestAnimationFrame(() => {
      buttonRef.current?.blur();
    });
  };

  if (mobile) {
    return (
      <button
        ref={buttonRef}
        type="button"
        onClick={handleToggle}
        className="flex w-full items-center justify-center rounded-full glass-card px-3 py-3 font-display text-sm text-muted-foreground transition-all hover:border-muted-foreground/40 hover:text-foreground"
      >
        <span className="flex items-center gap-2">
          {isDark ? <Moon className="h-4 w-4 shrink-0" /> : <Sun className="h-4 w-4 shrink-0" />}
          <span>{t("nav.theme")}</span>
        </span>
      </button>
    );
  }

  return (
    <Button
      ref={buttonRef}
      variant="ghost"
      size="icon"
      className="relative h-11 w-11 text-muted-foreground hover:bg-border/70 hover:text-foreground focus:bg-transparent focus-visible:bg-border/70 active:bg-transparent"
      onClick={handleToggle}
    >
      <Sun className="h-4 w-4 rotate-0 scale-100 transition-all dark:-rotate-90 dark:scale-0" />
      <Moon className="absolute h-4 w-4 rotate-90 scale-0 transition-all dark:rotate-0 dark:scale-100" />
      <span className="sr-only">{t("theme.toggle")}</span>
    </Button>
  );
}
