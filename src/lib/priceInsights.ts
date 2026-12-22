import type { PriceHistoryEntry } from '../types';
import { makeItemKey } from './units';

export interface PriceJumpAlert {
  groupKey: string;
  itemName: string;
  category: string;
  baseUnit: string;
  previousPrice: number;
  latestPrice: number;
  deltaAmount: number;
  deltaPercent: number;
  latestShop: string;
  previousDate: string;
  latestDate: string;
}

export interface CheapestShopDeal {
  groupKey: string;
  itemName: string;
  category: string;
  baseUnit: string;
  cheapestShop: string;
  cheapestAvg: number;
  highestShop: string;
  highestAvg: number;
  savingsPerUnit: number;
  savingsPercent: number;
  shopCount: number;
}

export interface BestKnownPrice {
  shopName: string;
  pricePerBaseUnit: number;
  baseUnit: string;
}

export interface PriceInsightsSummary {
  priceJumps: PriceJumpAlert[];
  cheapestDeals: CheapestShopDeal[];
  bestByItemKey: Map<string, BestKnownPrice>;
  jumpGroupKeys: Set<string>;
  multiShopDealKeys: Set<string>;
}

/**
 * Analyzes normalized price history (grouped strictly by itemKey + baseUnit so
 * incompatible units are never mixed) to surface price jumps and cheapest shops.
 */
export function computePriceInsights(entries: PriceHistoryEntry[]): PriceInsightsSummary {
  const byGroup = new Map<string, PriceHistoryEntry[]>();
  const bestByItemKey = new Map<string, BestKnownPrice>();

  for (const e of entries) {
    if (!e || e.pricePerBaseUnit <= 0) continue;
    const key = `${e.itemKey}__${e.baseUnit}`;
    if (!byGroup.has(key)) byGroup.set(key, []);
    byGroup.get(key)!.push(e);

    const normalizedKey = makeItemKey(e.itemName || e.itemKey);
    const existingBest = bestByItemKey.get(normalizedKey);
    if (!existingBest || e.pricePerBaseUnit < existingBest.pricePerBaseUnit) {
      bestByItemKey.set(normalizedKey, {
        shopName: (e.shopName || '').trim() || 'Past trip',
        pricePerBaseUnit: e.pricePerBaseUnit,
        baseUnit: e.baseUnit,
      });
    }
  }

  const priceJumps: PriceJumpAlert[] = [];
  const cheapestDeals: CheapestShopDeal[] = [];
  const jumpGroupKeys = new Set<string>();
  const multiShopDealKeys = new Set<string>();

  byGroup.forEach((groupEntries, groupKey) => {
    const sorted = [...groupEntries].sort((a, b) =>
      b.purchasedDate.localeCompare(a.purchasedDate) || (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0),
    );
    const latest = sorted[0];

    if (sorted.length >= 2) {
      const prev = sorted[1];
      const deltaAmount = Number((latest.pricePerBaseUnit - prev.pricePerBaseUnit).toFixed(2));
      const deltaPercent =
        prev.pricePerBaseUnit > 0
          ? Number((((latest.pricePerBaseUnit - prev.pricePerBaseUnit) / prev.pricePerBaseUnit) * 100).toFixed(1))
          : 0;

      if (deltaPercent >= 8 && deltaAmount >= 2) {
        jumpGroupKeys.add(groupKey);
        priceJumps.push({
          groupKey,
          itemName: latest.itemName,
          category: latest.category,
          baseUnit: latest.baseUnit,
          previousPrice: prev.pricePerBaseUnit,
          latestPrice: latest.pricePerBaseUnit,
          deltaAmount,
          deltaPercent,
          latestShop: (latest.shopName || '').trim() || 'Store',
          previousDate: prev.purchasedDate,
          latestDate: latest.purchasedDate,
        });
      }
    }

    const byShop = new Map<string, number[]>();
    for (const e of sorted) {
      const shop = (e.shopName || '').trim();
      if (!shop) continue;
      if (!byShop.has(shop)) byShop.set(shop, []);
      byShop.get(shop)!.push(e.pricePerBaseUnit);
    }

    if (byShop.size >= 2) {
      const ranked = Array.from(byShop.entries())
        .map(([shop, vals]) => ({
          shop,
          avg: Number((vals.reduce((s, v) => s + v, 0) / vals.length).toFixed(2)),
        }))
        .sort((a, b) => a.avg - b.avg);

      const best = ranked[0];
      const worst = ranked[ranked.length - 1];
      const savingsPerUnit = Number((worst.avg - best.avg).toFixed(2));
      const savingsPercent =
        worst.avg > 0 ? Number(((savingsPerUnit / worst.avg) * 100).toFixed(1)) : 0;

      if (savingsPerUnit >= 1 && savingsPercent >= 3) {
        multiShopDealKeys.add(groupKey);
        cheapestDeals.push({
          groupKey,
          itemName: latest.itemName,
          category: latest.category,
          baseUnit: latest.baseUnit,
          cheapestShop: best.shop,
          cheapestAvg: best.avg,
          highestShop: worst.shop,
          highestAvg: worst.avg,
          savingsPerUnit,
          savingsPercent,
          shopCount: ranked.length,
        });
      }
    }
  });

  priceJumps.sort((a, b) => b.deltaPercent - a.deltaPercent || b.deltaAmount - a.deltaAmount);
  cheapestDeals.sort((a, b) => b.savingsPercent - a.savingsPercent || b.savingsPerUnit - a.savingsPerUnit);

  return {
    priceJumps,
    cheapestDeals,
    bestByItemKey,
    jumpGroupKeys,
    multiShopDealKeys,
  };
}
