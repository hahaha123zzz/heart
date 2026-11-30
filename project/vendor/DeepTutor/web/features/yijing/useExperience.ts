"use client";
import { useCallback, useEffect, useState } from "react";
import { EXPERIENCE_EVENT } from "./api";

export function useExperience<T>(fetcher: () => Promise<T>) {
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState<{fetcher:()=>Promise<T>;revision:number;data:T|null;error:string}|null>(null);
  const retry = useCallback(() => setRevision(value => value+1), []);
  useEffect(() => {
    let active = true;
    fetcher().then(data => { if (active) setResult({fetcher,revision,data,error:""}); }).catch(err => { if (active) setResult({fetcher,revision,data:null,error:err instanceof Error ? err.message : "读取失败"}); });
    return () => { active = false; };
  }, [fetcher, revision]);
  useEffect(() => {
    window.addEventListener(EXPERIENCE_EVENT, retry);
    return () => window.removeEventListener(EXPERIENCE_EVENT, retry);
  }, [retry]);
  const current = result?.fetcher === fetcher && result.revision === revision ? result : null;
  return { data: current?.data ?? null, error: current?.error ?? "", loading: !current, retry };
}
