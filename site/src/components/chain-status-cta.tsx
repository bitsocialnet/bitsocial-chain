import type { MouseEvent } from "react";
import { ArrowRight } from "lucide-react";
import { useTranslation } from "react-i18next";
import { scrollToMailingListSection } from "@/lib/mailing-list-nav";
import { NAMES_PATH } from "@/lib/site";
import { cn } from "@/lib/utils";

const chainStatusCtaClassName = cn(
  "relative inline-flex items-center justify-center rounded-full px-4 py-1.5 font-display text-xs font-semibold",
  "border border-blue-core/30 bg-blue-core/[0.08] text-foreground/90",
  "transition-[background-color,border-color,color] duration-200",
  "hover:bg-blue-core hover:border-blue-core hover:text-white",
  "dark:border-blue-core/45 dark:bg-blue-core/[0.18] dark:hover:bg-blue-core dark:hover:text-white",
  // Invisible hit-area: keeps the pill's compact size but gives it a ~44px
  // effective mobile touch target.
  "after:absolute after:-inset-y-2 after:inset-x-0 after:content-['']",
);

function scrollToNewsletter(event: MouseEvent<HTMLAnchorElement>) {
  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
    return;
  event.preventDefault();
  scrollToMailingListSection();
}

export default function ChainStatusCta() {
  const { t } = useTranslation();

  return (
    <div className="hero-status">
      <a href="#mailing-list" className={chainStatusCtaClassName} onClick={scrollToNewsletter}>
        {t("hero.statusCta")}
      </a>
      <a href={NAMES_PATH} className={cn(chainStatusCtaClassName, "gap-1")}>
        {t("hero.namesCta")}
        <ArrowRight aria-hidden className="h-3.5 w-3.5 rtl:-scale-x-100" />
      </a>
    </div>
  );
}
