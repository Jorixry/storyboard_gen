"use client";

import { useEffect, useMemo } from "react";

/** Displays in-memory PNG bytes through a revocable object URL. */
export function AssetImage({
  bytes,
  alt,
  className,
  testId,
}: {
  bytes: Uint8Array;
  alt: string;
  className?: string;
  testId?: string;
}) {
  const url = useMemo(
    () => URL.createObjectURL(new Blob([bytes as BlobPart], { type: "image/png" })),
    [bytes],
  );
  useEffect(() => () => URL.revokeObjectURL(url), [url]);
  // eslint-disable-next-line @next/next/no-img-element -- local blob URL, not an optimizable asset
  return <img src={url} alt={alt} className={className} data-testid={testId} />;
}
