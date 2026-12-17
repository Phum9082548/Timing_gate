"use client";

import { useEffect, useState } from "react";

export interface PublicOriginInfo {
  origin: string;
  isLan: boolean;
  lanIp: string | null;
}

export function usePublicOrigin(): PublicOriginInfo {
  const [info, setInfo] = useState<PublicOriginInfo>({
    origin: "",
    isLan: false,
    lanIp: null,
  });

  useEffect(() => {
    const { protocol, hostname, port, origin } = window.location;
    const isLocalHost = hostname === "localhost" || hostname === "127.0.0.1";
    if (!isLocalHost) {
      setInfo({ origin, isLan: false, lanIp: null });
      return;
    }

    let active = true;
    setInfo({ origin, isLan: true, lanIp: null });

    fetch("/api/network")
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { lanIp?: string | null } | null) => {
        if (!active || !data?.lanIp) return;
        const portSuffix = port ? `:${port}` : "";
        setInfo({
          origin: `${protocol}//${data.lanIp}${portSuffix}`,
          isLan: true,
          lanIp: data.lanIp,
        });
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, []);

  return info;
}
