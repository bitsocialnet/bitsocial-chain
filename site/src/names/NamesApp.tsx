import { SpeedInsights } from "@vercel/speed-insights/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { getAddress } from "viem";
import BackToTop from "@/components/back-to-top";
import Footer from "@/components/footer";
import Topbar, { TopbarSpacer } from "@/components/topbar";
import {
  lookupFullName,
  type ManagedNameDetails,
  readOpening,
  REGISTRY,
  tokenIdFor,
} from "@/lib/names/registry";
import { checkSpelling } from "@/lib/names/spelling";
import { useStaticPage } from "@/lib/static-page";
import { useHashScroll } from "@/lib/use-hash-scroll";
import { useLiveData } from "@/lib/use-live-data";
import { useNow } from "@/lib/use-now";
import PolygonMeshBackground from "@/PolygonMeshBackground";
import ClaimSection, { type ConnectedWallet } from "./ClaimSection";
import EthCheck from "./EthCheck";
import { cancelQueryWrite, type Kind, readQuery, writeQuery } from "./kind";
import Lifecycle from "./Lifecycle";
import NameEditorDialog, { type EditorTab } from "./NameEditorDialog";
import NamePlate from "./NamePlate";
import NamesFaq from "./NamesFaq";
import type { Opening } from "./opening";
import { useCustomRecords } from "./use-custom-records";
import { useNameLookup } from "./use-name-lookup";
import { useOwnedNames } from "./use-owned-names";
import WalletBar from "./WalletBar";

const initial = readQuery();
const fetchOpening = () => (REGISTRY ? readOpening() : Promise.resolve(null));

// A session edits the name it was opened for, even if Back or Forward then changes the page's name.
type EditorSession = { kind: "topLevel" | "subname"; fullName: string; tab: EditorTab };

/**
 * Loads an active name's details for the record editor when it edits a name other than the page's:
 * a subname opened from the wallet's owned-names bar, or a name the page left with Back or Forward.
 */
function useNameDetails(fullName: string | null) {
  const [request, setRequest] = useState<{
    fullName: string | null;
    id: number;
    minBlock?: bigint;
  }>({ fullName, id: 0 });
  const [result, setResult] = useState<{ id: number; details?: ManagedNameDetails | null } | null>(
    null,
  );
  const floors = useRef(new Map<string, bigint>());

  if (request.fullName !== fullName) {
    setRequest({
      fullName,
      id: request.id + 1,
      minBlock: fullName ? floors.current.get(fullName) : undefined,
    });
  }

  useEffect(() => {
    const { fullName: current, id, minBlock } = request;
    if (!current || !REGISTRY) return;
    let cancelled = false;
    void (async () => {
      try {
        const details = await lookupFullName(current, minBlock);
        if (!cancelled) setResult({ id, details });
      } catch (error) {
        console.warn(`Could not look up ${current}.`, error);
        if (!cancelled) setResult({ id });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [request]);

  const refresh = useCallback((after?: { fullName: string; block?: bigint }) => {
    if (after?.block !== undefined) {
      const prev = floors.current.get(after.fullName);
      if (prev === undefined || after.block > prev) floors.current.set(after.fullName, after.block);
    }
    setRequest((current) => {
      if (after && after.fullName !== current.fullName) return current;
      const target = current.fullName;
      return {
        fullName: target,
        id: current.id + 1,
        minBlock: target ? floors.current.get(target) : undefined,
      };
    });
  }, []);

  if (!fullName || !REGISTRY) {
    return { status: "loading" as const, details: null, refresh };
  }
  if (request.fullName !== fullName || result?.id !== request.id) {
    return { status: "loading" as const, details: null, refresh };
  }
  if (result.details === undefined || result.details === null) {
    return { status: "error" as const, details: null, refresh };
  }
  return { status: "ready" as const, details: result.details, refresh };
}

function StaticNamesPage() {
  const { t } = useTranslation();
  return (
    <div className="shell rl-page nm-page">
      <PolygonMeshBackground />
      <Topbar page="names" />
      <TopbarSpacer />
      <main className="shell-main">
        <div className="content-panel">
          <section className="nm-hero" aria-labelledby="nm-hero-title">
            <h1 id="nm-hero-title" className="section-title nm-hero-title">
              {t("names.meta.title")}
            </h1>
            <p className="nm-hero-lead">{t("names.meta.description")}</p>
            <p className="nm-hero-lead">{t("names.hero.staticLead")}</p>
            <a className="rl-link" href="#faq">
              {t("names.faq.title")}
            </a>
          </section>
          <section id="claim" className="rl-section" aria-labelledby="nm-static-claim-title">
            <p className="sr-only">{t("names.claim.eyebrow")}</p>
            <h2 id="nm-static-claim-title" className="rl-section-title">
              {t("names.claim.title")}
            </h2>
            <ol className="mt-5 grid gap-3 md:grid-cols-3">
              {[
                ["reserveTitle", "reserveBody"],
                ["claimTitle", "claimBody"],
                ["recordTitleCommunity", "recordLabelCommunity"],
              ].map(([heading, body]) => (
                <li key={heading} className="glass-card p-5">
                  <h3 className="nm-card-title">{t(`names.claim.${heading}`)}</h3>
                  <p className="nm-card-text">{t(`names.claim.${body}`)}</p>
                </li>
              ))}
            </ol>
          </section>
          <Lifecycle />
          <section className="rl-section" aria-labelledby="nm-eth-title">
            <div className="nm-eth glass-card">
              <div className="nm-eth-copy">
                <p className="nm-eth-badge">{t("names.eth.badge")}</p>
                <h2 id="nm-eth-title" className="nm-card-title nm-card-title-large">
                  {t("names.eth.title")}
                </h2>
                <p className="nm-card-text">{t("names.faq.items.launch.a.0")}</p>
                <p className="nm-card-text nm-eth-caveat">{t("names.eth.caveat")}</p>
              </div>
            </div>
          </section>
          <NamesFaq />
          <Footer />
        </div>
      </main>
    </div>
  );
}

export default function NamesApp() {
  return useStaticPage() ? <StaticNamesPage /> : <InteractiveNamesPage />;
}

function InteractiveNamesPage() {
  useHashScroll();
  const { t } = useTranslation();
  const [query, setQuery] = useState(initial.name);
  const [kind, setKind] = useState<Kind>(initial.kind);
  const [wallet, setWallet] = useState<ConnectedWallet | null>(null);
  const [editor, setEditor] = useState<EditorSession | null>(null);
  // Coarse on purpose: countdowns tick on their own (Ticking), so the page re-renders rarely.
  const nowMs = useNow(15_000);
  const {
    data: openingAt,
    status: openingStatus,
    retry: retryOpening,
  } = useLiveData<number | null>(null, fetchOpening, "the .bso registry");
  const opening: Opening =
    openingAt !== null
      ? { status: "known", at: openingAt }
      : openingStatus === "unavailable"
        ? { status: "failed" }
        : { status: "loading" };

  const spelling = checkSpelling(query);
  const label = spelling?.ok ? spelling.label : null;
  const { lookup, refresh } = useNameLookup(label);
  const { ownedNames, refreshOwnedNames } = useOwnedNames(wallet?.account ?? null);
  const isProfile = kind === "profile";

  const topLevelTaken =
    label !== null && lookup.status === "ready" && lookup.state.status === "taken"
      ? lookup.state
      : null;
  const pageFullName = topLevelTaken && label ? `${label}.bso` : null;
  const { customRecords, refreshCustomRecords } = useCustomRecords(pageFullName);
  // The editor shares the page's reads when it edits the page's name. A subname, or a name the page
  // left with Back or Forward, gets its own, so a save re-reads the name that was edited and the
  // page keeps showing its own.
  const editorOwnName =
    editor && editor.fullName !== (label ? `${label}.bso` : null) ? editor.fullName : null;
  const editorLookup = useNameDetails(editorOwnName);
  const { customRecords: editorOwnRecords, refreshCustomRecords: refreshEditorOwnRecords } =
    useCustomRecords(editorOwnName);

  const changeQuery = (value: string) => {
    setQuery(value);
    writeQuery(value.trim(), kind);
  };
  const changeKind = (value: Kind) => {
    setKind(value);
    writeQuery(query.trim(), value);
  };

  // Back and Forward restore an address with another name; show the name the address has.
  useEffect(() => {
    const onPopState = () => {
      cancelQueryWrite();
      const restored = readQuery();
      setQuery(restored.name);
      setKind(restored.kind);
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  // Follow the wallet when the visitor switches accounts in it.
  useEffect(() => {
    const provider = wallet?.option.provider;
    if (!provider) return;
    const onAccounts = (accounts: string[]) =>
      setWallet((current) =>
        current && accounts[0] ? { ...current, account: getAddress(accounts[0]) } : null,
      );
    provider.on("accountsChanged", onAccounts);
    return () => provider.removeListener("accountsChanged", onAccounts);
  }, [wallet?.option.provider]);

  const onChanged = (after?: { label: string; block: bigint }) => {
    refresh(after);
    if (after) {
      refreshCustomRecords({ fullName: `${after.label}.bso`, block: after.block });
      refreshOwnedNames({ tokenId: tokenIdFor(after.label), block: after.block });
    }
  };

  // Memoized so the dialog gets a new target only when the name's state changes: it keeps showing
  // the last one while a refresh is out.
  const editorTarget = useMemo<ManagedNameDetails | null>(() => {
    if (!editor) return null;
    if (editorOwnName) return editorLookup.details;
    if (!label || !topLevelTaken) return null;
    return {
      fullName: editor.fullName,
      tokenId: tokenIdFor(label),
      owner: topLevelTaken.owner,
      expiresAt: topLevelTaken.expiresAt,
      isSubname: false,
      record: topLevelTaken.record,
      resolvedAddress: topLevelTaken.resolvedAddress,
    };
  }, [editor, editorOwnName, editorLookup.details, label, topLevelTaken]);

  const editorTargetStatus: "ready" | "loading" | "error" = editorOwnName
    ? editorLookup.status
    : editorTarget
      ? "ready"
      : lookup.status === "error"
        ? "error"
        : "loading";

  const editTopLevel = (tab: EditorTab) => {
    if (label) setEditor({ kind: "topLevel", fullName: `${label}.bso`, tab });
  };

  // Each refresh re-reads only if it is reading `fullName`; the others keep the block as a floor.
  const handleEditorSaved = ({ fullName, block }: { fullName: string; block: bigint }) => {
    refreshCustomRecords({ fullName, block });
    refreshEditorOwnRecords({ fullName, block });
    editorLookup.refresh({ fullName, block });
    const savedLabel = fullName.replace(/\.bso$/, "");
    if (!savedLabel.includes(".")) refresh({ label: savedLabel, block });
  };

  return (
    <div className="shell rl-page nm-page">
      <PolygonMeshBackground />
      <Topbar page="names" />
      <TopbarSpacer />

      <main className="shell-main">
        <div className="content-panel">
          <section className="nm-hero" aria-labelledby="nm-hero-title">
            <h1 id="nm-hero-title" className="section-title nm-hero-title">
              {t(isProfile ? "names.hero.titleProfile" : "names.hero.titleCommunity")}
            </h1>
            <p className="nm-hero-lead">
              {t(isProfile ? "names.hero.leadProfile" : "names.hero.leadCommunity")}
            </p>
            <div
              className="rl-segmented nm-kind"
              role="group"
              aria-label={t("names.hero.kindLabel")}
            >
              {(["community", "profile"] as const).map((option) => (
                <button
                  key={option}
                  type="button"
                  className="rl-segmented-option"
                  aria-pressed={kind === option}
                  onClick={() => changeKind(option)}
                >
                  {t(option === "profile" ? "names.hero.kindProfile" : "names.hero.kindCommunity")}
                </button>
              ))}
            </div>
            {!REGISTRY && <p className="nm-opening">{t("names.hero.notDeployed")}</p>}
            <WalletBar
              wallet={wallet}
              onWallet={setWallet}
              onDisconnect={() => setWallet(null)}
              ownedNames={ownedNames}
              onRetryOwnedNames={() => refreshOwnedNames()}
              activeLabel={label}
              onPickTopLevel={(picked) => changeQuery(picked)}
              onPickSubname={(fullName) =>
                setEditor({ kind: "subname", fullName, tab: "bitsocial" })
              }
            />
            <NamePlate
              kind={kind}
              query={query}
              onQuery={changeQuery}
              spelling={spelling}
              lookup={lookup}
              onRetry={() => refresh()}
              account={wallet?.account ?? null}
              opening={opening}
              onRetryOpening={retryOpening}
              nowMs={nowMs}
              onEdit={() => editTopLevel("bitsocial")}
            />
          </section>

          <section className="rl-section">
            <ClaimSection
              kind={kind}
              label={label}
              length={spelling?.ok ? spelling.length : 0}
              nameState={lookup.status === "ready" ? lookup.state : null}
              opening={opening}
              nowMs={nowMs}
              wallet={wallet}
              onWallet={setWallet}
              onChanged={onChanged}
              customRecords={customRecords}
              onRetryCustomRecords={() => refreshCustomRecords()}
              onEdit={editTopLevel}
              onSubdomainCreated={(fullName, block) => {
                refreshOwnedNames({ tokenId: tokenIdFor(fullName), block });
                handleEditorSaved({ fullName, block });
              }}
              onEditSubdomain={(fullName) =>
                setEditor({ kind: "subname", fullName, tab: "bitsocial" })
              }
            />
          </section>

          <Lifecycle />

          <div className="rl-section">
            <EthCheck
              opened={opening.status === "known" ? nowMs / 1000 >= opening.at : null}
              onPick={(value) => {
                changeQuery(value);
                document.getElementById("nm-plate-input")?.focus();
              }}
            />
          </div>

          <NamesFaq />

          <Footer />
        </div>
      </main>

      <NameEditorDialog
        open={editor !== null}
        onOpenChange={(open) => {
          if (!open) setEditor(null);
        }}
        displayName={editor?.fullName ?? ""}
        target={editorTarget}
        targetStatus={editorTargetStatus}
        onRetryTarget={editorOwnName ? () => editorLookup.refresh() : () => refresh()}
        initialTab={editor?.tab ?? "bitsocial"}
        kind={kind}
        onKindChange={changeKind}
        wallet={wallet}
        onWallet={setWallet}
        customRecords={editorOwnName ? editorOwnRecords : customRecords}
        onRetryCustomRecords={() =>
          editorOwnName ? refreshEditorOwnRecords() : refreshCustomRecords()
        }
        onSaved={handleEditorSaved}
      />

      <BackToTop />
      <SpeedInsights />
    </div>
  );
}
