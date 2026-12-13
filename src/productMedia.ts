import table from "../productMedia.json";
import type { ScenePreset } from "./productMotion";

export type SceneAccent = "melon" | "mint" | "cold" | "grape" | "frost" | "pod";

export type MediaEntry = {
  sku: string;
  image: string;
  imageType: "transparent" | "photo";
  scene: ScenePreset;
  accent: SceneAccent;
  category: "liquids" | "devices" | "pods" | "sets";
};

const scenes = new Set<ScenePreset>(["liquid-float", "device-float", "pod-float", "static-product"]);
const accents = new Set<SceneAccent>(["melon", "mint", "cold", "grape", "frost", "pod"]);

function valid(entry: MediaEntry | undefined): entry is MediaEntry {
  return Boolean(entry && scenes.has(entry.scene) && accents.has(entry.accent) && entry.image);
}

export function mediaFor(id: string): MediaEntry | null {
  // Pepper Mint is promotional artwork; the XROS 5 MINI preview has no confirmed colour.
  if (id === "voex-pepper-mint" || id === "xros-5-mini") return null;
  const entry = (table as Record<string, MediaEntry>)[id];
  return valid(entry) ? entry : null;
}

const skuMedia = new Map([
  ["LQ-0027", "elfliq-watermelon"],
  ["LQ-0090", "chaser-lux-turbo-mint"],
  ["PD-01", "xros-6-mini"],
  ["PD-0013", "pd-0013"],
  ["EL-001", "pd-0013"],
]);

export function mediaBySku(sku: string, label?: string): MediaEntry | null {
  const id = skuMedia.get(sku.trim().toUpperCase());
  if (!id) return null;
  const value = label?.trim().toLowerCase();
  // The same resistance can be sold separately; require an explicit pack label.
  const isPack = value && /\b0[.,]8\s*(?:ω|ohm|om|ом)\s*(?:\/\s*)?(?:pack\b|упаковка|4\s*(?:pcs\b|шт\.?))/iu.test(value);
  if (id === "pd-0013" && !isPack) return null;
  if (value !== undefined) {
    if (id === "elfliq-watermelon" && value !== "watermelon" && value !== "арбуз") return null;
    if (id === "chaser-lux-turbo-mint" && value !== "turbo mint") return null;
    if (id === "xros-6-mini" && value !== "black") return null;
  }
  return mediaFor(id);
}

const brandMedia: Array<{ test: (brand: string) => boolean; id: string }> = [
  { test: (brand) => brand === "НАБОР №1", id: "set-1" },
  { test: (brand) => brand === "НАБОР №2", id: "set-2" },
  { test: (brand) => brand === "НАБОР №3", id: "set-3" },
  { test: (brand) => brand === "НАБОР №4", id: "set-4" },
  { test: (brand) => brand === "НАБОР №5", id: "set-5" },
  { test: (brand) => brand === "НАБОР №6", id: "set-6" },
  { test: (brand) => brand.includes("DUKE"), id: "elfbar-duke" },
  { test: (brand) => brand === "PUFFY" || brand.startsWith("PUFFY "), id: "puffy-berry-cherry" },
  { test: (brand) => brand.startsWith("ELFLIQ"), id: "elfliq-watermelon" },
  { test: (brand) => brand.includes("SQUID"), id: "chaser-squid-game" },
  { test: (brand) => brand.includes("F/P") || brand.includes(" FP") || brand.endsWith(" FP"), id: "chaser-fp-barberry" },
  { test: (brand) => brand.includes("BLACK"), id: "chaser-black" },
  { test: (brand) => brand.includes("LIMITED EDITION") || brand.includes("SPECIAL EDITION"), id: "chaser-special" },
  { test: (brand) => brand === "CHASER LUX" || brand.startsWith("CHASER LUX "), id: "chaser-lux-turbo-mint" },
  { test: (brand) => brand.includes("CARTRIDGE") && brand.includes("XROS"), id: "pd-0013" },
  { test: (brand) => brand === "VOEX" || brand.startsWith("VOEX "), id: "voex-bottle" },
  { test: (brand) => brand.startsWith("HQD"), id: "hqd-grapey" },
  { test: (brand) => brand.startsWith("VOZOL"), id: "vozol-strawberry-ice" },
  { test: (brand) => brand.includes("XROS 6"), id: "xros-6-mini" },
  { test: (brand) => brand.includes("XROS 5"), id: "xros-5-mini" },
  { test: (brand) => brand.includes("BC45000") || brand.includes("BC 45000") || brand.includes("ELF BC 45000"), id: "elf-bc-45000" },
  { test: (brand) => brand.includes("VAPSOLO 80K"), id: "vapsolo-80k" },
];

export function mediaByBrand(brand: string, productId = ""): MediaEntry | null {
  // Pepper Mint has its own (unconfirmed) artwork; the VOEX cover is a different flavour.
  if (productId === "voex-pepper-mint") return null;
  const value = brand.trim().toUpperCase().replace(/\s+/g, " ");
  const match = brandMedia.find((item) => item.test(value));
  return match ? mediaFor(match.id) : null;
}
