import { useCallback, useEffect, useRef, useState } from "react";
import type { Address } from "viem";
import { type OwnedName, readOwnedNames, REGISTRY } from "@/lib/names/registry";

export type OwnedNamesState =
  | { status: "idle"; names: OwnedName[] }
  | { status: "loading"; names: OwnedName[] }
  | { status: "error"; names: OwnedName[] }
  | { status: "ready"; names: OwnedName[] };

const EMPTY: OwnedName[] = [];

/** Lists the `.bso` names currently held by the connected wallet account. */
export function useOwnedNames(account: Address | null) {
  const [request, setRequest] = useState<{ account: Address | null; id: number }>({
    account,
    id: 0,
  });
  const [result, setResult] = useState<{ id: number; names?: OwnedName[] } | null>(null);
  // Tokens this tab registered or changed: Blockscout can list a fresh registration only once it
  // indexes it, so these are checked on chain alongside its list, at or after the newest block one
  // of their transactions was mined in.
  const recentTokens = useRef(new Set<bigint>());
  const floor = useRef<bigint | undefined>(undefined);

  if (request.account !== account) {
    setRequest({ account, id: request.id + 1 });
  }

  useEffect(() => {
    const { account: current, id } = request;
    if (!current || !REGISTRY) return;
    const controller = new AbortController();
    readOwnedNames(current, {
      signal: controller.signal,
      alsoCheck: [...recentTokens.current],
      minBlock: floor.current,
    }).then(
      (names) => {
        if (!controller.signal.aborted) setResult({ id, names });
      },
      (error: unknown) => {
        if (controller.signal.aborted) return;
        console.warn("Could not read names held by this wallet.", error);
        setResult({ id });
      },
    );
    return () => controller.abort();
  }, [request]);

  const refresh = useCallback((changed?: { tokenId: bigint; block: bigint }) => {
    if (changed) {
      recentTokens.current.add(changed.tokenId);
      if (floor.current === undefined || changed.block > floor.current) {
        floor.current = changed.block;
      }
    }
    setRequest((current) => ({ ...current, id: current.id + 1 }));
  }, []);

  let state: OwnedNamesState;
  if (!account || !REGISTRY) state = { status: "idle", names: EMPTY };
  else if (request.account !== account || result?.id !== request.id)
    state = { status: "loading", names: EMPTY };
  else if (!result.names) state = { status: "error", names: EMPTY };
  else state = { status: "ready", names: result.names };

  return { ownedNames: state, refreshOwnedNames: refresh };
}
