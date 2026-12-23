// Vercel serverless function - POST /api/create-draft-order
//
// Takes the customer's selected ids (shape/size/range/color/leg/leg finish),
// recomputes the price SERVER-SIDE from the same catalog the app uses (never
// trusts a price sent from the browser - that would let anyone edit the
// price in devtools before checking out), creates a Shopify Draft Order via
// the Admin API with that price and the full configuration attached as
// readable line-item properties, and returns the invoice_url the customer
// should be sent to in order to pay.
//
// Required environment variables (set in Vercel project settings - never
// commit these or paste them in chat):
//   SHOPIFY_STORE_DOMAIN     e.g. "your-store.myshopify.com"
//   SHOPIFY_ADMIN_API_TOKEN  Admin API access token with write_draft_orders scope
//   ALLOWED_ORIGIN           (optional) storefront origin to allow via CORS,
//                            e.g. "https://your-store.myshopify.com" - defaults to "*"
//
// The catalog data below is duplicated from src/config/options.ts rather
// than imported. This project's Vercel deployment does not bundle/trace
// ANY local file import between /api functions - even a one-line sibling
// import causes every invocation to fail with FUNCTION_INVOCATION_FAILED
// before the handler runs (confirmed experimentally: a bare OPTIONS request
// crashed, and a diagnostic function importing a single trivial constant
// from a sibling file crashed the same way). Each /api file must be fully
// self-contained. Keep this data in sync with src/config/options.ts by hand
// whenever products/prices change.

type ShapeId = "rectangular" | "oval" | "round";
type MaterialId = "steel" | "oak";

interface SizeOption {
  id: string;
  label: string;
  shapeId: ShapeId;
  length: number; // cm
  priceModifier: number;
  compatibleRanges?: string[];
}

interface TopRangeOption {
  id: string;
  label: string;
  shapeId: ShapeId;
  edges?: { id: string; label: string }[];
}

interface TopColorOption {
  id: string;
  label: string;
  priceModifier: number;
  compatibleRanges: string[];
}

interface LegStyleOption {
  id: string;
  label: string;
  material: MaterialId;
  compatibleShapes: ShapeId[];
  compatibleSizes?: string[];
  compatibleRanges?: string[];
  tableLengthRange?: [number, number];
  compatibleFinishes?: string[];
  priceModifier: number;
}

interface LegFinishOption {
  id: string;
  label: string;
  material: MaterialId;
  priceModifier: number;
}

interface ShapeOption {
  id: ShapeId;
  label: string;
  basePrice: number;
}

const SHAPES: ShapeOption[] = [
  { id: "rectangular", label: "Rectangular", basePrice: 899 },
  { id: "oval", label: "Oval", basePrice: 999 },
  { id: "round", label: "Round", basePrice: 849 },
];

const SIZES: SizeOption[] = [
  { id: "caradoc-160x100", label: "160 x 100 cm", shapeId: "rectangular", length: 160, priceModifier: 1300, compatibleRanges: ["the-caradoc"] },
  { id: "caradoc-180x100", label: "180 x 100 cm", shapeId: "rectangular", length: 180, priceModifier: 1583, compatibleRanges: ["the-caradoc"] },
  { id: "caradoc-200x100", label: "200 x 100 cm", shapeId: "rectangular", length: 200, priceModifier: 1867, compatibleRanges: ["the-caradoc"] },
  { id: "caradoc-220x100", label: "220 x 100 cm", shapeId: "rectangular", length: 220, priceModifier: 2150, compatibleRanges: ["the-caradoc"] },
  { id: "caradoc-240x100", label: "240 x 100 cm", shapeId: "rectangular", length: 240, priceModifier: 2433, compatibleRanges: ["the-caradoc"] },
  { id: "caradoc-260x100", label: "260 x 100 cm", shapeId: "rectangular", length: 260, priceModifier: 2717, compatibleRanges: ["the-caradoc"] },
  { id: "caradoc-280x100", label: "280 x 100 cm", shapeId: "rectangular", length: 280, priceModifier: 3000, compatibleRanges: ["the-caradoc"] },

  { id: "haughmond-160", label: "160cm", shapeId: "rectangular", length: 160, priceModifier: 1600, compatibleRanges: ["the-haughmond"] },
  { id: "haughmond-180", label: "180cm", shapeId: "rectangular", length: 180, priceModifier: 1796, compatibleRanges: ["the-haughmond"] },
  { id: "haughmond-200", label: "200cm", shapeId: "rectangular", length: 200, priceModifier: 1996, compatibleRanges: ["the-haughmond"] },
  { id: "haughmond-220", label: "220cm", shapeId: "rectangular", length: 220, priceModifier: 2200, compatibleRanges: ["the-haughmond"] },
  { id: "haughmond-240", label: "240cm", shapeId: "rectangular", length: 240, priceModifier: 2490, compatibleRanges: ["the-haughmond"] },
  { id: "haughmond-260", label: "260cm", shapeId: "rectangular", length: 260, priceModifier: 2680, compatibleRanges: ["the-haughmond"] },
  { id: "haughmond-280", label: "280cm", shapeId: "rectangular", length: 280, priceModifier: 2876, compatibleRanges: ["the-haughmond"] },
  { id: "haughmond-300", label: "300cm", shapeId: "rectangular", length: 300, priceModifier: 3086, compatibleRanges: ["the-haughmond"] },

  { id: "wrekin-160", label: "160cm", shapeId: "rectangular", length: 160, priceModifier: 1200, compatibleRanges: ["the-wrekin"] },
  { id: "wrekin-180", label: "180cm", shapeId: "rectangular", length: 180, priceModifier: 1396, compatibleRanges: ["the-wrekin"] },
  { id: "wrekin-200", label: "200cm", shapeId: "rectangular", length: 200, priceModifier: 1600, compatibleRanges: ["the-wrekin"] },
  { id: "wrekin-220", label: "220cm", shapeId: "rectangular", length: 220, priceModifier: 1790, compatibleRanges: ["the-wrekin"] },
  { id: "wrekin-240", label: "240cm", shapeId: "rectangular", length: 240, priceModifier: 1990, compatibleRanges: ["the-wrekin"] },
  { id: "wrekin-260", label: "260cm", shapeId: "rectangular", length: 260, priceModifier: 2200, compatibleRanges: ["the-wrekin"] },
  { id: "wrekin-280", label: "280cm", shapeId: "rectangular", length: 280, priceModifier: 2396, compatibleRanges: ["the-wrekin"] },
  { id: "wrekin-300", label: "300cm", shapeId: "rectangular", length: 300, priceModifier: 2600, compatibleRanges: ["the-wrekin"] },


  { id: "ragleth-160", label: "160cm", shapeId: "rectangular", length: 160, priceModifier: 1800, compatibleRanges: ["the-ragleth"] },
  { id: "ragleth-180", label: "180cm", shapeId: "rectangular", length: 180, priceModifier: 1996, compatibleRanges: ["the-ragleth"] },
  { id: "ragleth-200", label: "200cm", shapeId: "rectangular", length: 200, priceModifier: 2296, compatibleRanges: ["the-ragleth"] },
  { id: "ragleth-220", label: "220cm", shapeId: "rectangular", length: 220, priceModifier: 2490, compatibleRanges: ["the-ragleth"] },
  { id: "ragleth-240", label: "240cm", shapeId: "rectangular", length: 240, priceModifier: 2590, compatibleRanges: ["the-ragleth"] },
  { id: "ragleth-260", label: "260cm", shapeId: "rectangular", length: 260, priceModifier: 2786, compatibleRanges: ["the-ragleth"] },
  { id: "ragleth-280", label: "280cm", shapeId: "rectangular", length: 280, priceModifier: 2980, compatibleRanges: ["the-ragleth"] },
  { id: "ragleth-300", label: "300cm", shapeId: "rectangular", length: 300, priceModifier: 3196, compatibleRanges: ["the-ragleth"] },

  { id: "lawley-160", label: "160cm", shapeId: "oval", length: 160, priceModifier: 900, compatibleRanges: ["the-lawley"] },
  { id: "lawley-180", label: "180cm", shapeId: "oval", length: 180, priceModifier: 1096, compatibleRanges: ["the-lawley"] },
  { id: "lawley-200", label: "200cm", shapeId: "oval", length: 200, priceModifier: 1296, compatibleRanges: ["the-lawley"] },
  { id: "lawley-220", label: "220cm", shapeId: "oval", length: 220, priceModifier: 1487, compatibleRanges: ["the-lawley"] },
  { id: "lawley-240", label: "240cm", shapeId: "oval", length: 240, priceModifier: 1690, compatibleRanges: ["the-lawley"] },
  { id: "lawley-260", label: "260cm", shapeId: "oval", length: 260, priceModifier: 1890, compatibleRanges: ["the-lawley"] },
  { id: "lawley-280", label: "280cm", shapeId: "oval", length: 280, priceModifier: 2080, compatibleRanges: ["the-lawley"] },
  { id: "shire-160", label: "160cm", shapeId: "oval", length: 160, priceModifier: 1296, compatibleRanges: ["the-shire"] },
  { id: "shire-180", label: "180cm", shapeId: "oval", length: 180, priceModifier: 1396, compatibleRanges: ["the-shire"] },
  { id: "shire-200", label: "200cm", shapeId: "oval", length: 200, priceModifier: 1496, compatibleRanges: ["the-shire"] },
  { id: "shire-220", label: "220cm", shapeId: "oval", length: 220, priceModifier: 1596, compatibleRanges: ["the-shire"] },
  { id: "shire-240", label: "240cm", shapeId: "oval", length: 240, priceModifier: 1746, compatibleRanges: ["the-shire"] },
  { id: "shire-260", label: "260cm", shapeId: "oval", length: 260, priceModifier: 1796, compatibleRanges: ["the-shire"] },
  { id: "shire-280", label: "280cm", shapeId: "oval", length: 280, priceModifier: 1846, compatibleRanges: ["the-shire"] },
  { id: "shire-300", label: "300cm", shapeId: "oval", length: 300, priceModifier: 1946, compatibleRanges: ["the-shire"] },

  { id: "round-100", label: "Ø 100 cm", shapeId: "round", length: 100, priceModifier: 500 },
  { id: "round-110", label: "Ø 110 cm", shapeId: "round", length: 110, priceModifier: 746 },
  { id: "round-120", label: "Ø 120 cm", shapeId: "round", length: 120, priceModifier: 846 },
  { id: "round-130", label: "Ø 130 cm", shapeId: "round", length: 130, priceModifier: 1146 },
  { id: "round-140", label: "Ø 140 cm", shapeId: "round", length: 140, priceModifier: 1196 },
  { id: "round-150", label: "Ø 150 cm", shapeId: "round", length: 150, priceModifier: 1246 },
  { id: "round-160", label: "Ø 160 cm", shapeId: "round", length: 160, priceModifier: 1296 },
];

const TOP_RANGES: TopRangeOption[] = [
  {
    id: "the-mynd",
    label: "The Mynd",
    shapeId: "round",
    edges: [
      { id: "straight", label: "Straight" },
      { id: "swiss", label: "Swiss" },
    ],
  },
  { id: "the-caradoc", label: "The Caradoc", shapeId: "rectangular" },
  { id: "the-haughmond", label: "The Haughmond", shapeId: "rectangular" },
  {
    id: "the-wrekin",
    label: "The Wrekin",
    shapeId: "rectangular",
    edges: [
      { id: "straight", label: "Straight" },
      { id: "swiss", label: "Swiss" },
    ],
  },
  { id: "the-lawley", label: "The Lawley", shapeId: "oval" },
  {
    id: "the-shire",
    label: "The Shire",
    shapeId: "oval",
    edges: [
      { id: "straight", label: "Straight" },
      { id: "swiss", label: "Swiss" },
    ],
  },
  { id: "the-ragleth", label: "The Ragleth", shapeId: "rectangular" },
];

const TOP_COLORS: TopColorOption[] = [
  { id: "mynd-pure", label: "Pure", priceModifier: 0, compatibleRanges: ["the-mynd", "the-haughmond", "the-wrekin", "the-lawley", "the-ragleth", "the-shire"] },
  { id: "mynd-natural", label: "Natural", priceModifier: 0, compatibleRanges: ["the-mynd", "the-haughmond", "the-wrekin", "the-lawley", "the-ragleth", "the-shire"] },
  { id: "mynd-charcoal", label: "Charcoal", priceModifier: 0, compatibleRanges: ["the-mynd", "the-haughmond", "the-wrekin", "the-lawley", "the-ragleth", "the-shire"] },
  { id: "mynd-white-5", label: "White 5%", priceModifier: 0, compatibleRanges: ["the-mynd", "the-haughmond", "the-wrekin", "the-lawley", "the-ragleth", "the-shire"] },
  { id: "mynd-chocolate", label: "Chocolate", priceModifier: 0, compatibleRanges: ["the-mynd", "the-haughmond", "the-wrekin", "the-lawley", "the-ragleth", "the-shire"] },
  { id: "mynd-dunes", label: "Dunes", priceModifier: 0, compatibleRanges: ["the-mynd", "the-haughmond", "the-wrekin", "the-lawley", "the-ragleth", "the-shire"] },
  { id: "mynd-shell-grey", label: "Shell Grey", priceModifier: 0, compatibleRanges: ["the-mynd", "the-haughmond", "the-wrekin", "the-lawley", "the-ragleth", "the-shire"] },
  { id: "mynd-macchiato", label: "Macchiato", priceModifier: 0, compatibleRanges: ["the-mynd", "the-haughmond", "the-wrekin", "the-lawley", "the-ragleth", "the-shire"] },
  { id: "mynd-affogato", label: "Affogato", priceModifier: 0, compatibleRanges: ["the-mynd", "the-haughmond", "the-wrekin", "the-lawley", "the-ragleth", "the-shire"] },
  { id: "mynd-almond", label: "Almond", priceModifier: 0, compatibleRanges: ["the-mynd", "the-haughmond", "the-wrekin", "the-lawley", "the-ragleth", "the-shire"] },
  { id: "mynd-arabica", label: "Arabica", priceModifier: 0, compatibleRanges: ["the-mynd", "the-haughmond", "the-wrekin", "the-lawley", "the-ragleth", "the-shire"] },
  { id: "mynd-ash-grey", label: "Ash Grey", priceModifier: 0, compatibleRanges: ["the-mynd", "the-haughmond", "the-wrekin", "the-lawley", "the-ragleth", "the-shire"] },
  { id: "mynd-black", label: "Black", priceModifier: 0, compatibleRanges: ["the-mynd", "the-haughmond", "the-wrekin", "the-lawley", "the-ragleth", "the-shire"] },
  { id: "mynd-bourbon", label: "Bourbon", priceModifier: 0, compatibleRanges: ["the-mynd", "the-haughmond", "the-wrekin", "the-lawley", "the-ragleth", "the-shire"] },
  { id: "mynd-castle-brown", label: "Castle Brown", priceModifier: 0, compatibleRanges: ["the-mynd", "the-haughmond", "the-wrekin", "the-lawley", "the-ragleth", "the-shire"] },
  { id: "mynd-cortado", label: "Cortado", priceModifier: 0, compatibleRanges: ["the-mynd", "the-haughmond", "the-wrekin", "the-lawley", "the-ragleth", "the-shire"] },
  { id: "mynd-cocoa", label: "Cocoa", priceModifier: 0, compatibleRanges: ["the-mynd", "the-haughmond", "the-wrekin", "the-lawley", "the-ragleth", "the-shire"] },
  { id: "mynd-cotton-white", label: "Cotton White", priceModifier: 0, compatibleRanges: ["the-mynd", "the-haughmond", "the-wrekin", "the-lawley", "the-ragleth", "the-shire"] },
  { id: "mynd-dark-oak", label: "Dark Oak", priceModifier: 0, compatibleRanges: ["the-mynd", "the-haughmond", "the-wrekin", "the-lawley", "the-ragleth", "the-shire"] },
  { id: "mynd-dark-roast", label: "Dark Roast", priceModifier: 0, compatibleRanges: ["the-mynd", "the-haughmond", "the-wrekin", "the-lawley", "the-ragleth", "the-shire"] },
  { id: "mynd-dulce", label: "Dulce", priceModifier: 0, compatibleRanges: ["the-mynd", "the-haughmond", "the-wrekin", "the-lawley", "the-ragleth", "the-shire"] },
  { id: "mynd-fern", label: "Fern", priceModifier: 0, compatibleRanges: ["the-mynd", "the-haughmond", "the-wrekin", "the-lawley", "the-ragleth", "the-shire"] },
  { id: "mynd-golden-hour", label: "Golden Hour", priceModifier: 0, compatibleRanges: ["the-mynd", "the-haughmond", "the-wrekin", "the-lawley", "the-ragleth", "the-shire"] },
  { id: "mynd-hazelnut", label: "Hazelnut", priceModifier: 0, compatibleRanges: ["the-mynd", "the-haughmond", "the-wrekin", "the-lawley", "the-ragleth", "the-shire"] },
  { id: "mynd-honey", label: "Honey", priceModifier: 0, compatibleRanges: ["the-mynd", "the-haughmond", "the-wrekin", "the-lawley", "the-ragleth", "the-shire"] },
  { id: "mynd-light-roast", label: "Light Roast", priceModifier: 0, compatibleRanges: ["the-mynd", "the-haughmond", "the-wrekin", "the-lawley", "the-ragleth", "the-shire"] },
  { id: "mynd-linen", label: "Linen", priceModifier: 0, compatibleRanges: ["the-mynd", "the-haughmond", "the-wrekin", "the-lawley", "the-ragleth", "the-shire"] },
  { id: "mynd-midnight-sky", label: "Midnight Sky", priceModifier: 0, compatibleRanges: ["the-mynd", "the-haughmond", "the-wrekin", "the-lawley", "the-ragleth", "the-shire"] },
  { id: "mynd-mist", label: "Mist", priceModifier: 0, compatibleRanges: ["the-mynd", "the-haughmond", "the-wrekin", "the-lawley", "the-ragleth", "the-shire"] },
  { id: "mynd-mist-5", label: "Mist 5%", priceModifier: 0, compatibleRanges: ["the-mynd", "the-haughmond", "the-wrekin", "the-lawley", "the-ragleth", "the-shire"] },
  { id: "mynd-mocha", label: "Mocha", priceModifier: 0, compatibleRanges: ["the-mynd", "the-haughmond", "the-wrekin", "the-lawley", "the-ragleth", "the-shire"] },
  { id: "mynd-oyster", label: "Oyster", priceModifier: 0, compatibleRanges: ["the-mynd", "the-haughmond", "the-wrekin", "the-lawley", "the-ragleth", "the-shire"] },
  { id: "mynd-red-velvet", label: "Red Velvet", priceModifier: 0, compatibleRanges: ["the-mynd", "the-haughmond", "the-wrekin", "the-lawley", "the-ragleth", "the-shire"] },
  { id: "mynd-smoke", label: "Smoke", priceModifier: 0, compatibleRanges: ["the-mynd", "the-haughmond", "the-wrekin", "the-lawley", "the-ragleth", "the-shire"] },
  { id: "mynd-smoke-5", label: "Smoke 5%", priceModifier: 0, compatibleRanges: ["the-mynd", "the-haughmond", "the-wrekin", "the-lawley", "the-ragleth", "the-shire"] },
  { id: "mynd-super-white", label: "Super White", priceModifier: 0, compatibleRanges: ["the-mynd", "the-haughmond", "the-wrekin", "the-lawley", "the-ragleth", "the-shire"] },
  { id: "mynd-vanilla", label: "Vanilla", priceModifier: 0, compatibleRanges: ["the-mynd", "the-haughmond", "the-wrekin", "the-lawley", "the-ragleth", "the-shire"] },
  { id: "mynd-vienna", label: "Vienna", priceModifier: 0, compatibleRanges: ["the-mynd", "the-haughmond", "the-wrekin", "the-lawley", "the-ragleth", "the-shire"] },
  { id: "mynd-walnut", label: "Walnut", priceModifier: 0, compatibleRanges: ["the-mynd", "the-haughmond", "the-wrekin", "the-lawley", "the-ragleth", "the-shire"] },
  { id: "mynd-white", label: "White", priceModifier: 0, compatibleRanges: ["the-mynd", "the-haughmond", "the-wrekin", "the-lawley", "the-ragleth", "the-shire"] },
  { id: "caradoc-pure", label: "Pure", priceModifier: 0, compatibleRanges: ["the-caradoc"] },
  { id: "caradoc-natural", label: "Natural", priceModifier: 0, compatibleRanges: ["the-caradoc"] },
  { id: "caradoc-charcoal", label: "Charcoal", priceModifier: 0, compatibleRanges: ["the-caradoc"] },
  { id: "caradoc-white-5", label: "White 5%", priceModifier: 0, compatibleRanges: ["the-caradoc"] },
  { id: "caradoc-chocolate", label: "Chocolate", priceModifier: 0, compatibleRanges: ["the-caradoc"] },
  { id: "caradoc-dunes", label: "Dunes", priceModifier: 0, compatibleRanges: ["the-caradoc"] },
  { id: "caradoc-shell-grey", label: "Shell Grey", priceModifier: 0, compatibleRanges: ["the-caradoc"] },
  { id: "caradoc-macchiato", label: "Macchiato", priceModifier: 0, compatibleRanges: ["the-caradoc"] },
  { id: "caradoc-affogato", label: "Affogato", priceModifier: 0, compatibleRanges: ["the-caradoc"] },
  { id: "caradoc-almond", label: "Almond", priceModifier: 0, compatibleRanges: ["the-caradoc"] },
  { id: "caradoc-arabica", label: "Arabica", priceModifier: 0, compatibleRanges: ["the-caradoc"] },
  { id: "caradoc-ash-grey", label: "Ash Grey", priceModifier: 0, compatibleRanges: ["the-caradoc"] },
  { id: "caradoc-black", label: "Black", priceModifier: 0, compatibleRanges: ["the-caradoc"] },
  { id: "caradoc-bourbon", label: "Bourbon", priceModifier: 0, compatibleRanges: ["the-caradoc"] },
  { id: "caradoc-castle-brown", label: "Castle Brown", priceModifier: 0, compatibleRanges: ["the-caradoc"] },
  { id: "caradoc-cortado", label: "Cortado", priceModifier: 0, compatibleRanges: ["the-caradoc"] },
  { id: "caradoc-cocoa", label: "Cocoa", priceModifier: 0, compatibleRanges: ["the-caradoc"] },
  { id: "caradoc-cotton-white", label: "Cotton White", priceModifier: 0, compatibleRanges: ["the-caradoc"] },
  { id: "caradoc-dark-oak", label: "Dark Oak", priceModifier: 0, compatibleRanges: ["the-caradoc"] },
  { id: "caradoc-dark-roast", label: "Dark Roast", priceModifier: 0, compatibleRanges: ["the-caradoc"] },
  { id: "caradoc-dulce", label: "Dulce", priceModifier: 0, compatibleRanges: ["the-caradoc"] },
  { id: "caradoc-fern", label: "Fern", priceModifier: 0, compatibleRanges: ["the-caradoc"] },
  { id: "caradoc-golden-hour", label: "Golden Hour", priceModifier: 0, compatibleRanges: ["the-caradoc"] },
  { id: "caradoc-hazelnut", label: "Hazelnut", priceModifier: 0, compatibleRanges: ["the-caradoc"] },
  { id: "caradoc-honey", label: "Honey", priceModifier: 0, compatibleRanges: ["the-caradoc"] },
  { id: "caradoc-light-roast", label: "Light Roast", priceModifier: 0, compatibleRanges: ["the-caradoc"] },
  { id: "caradoc-mist", label: "Mist", priceModifier: 0, compatibleRanges: ["the-caradoc"] },
  { id: "caradoc-mist-5", label: "Mist 5%", priceModifier: 0, compatibleRanges: ["the-caradoc"] },
  { id: "caradoc-mocha", label: "Mocha", priceModifier: 0, compatibleRanges: ["the-caradoc"] },
  { id: "caradoc-oyster", label: "Oyster", priceModifier: 0, compatibleRanges: ["the-caradoc"] },
  { id: "caradoc-red-velvet", label: "Red Velvet", priceModifier: 0, compatibleRanges: ["the-caradoc"] },
  { id: "caradoc-smoke", label: "Smoke", priceModifier: 0, compatibleRanges: ["the-caradoc"] },
  { id: "caradoc-smoke-5", label: "Smoke 5%", priceModifier: 0, compatibleRanges: ["the-caradoc"] },
  { id: "caradoc-super-white", label: "Super White", priceModifier: 0, compatibleRanges: ["the-caradoc"] },
  { id: "caradoc-vanilla", label: "Vanilla", priceModifier: 0, compatibleRanges: ["the-caradoc"] },
  { id: "caradoc-vienna", label: "Vienna", priceModifier: 0, compatibleRanges: ["the-caradoc"] },
  { id: "caradoc-white", label: "White", priceModifier: 0, compatibleRanges: ["the-caradoc"] },
  { id: "caradoc-linen", label: "Linen", priceModifier: 0, compatibleRanges: ["the-caradoc"] },
  { id: "caradoc-walnut", label: "Walnut", priceModifier: 0, compatibleRanges: ["the-caradoc"] },
  { id: "caradoc-midnight-sky", label: "Midnight Sky", priceModifier: 0, compatibleRanges: ["the-caradoc"] },
];

// The Haughmond's wooden trestle leg comes in the same palette as the top.
const WOOD_LEG_FINISHES: LegFinishOption[] = TOP_COLORS.filter((c) => c.id.startsWith("mynd-")).map(
  (c) => ({
    id: `wood-leg-${c.id.slice("mynd-".length)}`,
    label: c.label,
    material: "oak" as const,
    priceModifier: 0,
  })
);

const STEEL_LEG_FINISH_IDS = ["steel-black", "steel-white"];

const LEG_STYLES: LegStyleOption[] = [
  {
    id: "mynd-pedestal",
    label: "The Tulip",
    material: "steel",
    compatibleShapes: ["round"],
    compatibleSizes: ["round-100", "round-110", "round-120", "round-130"],
    compatibleFinishes: ["steel-black", "steel-white"],
    priceModifier: 0,
  },
  {
    id: "shire-barrel",
    label: "Open Barrel",
    material: "steel",
    compatibleShapes: ["oval"],
    compatibleRanges: ["the-shire", "the-lawley"],
    tableLengthRange: [160, 240],
    compatibleFinishes: STEEL_LEG_FINISH_IDS,
    priceModifier: 0,
  },
  {
    id: "light-spider-compact-steel",
    label: "Light Spider 90x90 (Steel)",
    material: "steel",
    compatibleShapes: ["round"],
    compatibleFinishes: STEEL_LEG_FINISH_IDS,
    priceModifier: 0,
  },
  {
    id: "light-spider-slim-oak-compact",
    label: "Light Spider Slim 90x90 (Oak)",
    material: "oak",
    compatibleShapes: ["round"],
    compatibleFinishes: WOOD_LEG_FINISHES.map((f) => f.id),
    priceModifier: 0,
  },
  {
    id: "bold-center-post",
    label: "Bold Center Post",
    material: "steel",
    compatibleShapes: ["round"],
    compatibleSizes: ["round-100", "round-110", "round-120", "round-130"],
    compatibleFinishes: STEEL_LEG_FINISH_IDS,
    priceModifier: 0,
  },
  {
    id: "haughmond-trestle",
    label: "Wooden Trestle",
    material: "oak",
    compatibleShapes: ["rectangular"],
    compatibleRanges: ["the-haughmond"],
    compatibleFinishes: WOOD_LEG_FINISHES.map((f) => f.id),
    priceModifier: 0,
  },
  {
    id: "haughmond-metal-u",
    label: "Steel U-Frame",
    material: "steel",
    compatibleShapes: ["rectangular"],
    compatibleRanges: ["the-haughmond"],
    compatibleFinishes: STEEL_LEG_FINISH_IDS,
    priceModifier: 0,
  },
  {
    id: "bold-center-double-x",
    label: "Triple X-Base",
    material: "steel",
    compatibleShapes: ["rectangular"],
    compatibleFinishes: ["steel-bronze-patina", "steel-black", "steel-white"],
    priceModifier: 0,
  },
  {
    id: "ul-u",
    label: "Ultra Light U",
    material: "steel",
    compatibleShapes: ["rectangular"],
    tableLengthRange: [160, 300],
    compatibleFinishes: STEEL_LEG_FINISH_IDS,
    priceModifier: 0,
  },
  {
    id: "ul-trapez",
    label: "Ultra Light Trapez",
    material: "steel",
    compatibleShapes: ["rectangular"],
    tableLengthRange: [160, 300],
    compatibleFinishes: STEEL_LEG_FINISH_IDS,
    priceModifier: 0,
  },
  {
    id: "ul-spider-long",
    label: "Ultra Light Spider Long",
    material: "steel",
    compatibleShapes: ["rectangular", "oval"],
    compatibleRanges: ["the-caradoc", "the-haughmond", "the-wrekin", "the-ragleth"], // not offered on the Lawley / the Shire
    compatibleFinishes: STEEL_LEG_FINISH_IDS,
    priceModifier: 0,
  },
  {
    id: "ul-x",
    label: "Ultra Light X",
    material: "steel",
    compatibleShapes: ["rectangular"],
    tableLengthRange: [160, 300],
    compatibleFinishes: STEEL_LEG_FINISH_IDS,
    priceModifier: 0,
  },
  {
    id: "ul-3d-spider-long",
    label: "Ultra Light 3D Spider Long",
    material: "steel",
    compatibleShapes: ["rectangular", "oval"],
    compatibleRanges: ["the-caradoc", "the-haughmond", "the-wrekin", "the-ragleth"], // not offered on the Lawley / the Shire
    tableLengthRange: [160, 240],
    compatibleFinishes: STEEL_LEG_FINISH_IDS,
    priceModifier: 0,
  },
  {
    id: "ul-3d-x",
    label: "Ultra Light 3D X",
    material: "steel",
    compatibleShapes: ["rectangular"],
    tableLengthRange: [160, 300],
    compatibleFinishes: STEEL_LEG_FINISH_IDS,
    priceModifier: 0,
  },
  {
    id: "ul-3d-butterfly",
    label: "Ultra Light 3D Butterfly",
    material: "steel",
    compatibleShapes: ["rectangular"],
    tableLengthRange: [160, 300],
    compatibleFinishes: STEEL_LEG_FINISH_IDS,
    priceModifier: 0,
  },
  {
    id: "ul-3d-quattro",
    label: "Ultra Light 3D Quattro",
    material: "steel",
    compatibleShapes: ["rectangular"],
    tableLengthRange: [160, 300],
    compatibleFinishes: STEEL_LEG_FINISH_IDS,
    priceModifier: 0,
  },
  {
    id: "light-x-steel",
    label: "Light X (Steel)",
    material: "steel",
    compatibleShapes: ["rectangular"],
    tableLengthRange: [160, 300],
    compatibleFinishes: STEEL_LEG_FINISH_IDS,
    priceModifier: 0,
  },
  {
    id: "light-u-steel",
    label: "U Frame",
    material: "steel",
    compatibleShapes: ["rectangular"],
    tableLengthRange: [160, 300],
    compatibleFinishes: STEEL_LEG_FINISH_IDS,
    priceModifier: 0,
  },
  {
    id: "light-quattro",
    label: "Light Quattro",
    material: "steel",
    compatibleShapes: ["rectangular"],
    tableLengthRange: [160, 300],
    compatibleFinishes: STEEL_LEG_FINISH_IDS,
    priceModifier: 0,
  },
  {
    id: "light-trapez-steel",
    label: "Light Trapez (Steel)",
    material: "steel",
    compatibleShapes: ["rectangular"],
    tableLengthRange: [160, 300],
    compatibleFinishes: STEEL_LEG_FINISH_IDS,
    priceModifier: 0,
  },
  {
    id: "light-a-steel",
    label: "Light A (Steel)",
    material: "steel",
    compatibleShapes: ["rectangular"],
    tableLengthRange: [160, 300],
    compatibleFinishes: STEEL_LEG_FINISH_IDS,
    priceModifier: 0,
  },
  {
    id: "light-spider-steel",
    label: "Light Spider (Steel)",
    material: "steel",
    compatibleShapes: ["rectangular", "oval"],
    compatibleFinishes: STEEL_LEG_FINISH_IDS,
    priceModifier: 0,
  },
  {
    id: "light-spider-slim-steel",
    label: "Light Spider Slim (Steel)",
    material: "steel",
    compatibleShapes: ["rectangular", "oval"],
    compatibleFinishes: STEEL_LEG_FINISH_IDS,
    priceModifier: 0,
  },
  {
    id: "light-spider-round-bar-steel",
    label: "Light Spider Round Bar (Steel)",
    material: "steel",
    compatibleShapes: ["rectangular", "oval"],
    compatibleRanges: ["the-caradoc", "the-haughmond", "the-wrekin", "the-ragleth"], // not offered on the Lawley / the Shire
    compatibleFinishes: STEEL_LEG_FINISH_IDS,
    priceModifier: 0,
  },
  // PLACEHOLDER prices below until the real ones are supplied (keep in sync with src/config/options.ts and pricing.ts)
  { id: "offset-spider", label: "Offset Spider", material: "steel", compatibleShapes: ["rectangular", "oval"], tableLengthRange: [100, 260], compatibleFinishes: STEEL_LEG_FINISH_IDS, priceModifier: 0 },
  { id: "spider-flow", label: "Spider Flow", material: "steel", compatibleShapes: ["rectangular", "oval"], tableLengthRange: [100, 260], compatibleFinishes: STEEL_LEG_FINISH_IDS, priceModifier: 0 },
  { id: "round-flow", label: "Round Flow", material: "steel", compatibleShapes: ["round"], compatibleSizes: ["round-100", "round-110", "round-120", "round-130", "round-140", "round-150"], compatibleFinishes: STEEL_LEG_FINISH_IDS, priceModifier: 0 },
  {
    id: "conference-adjust",
    label: "Conference Adjust",
    material: "steel",
    compatibleShapes: ["rectangular"],
    tableLengthRange: [160, 300],
    compatibleFinishes: STEEL_LEG_FINISH_IDS,
    priceModifier: 0,
  },
  {
    id: "bold-x-steel",
    label: "Bold X (Steel)",
    material: "steel",
    compatibleShapes: ["rectangular"],
    tableLengthRange: [160, 300],
    compatibleFinishes: STEEL_LEG_FINISH_IDS,
    priceModifier: 0,
  },
  {
    id: "bold-center-x",
    label: "Bold Center X",
    material: "steel",
    compatibleShapes: ["rectangular", "oval"],
    tableLengthRange: [140, 240],
    compatibleFinishes: STEEL_LEG_FINISH_IDS,
    priceModifier: 0,
  },
  {
    id: "bold-spider-steel",
    label: "Bold Spider (Steel)",
    material: "steel",
    compatibleShapes: ["rectangular", "oval"],
    compatibleFinishes: STEEL_LEG_FINISH_IDS,
    priceModifier: 0,
  },
  {
    id: "light-x-oak",
    label: "Light X (Oak)",
    material: "oak",
    compatibleShapes: ["rectangular"],
    tableLengthRange: [160, 300],
    compatibleFinishes: WOOD_LEG_FINISHES.map((f) => f.id),
    priceModifier: 0,
  },
  {
    id: "light-u-oak",
    label: "Light U (Oak)",
    material: "oak",
    compatibleShapes: ["rectangular"],
    tableLengthRange: [160, 300],
    compatibleFinishes: WOOD_LEG_FINISHES.map((f) => f.id),
    priceModifier: 0,
  },
  {
    id: "light-a-oak",
    label: "Light A (Oak)",
    material: "oak",
    compatibleShapes: ["rectangular"],
    tableLengthRange: [160, 300],
    compatibleFinishes: WOOD_LEG_FINISHES.map((f) => f.id),
    priceModifier: 0,
  },
  {
    id: "light-spider-oak-140",
    label: "Light Spider 140 (Oak)",
    material: "oak",
    compatibleShapes: ["rectangular", "oval"],
    compatibleFinishes: WOOD_LEG_FINISHES.map((f) => f.id),
    priceModifier: 0,
  },
  {
    id: "light-spider-oak-180",
    label: "Light Spider 180 (Oak)",
    material: "oak",
    compatibleShapes: ["rectangular", "oval"],
    compatibleFinishes: WOOD_LEG_FINISHES.map((f) => f.id),
    priceModifier: 0,
  },
  {
    id: "light-trapez-oak",
    label: "Light Trapez (Oak)",
    material: "oak",
    compatibleShapes: ["rectangular"],
    tableLengthRange: [160, 300],
    compatibleFinishes: WOOD_LEG_FINISHES.map((f) => f.id),
    priceModifier: 0,
  },
  {
    id: "bold-x-oak",
    label: "Bold X (Oak)",
    material: "oak",
    compatibleShapes: ["rectangular"],
    tableLengthRange: [160, 300],
    compatibleFinishes: WOOD_LEG_FINISHES.map((f) => f.id),
    priceModifier: 0,
  },
  {
    id: "bold-a-oak",
    label: "Bold A (Oak)",
    material: "oak",
    compatibleShapes: ["rectangular"],
    tableLengthRange: [160, 300],
    compatibleFinishes: WOOD_LEG_FINISHES.map((f) => f.id),
    priceModifier: 0,
  },
  {
    id: "bold-h-oak",
    label: "Bold H (Oak)",
    material: "oak",
    compatibleShapes: ["rectangular"],
    tableLengthRange: [160, 300],
    compatibleFinishes: WOOD_LEG_FINISHES.map((f) => f.id),
    priceModifier: 0,
  },
];

const LEG_FINISHES: LegFinishOption[] = [
  { id: "steel-black", label: "Matte Black Steel", material: "steel", priceModifier: 0 },
  { id: "steel-white", label: "Matte White Steel", material: "steel", priceModifier: 0 },
  { id: "steel-brass", label: "Brushed Brass", material: "steel", priceModifier: 70 },
  { id: "steel-bronze-patina", label: "Aged Bronze Steel", material: "steel", priceModifier: 0 },
  { id: "wood-oak", label: "Natural Oak (matching top)", material: "oak", priceModifier: 0 },
  { id: "wood-black", label: "Black Stained Oak", material: "oak", priceModifier: 40 },
  ...WOOD_LEG_FINISHES,
];

interface OrderRequestBody {
  shapeId?: string;
  sizeId?: string;
  topRangeId?: string;
  edgeId?: string;
  topColorId?: string;
  legStyleId?: string;
  legFinishId?: string;
}

interface VercelRequest {
  method?: string;
  body?: unknown;
}

interface VercelResponse {
  status: (code: number) => VercelResponse;
  setHeader: (name: string, value: string) => void;
  json: (body: unknown) => void;
  end: () => void;
}

// ---- Price list (duplicated from src/config/pricing.ts - keep in sync by hand) ----
// Knot & Grain Dining price list (retail prices only - no costs or margins live in the site).
//
//   consumer price = top + legs, plus the table's adjustment, rounded UP to the next price ending in 45 or 95.
//   The smallest size of each table keeps the price already shown on the website while it has its
//   standard leg, and each larger size is at least £50 above the one below it. Any other leg is priced
//   by the plain formula.
//
// A leg with no price in the list adds nothing: it is priced like the table's standard leg.

interface PriceRow {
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

const RANGE_PRICING: Record<string, RangePricing> = {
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
  "offset-spider": () => 800, // PLACEHOLDER
  "spider-flow": () => 900, // PLACEHOLDER
  "round-flow": () => 700, // PLACEHOLDER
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
};

// ---- Flowyline bases (copy of src/config/flowyline.ts - keep in sync by hand) ----
// Trade price (1-4 units) + 60%, rounded to the pound; stepping up with the table in equal bands.
type FlowylineSize = [letter: string, tradePrice: number, dimensionsMm: string];
interface FlowylineBase { id: string; label: string; pair?: boolean; round?: boolean; sizes: FlowylineSize[] }
const FLOWYLINE_MARKUP = 1.6;
const FLOWYLINE_BASES: FlowylineBase[] = [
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
  { id: "ramo", label: "Ramo", pair: true, sizes: [["A", 812, "457x152x716"], ["B", 985, "572x229x716"]] },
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
for (const b of FLOWYLINE_BASES) {
  const id = `flowyline-${b.id}`;
  LEG_STYLES.push({
    id,
    label: b.label,
    material: "steel",
    compatibleShapes: b.round ? ["round"] : b.pair ? ["rectangular"] : ["rectangular", "oval"],
    compatibleFinishes: ["steel-black"],
    priceModifier: 0,
  });
  LEG_PRICES[id] = (l: number) => {
    const n = b.sizes.length;
    const [lo, span] = b.round ? [100, 70] : [160, 160];
    const i = Math.min(n - 1, Math.max(0, Math.floor(((l - lo) / span) * n)));
    return Math.round(b.sizes[i][1] * FLOWYLINE_MARKUP);
  };
}

/** Round up to the next price ending in 45 or 95. */
function roundUpTo4595(v: number): number {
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
function tablePrice(rangeId: string | null, lengthCm: number, legId: string | null): number | null {
  const range = rangeId ? RANGE_PRICING[rangeId] : undefined;
  const i = range ? range.rows.findIndex((r) => r.length === lengthCm) : -1;
  if (!range || !rangeId || i < 0) return null;
  const row = range.rows[i];
  const leg = (legId ? LEG_PRICES[legId]?.(lengthCm) : undefined) ?? row.leg;
  return leg === row.leg ? standardPrices[rangeId][i] : formula(row.top, leg, range.adjustment);
}

function resolveConfig(body: OrderRequestBody) {
  const shape = SHAPES.find((s) => s.id === body.shapeId);
  const size = SIZES.find((s) => s.id === body.sizeId);
  const topRange = TOP_RANGES.find((r) => r.id === body.topRangeId);
  const topColor = TOP_COLORS.find((c) => c.id === body.topColorId);
  const legStyle = LEG_STYLES.find((l) => l.id === body.legStyleId);
  const legFinish = LEG_FINISHES.find((f) => f.id === body.legFinishId);

  if (!shape || !size || !topRange || !topColor || !legStyle || !legFinish) {
    return null;
  }

  // Edge profile: ranges with one only accept their own; others ignore it. Missing = the range's first.
  let edge: { id: string; label: string } | undefined;
  if (topRange.edges) {
    edge = body.edgeId ? topRange.edges.find((e) => e.id === body.edgeId) : topRange.edges[0];
    if (!edge) return null;
  }

  // Basic consistency checks so a tampered/stale request can't slip through
  // with mismatched pieces (e.g. a round size with a rectangular-only leg).
  if (size.shapeId !== shape.id || topRange.shapeId !== shape.id) return null;
  if (size.compatibleRanges && !size.compatibleRanges.includes(topRange.id)) return null;
  if (!topColor.compatibleRanges.includes(topRange.id)) return null;
  if (!legStyle.compatibleShapes.includes(shape.id)) return null;
  if (legStyle.compatibleRanges && !legStyle.compatibleRanges.includes(topRange.id)) return null;
  if (legStyle.compatibleSizes && !legStyle.compatibleSizes.includes(size.id)) return null;
  if (
    legStyle.tableLengthRange &&
    (size.length < legStyle.tableLengthRange[0] || size.length > legStyle.tableLengthRange[1])
  ) {
    return null;
  }
  if (legFinish.material !== legStyle.material) return null;
  if (legStyle.compatibleFinishes && !legStyle.compatibleFinishes.includes(legFinish.id)) {
    return null;
  }

  // Table price (top + legs) comes from the price list; finishes are surcharges on top of it.
  const table = tablePrice(topRange.id, size.length, legStyle.id);
  const total =
    (table ?? shape.basePrice + size.priceModifier + legStyle.priceModifier) +
    topColor.priceModifier +
    legFinish.priceModifier;

  return { shape, size, topRange, edge, topColor, legStyle, legFinish, total };
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const allowedOrigin = process.env.ALLOWED_ORIGIN || "*";
  res.setHeader("Access-Control-Allow-Origin", allowedOrigin);
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");

  if (req.method === "OPTIONS") {
    res.status(204).end();
    return;
  }

  if (req.method !== "POST") {
    res.status(405).json({ error: "Method not allowed" });
    return;
  }

  const storeDomain = process.env.SHOPIFY_STORE_DOMAIN?.trim();
  const adminToken = process.env.SHOPIFY_ADMIN_API_TOKEN?.trim();
  if (!storeDomain || !adminToken) {
    const missing = [
      !storeDomain && "SHOPIFY_STORE_DOMAIN",
      !adminToken && "SHOPIFY_ADMIN_API_TOKEN",
    ].filter(Boolean);
    res.status(500).json({
      error: "Server is not configured (missing Shopify credentials)",
      missing,
    });
    return;
  }

  const body = (req.body ?? {}) as OrderRequestBody;
  const resolved = resolveConfig(body);
  if (!resolved) {
    res.status(400).json({ error: "Invalid or incompatible configuration" });
    return;
  }

  const { shape, size, topRange, edge, topColor, legStyle, legFinish, total } = resolved;

  const shopifyRes = await fetch(
    `https://${storeDomain}/admin/api/2024-01/draft_orders.json`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Shopify-Access-Token": adminToken,
      },
      body: JSON.stringify({
        draft_order: {
          line_items: [
            {
              title: `Custom Table - ${topRange.label}`,
              price: total.toFixed(2),
              quantity: 1,
              properties: [
                { name: "Shape", value: shape.label },
                { name: "Size", value: size.label },
                { name: "Range", value: topRange.label },
                ...(edge && topRange.edges!.length > 1 ? [{ name: "Edge", value: edge.label }] : []),
                { name: "Finish", value: topColor.label },
                { name: "Leg Style", value: legStyle.label },
                { name: "Leg Finish", value: legFinish.label },
              ],
            },
          ],
          use_customer_default_address: true,
        },
      }),
    }
  );

  if (!shopifyRes.ok) {
    const errorText = await shopifyRes.text();
    res.status(502).json({ error: "Shopify rejected the draft order", details: errorText });
    return;
  }

  const data = await shopifyRes.json();
  const checkoutUrl = data?.draft_order?.invoice_url;
  if (!checkoutUrl) {
    res.status(502).json({ error: "Shopify did not return a checkout URL" });
    return;
  }

  res.status(200).json({ checkoutUrl, total });
}
