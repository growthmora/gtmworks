'use client';
import { Suspense, useEffect, useRef } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';

// Each page followed inside the app marks the install used (#2889, ADR 0020), so an automatic update waits for a quiet
// hour. The first page of a load needs nothing: the browser's own navigation reached the middleware, which marked it. A
// page that only reads on a timer never moves, so an open tab left alone is not use.
function Mark() {
  const page = `${usePathname()}?${useSearchParams().toString()}`;
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    void fetch('/api/install-use', { method: 'POST', keepalive: true }).catch(() => {});
  }, [page]);
  return null;
}
export function InstallUse() {
  return <Suspense fallback={null}><Mark /></Suspense>;
}
