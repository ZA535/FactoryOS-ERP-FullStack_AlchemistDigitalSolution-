import { useEffect, useState } from 'react';
import { api } from './api';
import type { Department, Line, Product } from './types';

interface OrgData {
  departments: Department[];
  lines: Line[];
  products: Product[];
}

const EMPTY: OrgData = { departments: [], lines: [], products: [] };
let cache: OrgData | null = null;
let inflight: Promise<OrgData> | null = null;

function loadOrg(): Promise<OrgData> {
  if (!inflight) {
    inflight = Promise.all([
      api<{ items: Department[] }>('/api/org/departments'),
      api<{ items: Line[] }>('/api/org/lines'),
      api<{ items: Product[] }>('/api/org/products'),
    ])
      .then(([d, l, p]) => (cache = { departments: d.items, lines: l.items, products: p.items }))
      .catch((err) => {
        inflight = null;
        throw err;
      });
  }
  return inflight;
}

/** Master data (departments, lines, products) shared by forms and filters. */
export function useOrg(): OrgData {
  const [data, setData] = useState<OrgData | null>(cache);
  useEffect(() => {
    if (cache) return;
    let live = true;
    loadOrg()
      .then((d) => live && setData(d))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);
  return data ?? EMPTY;
}

export function invalidateOrg() {
  cache = null;
  inflight = null;
}
