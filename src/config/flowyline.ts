// Flowyline bases (Atomic dining legs, table bases only - no bench, coffee, console, side or bar legs).
//
// Prices: the supplier's trade price for 1-4 units (ex VAT) plus a 60% mark-up, rounded to the pound.
// The configurator then adds the table's own adjustment and rounds the total up to end in 45 or 95
// (see pricing.ts). Stainless-steel gold / silver versions are left out (minimum order 5).
//
// Sizes: a base with several sizes (A, B, C...) steps up with the table, split into equal bands across the
// range: 160-300cm for rectangular / oval tops, Ø100-160cm for round tops. A single-size base covers everything.
//
// Keep api/create-draft-order.ts in step with this file (it has to be self-contained).
import type { LegStyleOption } from "./options";

export const FLOWYLINE_MARKUP = 1.6;

type Size = [letter: string, tradePrice: number, dimensionsMm: string];
interface Base {
  id: string;
  label: string;
  /** Priced per pair: two end frames make one table. */
  pair?: boolean;
  /** For round tops only. */
  round?: boolean;
  sizes: Size[];
}

/** Ramo is held back until its 3D model matches the supplier spec (kept here so it can go straight back in). */
export const RAMO_HELD_BACK: Base = { id: "ramo", label: "Ramo", pair: true, sizes: [["A", 812, "457x152x716"], ["B", 985, "572x229x716"]] };

export const FLOWYLINE_BASES: Base[] = [
  { id: "akro", label: "Akro", pair: true, sizes: [["B", 578, "698x76x724"]] },
  { id: "cleo", label: "Cleo", pair: true, sizes: [["A", 303, "196x69x724"], ["B", 366, "330x69x711"], ["C", 408, "551x76x711"]] },
  { id: "curva", label: "Curva", pair: true, sizes: [["A", 352, "406x112x711"], ["B", 388, "508x112x716"], ["C", 406, "648x66x716"]] },
  { id: "dentro", label: "Dentro", sizes: [["A", 1745, "800x569x724"], ["B", 2217, "1118x559x711"]] },
  { id: "haru", label: "Haru", pair: true, sizes: [["A", 465, "584x112x716"]] },
  { id: "hoshi", label: "Hoshi", sizes: [["A", 1132, "711x406x711"], ["B", 1687, "1270x546x711"]] },
  { id: "kruna", label: "Kruna", sizes: [["A", 1404, "701x500x711"], ["B", 1745, "899x500x711"], ["C", 2194, "1151x500x711"]] },
  { id: "lithe", label: "Lithe", sizes: [["A", 1073, "660x457x711"], ["B", 1262, "889x457x711"]] },
  { id: "namu", label: "Namu", sizes: [["A", 1030, "800x498x724"], ["B", 1328, "914x508x711"], ["C", 1361, "1270x508x711"]] },
  { id: "norah", label: "Norah", pair: true, sizes: [["A", 519, "630x102x711"]] },
  { id: "nura", label: "Nura", pair: true, sizes: [["A", 366, "551x102x711"]] },
  { id: "odila", label: "Odila", sizes: [["A", 1687, "1001x602x711"]] },
  { id: "onda", label: "Onda", sizes: [["A", 1217, "701x508x721"]] },
  { id: "radix", label: "Radix", pair: true, sizes: [["A", 599, "582x119x721"]] },
  { id: "summa", label: "Summa", sizes: [["A", 946, "914x508x711"]] },
  { id: "tulipe", label: "Tulipe", sizes: [["A", 1150, "610x406x711"], ["B", 1027, "711x508x724"], ["C", 1119, "813x406x711"], ["D", 1186, "965x559x711"], ["E", 2194, "1270x635x724"]] },
  { id: "uilani", label: "Uilani", sizes: [["A", 1687, "1001x602x716"]] },
  { id: "uzar", label: "Uzar", pair: true, sizes: [["A", 468, "551x244x711"]] },
  { id: "wineglass", label: "Wineglass", pair: true, sizes: [["B", 338, "572x102x719"], ["C", 364, "698x61x719"]] },
  { id: "wishbone", label: "Wishbone", pair: true, sizes: [["C", 351, "711x61x719"]] },
  { id: "xavier", label: "Xavier", pair: true, sizes: [["A", 570, "610x127x711"]] },
  { id: "xeni", label: "Xeni", pair: true, sizes: [["A", 393, "681x94x716"]] },
  { id: "xerxes", label: "Xerxes", sizes: [["A", 2335, "1016x508x724"], ["B", 2866, "1778x686x724"]] },
  { id: "round-eve", label: "Round Eve", round: true, sizes: [["A", 590, "315x330x724"]] },
  { id: "round-facis", label: "Round Facis", round: true, sizes: [["A", 550, "483x483x724"]] },
  { id: "round-filar", label: "Round Filar", round: true, sizes: [["A", 894, "655x655x711"], ["C", 1163, "749x747x711"]] },
  { id: "round-lithe", label: "Round Lithe", round: true, sizes: [["A", 654, "414x406x724"], ["B", 748, "551x541x724"], ["C", 1274, "635x625x711"], ["D", 1510, "775x762x724"]] },
  { id: "round-namu", label: "Round Namu", round: true, sizes: [["A", 1321, "516x490x711"]] },
  { id: "round-namu-3", label: "Round Namu 3", round: true, sizes: [["A", 627, "457x409x711"]] },
  { id: "round-tulipe", label: "Round Tulipe", round: true, sizes: [["A", 566, "305x305x711"], ["B", 653, "356x356x711"], ["C", 842, "406x406x711"], ["D", 899, "508x508x711"], ["E", 971, "584x584x711"]] },
  { id: "round-wishbone", label: "Round Wishbone", round: true, sizes: [["A", 409, "559x559x711"], ["B", 312, "688x594x711"], ["C", 434, "762x762x711"], ["D", 558, "965x965x711"], ["E", 627, "1168x1168x711"]] },
];

export const flowylineId = (b: Base) => `flowyline-${b.id}`;

/** Which size (index) a table length (diameter for round tops) uses: equal bands across the range. */
export function flowylineSizeIndex(base: Base, lengthCm: number): number {
  const n = base.sizes.length;
  const [lo, span] = base.round ? [100, 70] : [160, 160];
  return Math.min(n - 1, Math.max(0, Math.floor(((lengthCm - lo) / span) * n)));
}

/** Retail price (£) of a base for a table of this length. */
export function flowylineLegPrice(base: Base, lengthCm: number): number {
  return Math.round(base.sizes[flowylineSizeIndex(base, lengthCm)][1] * FLOWYLINE_MARKUP);
}

export const FLOWYLINE_PRICES: Record<string, (lengthCm: number) => number> = Object.fromEntries(
  FLOWYLINE_BASES.map((b) => [flowylineId(b), (l: number) => flowylineLegPrice(b, l)])
);

export const FLOWYLINE_LEGS: LegStyleOption[] = FLOWYLINE_BASES.map((b) => ({
  id: flowylineId(b),
  label: b.label,
  collection: "flowyline",
  description: b.pair ? "Flowyline pair of steel end frames" : "Flowyline steel base",
  material: "steel",
  renderStyle: b.pair ? "uframe" : "pedestal",
  // end-frame pairs only suit rectangular tops; single pedestals also suit ovals
  compatibleShapes: b.round ? ["round"] : b.pair ? ["rectangular"] : ["rectangular", "oval"],
  compatibleFinishes: ["steel-black"],
  priceModifier: 0,
  image: `/legs/flowyline/${b.id}.jpg`,
}));
