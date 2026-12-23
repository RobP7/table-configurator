// Knot & Grain Dining price list (retail prices only - no costs or margins live in the site).
//
//   consumer price = top + legs, plus the table's adjustment, rounded UP to the next price ending in 45 or 95.
//   The smallest size of each table keeps the price already shown on the website while it has its
//   standard leg, and each larger size is at least £50 above the one below it. Any other leg is priced
//   by the plain formula.
//
import { FLOWYLINE_PRICES } from "./flowyline";

// A leg with no price in the list adds nothing: it is priced like the table's standard leg.

export interface PriceRow {
  /** Table length (cm; diameter for the round Mynd). */
  length: number;
  /** Top retail price (£). */
  top: number;
  /** Retail price (£) of the table's standard leg at this size. */
  leg: number;
}

interface RangePricing {
  /** Applied to the whole price (top + legs) for every size except the smallest. */
  adjustment: number;
  /** Price (£) currently on the website for the smallest size. */
  fromPrice: number;
  rows: PriceRow[];
}

export const RANGE_PRICING: Record<string, RangePricing> = {
  "the-haughmond": {
    adjustment: 0,
    fromPrice: 2499,
    rows: [
      { length: 160, top: 1072.76, leg: 1468 },
      { length: 180, top: 1115.76, leg: 1468 },
      { length: 200, top: 1158.76, leg: 1468 },
      { length: 220, top: 1201.76, leg: 1468 },
      { length: 240, top: 1244.76, leg: 1468 },
      { length: 260, top: 1287.76, leg: 1468 },
      { length: 280, top: 1330.76, leg: 1468 },
      { length: 300, top: 1373.76, leg: 1468 },
    ],
  },
  "the-ragleth": {
    adjustment: 0,
    fromPrice: 2895,
    rows: [
      { length: 160, top: 1543.36, leg: 1352 },
      { length: 180, top: 1716.81, leg: 1352 },
      { length: 200, top: 1890.27, leg: 1352 },
      { length: 220, top: 2063.72, leg: 1352 },
      { length: 240, top: 2247.79, leg: 1352 },
      { length: 260, top: 2431.86, leg: 1580 },
      { length: 280, top: 2608.85, leg: 1580 },
      { length: 300, top: 2792.92, leg: 1580 },
    ],
  },
  "the-caradoc": {
    adjustment: 0.125,
    fromPrice: 1695,
    rows: [
      { length: 160, top: 743.36, leg: 724 },
      { length: 180, top: 913.27, leg: 724 },
      { length: 200, top: 1097.35, leg: 772 },
      { length: 220, top: 1189.38, leg: 772 },
      { length: 240, top: 1292.04, leg: 772 },
      { length: 260, top: 1387.61, leg: 848 },
      { length: 280, top: 1483.19, leg: 848 },
    ],
  },
  "the-wrekin": {
    adjustment: 0.125,
    fromPrice: 1645,
    rows: [
      { length: 160, top: 707.96, leg: 724 },
      { length: 180, top: 867.26, leg: 724 },
      { length: 200, top: 1047.79, leg: 724 },
      { length: 220, top: 1136.28, leg: 724 },
      { length: 240, top: 1224.78, leg: 724 },
      { length: 260, top: 1320.35, leg: 724 },
      { length: 280, top: 1408.85, leg: 724 },
      { length: 300, top: 1500.88, leg: 724 },
    ],
  },
  "the-lawley": {
    adjustment: 0,
    fromPrice: 1585,
    rows: [
      { length: 160, top: 861.29, leg: 724 },
      { length: 180, top: 1090.07, leg: 724 },
      { length: 200, top: 1345.76, leg: 724 },
      { length: 220, top: 1480.34, leg: 724 },
      { length: 240, top: 1614.16, leg: 724 },
      { length: 260, top: 1924.44, leg: 724 },
      { length: 280, top: 2261.95, leg: 724 },
    ],
  },
  "the-shire": {
    adjustment: 0,
    fromPrice: 2295, // no website price yet: the price-list formula for the smallest size
    rows: [
      // 160 / 180 are not in the supplier list: marked up so 160 / 180 / 200 sit £100 apart (£2,295 / £2,395 / £2,495)
      { length: 160, top: 1130, leg: 1160 },
      { length: 180, top: 1230, leg: 1160 },
      { length: 200, top: 1306.19, leg: 1160 },
      { length: 220, top: 1433.63, leg: 1160 },
      { length: 240, top: 1553.98, leg: 1160 },
      { length: 260, top: 1823.01, leg: 848 },
      { length: 280, top: 1961.06, leg: 848 },
      { length: 300, top: 2074.34, leg: 848 },
    ],
  },
  "the-mynd": {
    adjustment: -0.05,
    fromPrice: 1745,
    rows: [
      { length: 100, top: 722.12, leg: 1100 },
      { length: 110, top: 789.38, leg: 1100 },
      { length: 120, top: 856.64, leg: 1100 },
      { length: 130, top: 923.9, leg: 1100 },
      { length: 140, top: 991.16, leg: 1100 },
      { length: 150, top: 1058.42, leg: 1100 },
      { length: 160, top: 1125.68, leg: 1100 },
    ],
  },
};

// Retail price (£) of each catalogue leg that is in the price list. Some depend on the table length
// (the supplier sizes the frame to the top). Legs not listed here fall back to the table's standard leg.
const LEG_PRICES: Record<string, (lengthCm: number) => number> = {
  "haughmond-trestle": () => 1468, // Woodline Regular Klos (pedestal)
  "bold-spider-steel": () => 724, // Ironline Rex Regular (the Wrekin's base)
  "light-spider-slim-steel": () => 724, // Ironline Rex Fantasy (the Lawley's base)
  "shire-barrel": () => 1160, // Ironline Barrel Open (1000 x 550 base)
  "mynd-pedestal": () => 1100, // Ironline Barrel Hourglass
  // Ironline Bigfoot X: 1400-1800 tops, 2000-2400 tops, then the Double X for 2600+
  "bold-center-double-x": (l) => (l <= 180 ? 724 : l <= 240 ? 772 : 848),
  // Woodline Rex Fineline: 2000-2400 tops, 2600-3000 tops (both the 140 and 180 frames follow the top)
  "light-spider-oak-140": (l) => (l <= 240 ? 1352 : 1580),
  "light-spider-oak-180": (l) => (l <= 240 ? 1352 : 1580),
  // Catalogue legs - retail (RRP) prices from the supplier price list ("per set of 2" = one table's pair of frames)
  "ul-u": () => 564, // Ironline Exclusiveline U
  "ul-trapez": () => 564, // Ironline Exclusiveline Trapeze
  "ul-x": () => 564, // Ironline Exclusiveline X
  "ul-spider-long": () => 1088, // Ironline Exclusiveline Rex Long
  "ul-3d-spider-long": () => 724, // Ironline Rex Long Fantasy (tops up to 2400)
  "ul-3d-x": () => 1000, // Ironline Massiv X (8mm solid) - assumed match
  "ul-3d-butterfly": () => 528, // Ironline Butterfly Fantasy
  "ul-3d-quattro": () => 656, // Ironline Massiv V (6mm solid) - assumed match
  "light-x-steel": () => 312, // Ironline Fineline X
  "light-u-steel": () => 312, // Ironline Fineline U
  "light-a-steel": () => 312, // Ironline Fineline A
  "light-trapez-steel": () => 376, // Ironline Fineline Trapeze
  "light-quattro": () => 492, // Ironline A-Fantasy (large) - assumed match
  "light-spider-steel": (l) => (l <= 240 ? 724 : 848), // Ironline Rex Fineline 1400 / 1800
  // Ironline Rex Long Roundline, sized to the top: up to 1800 / 2000 / 2400 / 2600 / 3000
  "light-spider-round-bar-steel": (l) => (l <= 180 ? 716 : l <= 200 ? 740 : l <= 240 ? 764 : l <= 260 ? 816 : 892),
  "bold-x-steel": () => 376, // Ironline Regular X
  "bold-center-x": (l) => (l <= 180 ? 724 : 772), // Ironline Bigfoot X (foot 780 for tops to 1800, 980 for 2000-2400)
  "haughmond-metal-u": () => 376, // Ironline Regular U - assumed match
  "light-x-oak": () => 712, // Woodline Fineline X
  "light-u-oak": () => 712, // Woodline Fineline U
  "light-a-oak": () => 712, // Woodline Fineline A
  "light-trapez-oak": () => 1040, // Woodline Fineline Trapeze
  "bold-x-oak": () => 1008, // Woodline Regular X
  "bold-a-oak": () => 944, // Woodline Regular A
  "bold-h-oak": () => 860, // Woodline Regular H
  // Round-table legs
  "light-spider-compact-steel": () => 640, // Ironline Rex Fineline 900
  "light-spider-slim-oak-compact": () => 1100, // Woodline Rex Modern Style 900x900
  "bold-center-post": () => 824, // Ironline Herkules Square 760
  // Flowyline bases: trade price + 60%, stepping up with the table (see flowyline.ts)
  ...FLOWYLINE_PRICES,
  // PLACEHOLDERS - the photo-based steel bases below have no supplier price yet (to be supplied by the shop). Replace before going live.
  "offset-spider": () => 800,
  "spider-flow": () => 900,
  "round-flow": () => 700,
};

/** Round up to the next price ending in 45 or 95. */
export function roundUpTo4595(v: number): number {
  const x = v - 1e-9;
  const base = Math.floor(x / 100) * 100;
  for (const c of [base + 45, base + 95, base + 145]) if (c >= x) return c;
  return base + 145;
}

const formula = (top: number, leg: number, adjustment: number) => roundUpTo4595((top + leg) * (1 + adjustment));

// Standard-leg prices: the smallest size is the website price; every larger size is the formula,
// but never less than £50 above the size below it (as in the price list).
const standardPrices: Record<string, number[]> = {};
for (const [id, range] of Object.entries(RANGE_PRICING)) {
  const prices: number[] = [];
  range.rows.forEach((row, i) => {
    prices.push(i === 0 ? range.fromPrice : Math.max(formula(row.top, row.leg, range.adjustment), prices[i - 1] + 50));
  });
  standardPrices[id] = prices;
}

/** Table price (top + legs) for a range at a size with a given leg, or null when the range isn't in the price list. */
export function tablePrice(rangeId: string | null, lengthCm: number, legId: string | null): number | null {
  const range = rangeId ? RANGE_PRICING[rangeId] : undefined;
  const i = range ? range.rows.findIndex((r) => r.length === lengthCm) : -1;
  if (!range || !rangeId || i < 0) return null;
  const row = range.rows[i];
  const leg = (legId ? LEG_PRICES[legId]?.(lengthCm) : undefined) ?? row.leg;
  return leg === row.leg ? standardPrices[rangeId][i] : formula(row.top, leg, range.adjustment);
}
