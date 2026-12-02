import { useCallback, useEffect, useRef, useState } from "react";
import { readCustomTextRecords, REGISTRY, type TextRecordEntry } from "@/lib/names/registry";

export type CustomRecordsState =
  | { status: "idle"; records: TextRecordEntry[] }
  | { status: "loading"; records: TextRecordEntry[] }
  | { status: "error"; records: TextRecordEntry[] }
  | { status: "ready"; records: TextRecordEntry[] };

const EMPTY: TextRecordEntry[] = [];

/**
 * Loads non-`bitsocial` text records for an active `.bso` name from `TextChanged` logs + live
 * `text()` reads. Never blocks the primary `bitsocial` record read.
 */
export function useCustomRecords(fullName: string | null) {
  const [request, setRequest] = useState<{
    fullName: string | null;
    id: number;
    minBlock?: bigint;
  }>({ fullName, id: 0 });
  const [result, setResult] = useState<{ id: number; records?: TextRecordEntry[] } | null>(null);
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
    const controller = new AbortController();
    readCustomTextRecords(current, { minBlock, signal: controller.signal }).then(
      (records) => {
        if (!controller.signal.aborted) setResult({ id, records });
      },
      (error: unknown) => {
        if (controller.signal.aborted) return;
        console.warn(`Could not read custom text records for ${current}.`, error);
        setResult({ id });
      },
    );
    return () => controller.abort();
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

  let state: CustomRecordsState;
  if (!fullName || !REGISTRY) state = { status: "idle", records: EMPTY };
  else if (request.fullName !== fullName || result?.id !== request.id)
    state = { status: "loading", records: EMPTY };
  else if (!result.records) state = { status: "error", records: EMPTY };
  else state = { status: "ready", records: result.records };

  return { customRecords: state, refreshCustomRecords: refresh };
}
