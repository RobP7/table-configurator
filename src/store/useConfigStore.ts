import { create } from "zustand";
import { tablePrice } from "../config/pricing";
import {
  LEG_FINISHES,
  LEG_STYLES,
  legAvailable,
  SHAPES,
  SIZES,
  TOP_COLORS,
  TOP_RANGES,
  type LegStyleOption,
  type ShapeId,
  type SizeOption,
  type TopColorOption,
  type TopRangeOption,
} from "../config/options";

const RAGLETH_SPIDERS = ["light-spider-oak-140", "light-spider-oak-180"];

function firstForShape<T extends { shapeId: ShapeId }>(list: T[], shapeId: ShapeId): T | undefined {
  return list.find((item) => item.shapeId === shapeId);
}

// Sizes/legs can be scoped to specific ranges (compatibleRanges) now that a
// shape can have more than one range. A null range (shape with no product
// yet) only matches entries that aren't range-scoped.
function sizeFits(size: SizeOption, shapeId: ShapeId, rangeId: string | null): boolean {
  if (size.shapeId !== shapeId) return false;
  if (size.compatibleRanges && (!rangeId || !size.compatibleRanges.includes(rangeId))) return false;
  return true;
}

function firstFittingSize(shapeId: ShapeId, rangeId: string | null): SizeOption {
  return (
    SIZES.find((s) => sizeFits(s, shapeId, rangeId)) ?? SIZES.find((s) => s.shapeId === shapeId)!
  );
}

function legFits(
  leg: LegStyleOption,
  shapeId: ShapeId,
  sizeId: string,
  rangeId: string | null
): boolean {
  const size = SIZES.find((s) => s.id === sizeId);
  return !!size && legAvailable(leg, shapeId, size, rangeId);
}

function firstFittingLeg(
  shapeId: ShapeId,
  sizeId: string,
  rangeId: string | null
): LegStyleOption | undefined {
  const defaultId = TOP_RANGES.find((r) => r.id === rangeId)?.defaultLegId;
  const preferred = defaultId ? LEG_STYLES.find((l) => l.id === defaultId) : undefined;
  if (preferred && legFits(preferred, shapeId, sizeId, rangeId)) return preferred;
  return LEG_STYLES.find((l) => legFits(l, shapeId, sizeId, rangeId));
}

function legFinishFits(leg: LegStyleOption, finishId: string | null): boolean {
  const finish = LEG_FINISHES.find((f) => f.id === finishId);
  if (!finish || finish.material !== leg.material) return false;
  if (leg.compatibleFinishes && !leg.compatibleFinishes.includes(finishId!)) return false;
  return true;
}

function firstFittingFinish(leg: LegStyleOption, rangeDefault?: string): string {
  // A range can open on its own leg finish (the Haughmond's trestle opens in Dark Roast) when this leg offers it.
  if (rangeDefault && legFinishFits(leg, rangeDefault)) return rangeDefault;
  // A leg's own finish list is in preference order (first = default).
  const preferred = leg.compatibleFinishes?.find((id) => legFinishFits(leg, id));
  if (preferred) return preferred;
  return (
    LEG_FINISHES.find((f) => legFinishFits(leg, f.id))?.id ??
    LEG_FINISHES.find((f) => f.material === leg.material)!.id
  );
}

function colorFits(color: TopColorOption, rangeId: string): boolean {
  return color.compatibleRanges.includes(rangeId);
}

function firstFittingColor(range: TopRangeOption): TopColorOption | undefined {
  const preferred = TOP_COLORS.find((c) => c.id === range.defaultTopColorId);
  if (preferred && colorFits(preferred, range.id)) return preferred;
  return TOP_COLORS.find((c) => colorFits(c, range.id));
}

export interface LegChangeNotice {
  fromLabel: string;
  toLabel: string;
  reasonLabel: string;
}

interface ConfigState {
  shapeId: ShapeId;
  sizeId: string;
  // Null when the current shape has no product range yet - oval starts out
  // this way until a real range is added for it.
  topRangeId: string | null;
  edgeId: string;
  topColorId: string | null;
  legStyleId: string | null;
  legFinishId: string | null;
  legChangeNotice: LegChangeNotice | null;
  setShape: (id: ShapeId) => void;
  setSize: (id: string) => void;
  setTopRange: (id: string) => void;
  setEdge: (id: string) => void;
  setTopColor: (id: string) => void;
  setLegStyle: (id: string) => void;
  setLegFinish: (id: string) => void;
  dismissLegChangeNotice: () => void;
}

// Round is the default on load (The Mynd was the first real product).
const initialShape: ShapeId = "round";
const initialTopRange = firstForShape(TOP_RANGES, initialShape);
const initialSizeId = firstFittingSize(initialShape, initialTopRange?.id ?? null).id;
const initialTopColor = initialTopRange ? firstFittingColor(initialTopRange) : undefined;
const initialLegStyle = firstFittingLeg(initialShape, initialSizeId, initialTopRange?.id ?? null);

// Re-validates size/colour/leg/leg finish after the shape or range changes,
// keeping whatever still fits and otherwise falling back to the first fit.
function reconcile(
  state: {
    sizeId: string;
    topColorId: string | null;
    legStyleId: string | null;
    legFinishId: string | null;
  },
  shapeId: ShapeId,
  range: TopRangeOption | undefined,
  reasonLabel: string,
  // When the range itself was switched, start on that range's own first leg
  // rather than carrying over a leg that merely also fits (e.g. the Caradoc's
  // triple X-base is allowed on the Haughmond but isn't its default).
  resetLeg = false
) {
  const rangeId = range?.id ?? null;
  const currentSize = SIZES.find((s) => s.id === state.sizeId);
  const sizeId =
    currentSize && sizeFits(currentSize, shapeId, rangeId)
      ? state.sizeId
      : firstFittingSize(shapeId, rangeId).id;

  const currentColor = TOP_COLORS.find((c) => c.id === state.topColorId);
  const topColorId = range
    ? currentColor && colorFits(currentColor, range.id) && !(resetLeg && range.defaultTopColorId)
      ? state.topColorId
      : (firstFittingColor(range)?.id ?? null)
    : null;

  const currentLeg = LEG_STYLES.find((l) => l.id === state.legStyleId);
  const legStillFits = currentLeg ? legFits(currentLeg, shapeId, sizeId, rangeId) : false;
  const newLegStyle =
    legStillFits && !resetLeg ? currentLeg : firstFittingLeg(shapeId, sizeId, rangeId);
  // A different leg starts on its own first finish (e.g. the Caradoc's base
  // opens in the bronze shown in its photos) rather than inheriting the last
  // leg's colour; the same leg keeps whatever finish is still valid.
  const legFinishId = newLegStyle
    ? !resetLeg && newLegStyle.id === currentLeg?.id && legFinishFits(newLegStyle, state.legFinishId)
      ? state.legFinishId
      : firstFittingFinish(newLegStyle, range?.defaultLegFinishId)
    : null;

  return {
    sizeId,
    topRangeId: rangeId,
    // each range opens on its own first edge profile
    edgeId: range?.edges?.[0]?.id ?? "straight",
    topColorId,
    legStyleId: newLegStyle?.id ?? null,
    legFinishId,
    legChangeNotice:
      currentLeg && newLegStyle && !legStillFits
        ? { fromLabel: currentLeg.label, toLabel: newLegStyle.label, reasonLabel }
        : null,
  };
}

export const useConfigStore = create<ConfigState>((set) => ({
  shapeId: initialShape,
  sizeId: initialSizeId,
  topRangeId: initialTopRange?.id ?? null,
  edgeId: initialTopRange?.edges?.[0]?.id ?? "straight",
  topColorId: initialTopColor?.id ?? null,
  legStyleId: initialLegStyle?.id ?? null,
  legFinishId: initialLegStyle ? firstFittingFinish(initialLegStyle, initialTopRange?.defaultLegFinishId) : null,
  legChangeNotice: null,

  setShape: (id) =>
    set((state) => {
      const shape = SHAPES.find((s) => s.id === id)!;
      const newTopRange = firstForShape(TOP_RANGES, id);
      return {
        shapeId: id,
        ...reconcile(state, id, newTopRange, `a ${shape.label} top`),
      };
    }),

  setSize: (id) =>
    set((state) => {
      const currentLeg = LEG_STYLES.find((l) => l.id === state.legStyleId);
      const legStillFits = currentLeg
        ? legFits(currentLeg, state.shapeId, id, state.topRangeId)
        : false;
      let newLegStyle = legStillFits
        ? currentLeg
        : firstFittingLeg(state.shapeId, id, state.topRangeId);
      let sizeFollowed = false;
      // The Ragleth's oak spider comes in two sizes: the 140 suits 160–220cm tops and the
      // 180 suits 240–300cm, so follow the size (customers can still pick the other one).
      if (state.topRangeId === "the-ragleth" && newLegStyle && RAGLETH_SPIDERS.includes(newLegStyle.id)) {
        const len = SIZES.find((s) => s.id === id)?.length ?? 0;
        const wanted = LEG_STYLES.find((l) => l.id === (len >= 240 ? "light-spider-oak-180" : "light-spider-oak-140"));
        if (wanted) { newLegStyle = wanted; sizeFollowed = true; }
      }
      const legFinishId = newLegStyle
        ? (newLegStyle.id === currentLeg?.id || sizeFollowed) && legFinishFits(newLegStyle, state.legFinishId)
          ? state.legFinishId
          : firstFittingFinish(newLegStyle, TOP_RANGES.find((r) => r.id === state.topRangeId)?.defaultLegFinishId)
        : null;
      const size = SIZES.find((s) => s.id === id)!;

      return {
        sizeId: id,
        legStyleId: newLegStyle?.id ?? null,
        legFinishId,
        legChangeNotice:
          currentLeg && newLegStyle && !legStillFits
            ? { fromLabel: currentLeg.label, toLabel: newLegStyle.label, reasonLabel: size.label }
            : null,
      };
    }),

  setTopRange: (id) =>
    set((state) => {
      const newRange = TOP_RANGES.find((r) => r.id === id)!;
      return reconcile(state, state.shapeId, newRange, newRange.label, true);
    }),

  setEdge: (id) => set({ edgeId: id }),
  setTopColor: (id) => set({ topColorId: id }),
  dismissLegChangeNotice: () => set({ legChangeNotice: null }),

  setLegStyle: (id) =>
    set((state) => {
      const newLeg = LEG_STYLES.find((l) => l.id === id)!;
      const legFinishId = legFinishFits(newLeg, state.legFinishId)
        ? state.legFinishId
        : firstFittingFinish(newLeg, TOP_RANGES.find((r) => r.id === state.topRangeId)?.defaultLegFinishId);
      return { legStyleId: id, legFinishId, legChangeNotice: null };
    }),

  setLegFinish: (id) => set({ legFinishId: id }),
}));

export function usePrice() {
  const { shapeId, sizeId, topRangeId, edgeId, topColorId, legStyleId, legFinishId } = useConfigStore();
  const shape = SHAPES.find((s) => s.id === shapeId)!;
  const size = SIZES.find((s) => s.id === sizeId)!;
  const topRange = topRangeId ? TOP_RANGES.find((r) => r.id === topRangeId) : undefined;
  const topColor = topColorId ? TOP_COLORS.find((c) => c.id === topColorId) : undefined;
  const legStyle = legStyleId ? LEG_STYLES.find((l) => l.id === legStyleId) : undefined;
  const legFinish = legFinishId ? LEG_FINISHES.find((l) => l.id === legFinishId) : undefined;

  // Table price (top + legs) comes from the price list; finishes are surcharges on top of it.
  const table = tablePrice(topRangeId, size.length, legStyleId);
  const total =
    topRange && topColor && legStyle && legFinish
      ? (table ?? shape.basePrice + size.priceModifier + legStyle.priceModifier) + topColor.priceModifier + legFinish.priceModifier
      : null;

  const edge = topRange?.edges?.find((e) => e.id === edgeId) ?? topRange?.edges?.[0];

  return { total, shape, size, topRange, edge, topColor, legStyle, legFinish };
}
