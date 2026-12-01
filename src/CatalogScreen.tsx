import { useEffect, useMemo, useRef, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { EmptyState } from "./EmptyState";
import { preloadImages } from "./ImagePreloader";
import { productTap } from "./productMotion";
import { lineTitle } from "./catalogLine";
import { brandGroup, isPodCategory, shopSection } from "./categoryRules";
import { euro, products, stockLine, unitsFor, type Product } from "./products";
import { cardItem, cardList, tapSpring } from "./motion";
import { readSaved, SAVED_EVENT, writeSaved } from "./saved";
import { useI18n } from "./i18n";
import { setNumberOf, setShot } from "./setCopy";
import { SetBuilder } from "./SetBuilder";
import { useTheme } from "./theme";

const sections = ["Все", "Жидкости", "Наборы", "POD", "Картриджи", "Устройства"] as const;

function sectionName(item: string, t: (key: string) => string) {
  if (item === "Все") return t("catalog.all");
  if (item === "Жидкости") return t("catalog.liquids");
  if (item === "Картриджи") return t("home.catCartridges");
  if (item === "Устройства") return t("home.catDisposables");
  if (item === "Наборы") return t("catalog.sets");
  return item;
}
const FILTER_KEY = "elfin-catalog-ui";

function readFilters() {
  const fallback = { query: "", section: "Все" as (typeof sections)[number], brand: "Все бренды", savedOnly: false, inStock: false };
  const asked = sessionStorage.getItem("elfin-open-section");
  if (asked && sections.includes(asked as (typeof sections)[number])) {
    sessionStorage.removeItem("elfin-open-section");
    fallback.section = asked as (typeof sections)[number];
  }
  try {
    const data = JSON.parse(sessionStorage.getItem(FILTER_KEY) || "") as Partial<typeof fallback>;
    const stored = sections.includes(data.section as (typeof sections)[number]) ? data.section as (typeof sections)[number] : "Все";
    return {
      query: typeof data.query === "string" ? data.query : "",
      section: asked && sections.includes(asked as (typeof sections)[number]) ? fallback.section : stored,
      brand: typeof data.brand === "string" ? data.brand : "Все бренды",
      savedOnly: Boolean(data.savedOnly),
      inStock: Boolean(data.inStock),
    };
  } catch {
    return fallback;
  }
}

export function Catalog({
  cart,
  items,
  mode,
  onAdd,
  onOpen,
  onRefresh,
}: {
  cart: Record<string, number>;
  items: Product[];
  mode: "loading" | "demo" | "live" | "error";
  onAdd: (id: string, qty?: number, variantId?: string) => "added" | "limit" | "unavailable";
  onOpen: (id: string) => void;
  onRefresh: () => void;
}) {
  const reduce = useReducedMotion();
  const { t } = useI18n();
  const initialFilters = useRef(readFilters());
  const [query, setQuery] = useState(initialFilters.current.query);
  const [section, setSection] = useState<(typeof sections)[number]>(initialFilters.current.section);
  const [brand, setBrand] = useState(initialFilters.current.brand);
  const [savedOnly, setSavedOnly] = useState(initialFilters.current.savedOnly);
  const [inStock, setInStock] = useState(initialFilters.current.inStock);
  const [saved, setSaved] = useState(readSaved);

  const source = useMemo(
    () => (mode === "demo" ? products.filter((item) => shopSection(item.category)) : items),
    [mode, items],
  );
  const brandChoices = useMemo(() => {
    const names = new Set<string>();
    for (const item of source) {
      if (shopSection(item.category) !== "Жидкости") continue;
      const name = brandGroup(item.brand || "");
      if (name) names.add(name);
    }
    return ["Все бренды", ...[...names].sort((a, b) => a.localeCompare(b, "ru"))];
  }, [source]);

  useEffect(() => {
    sessionStorage.setItem(FILTER_KEY, JSON.stringify({ query, section, brand, savedOnly, inStock }));
  }, [query, section, brand, savedOnly, inStock]);

  useEffect(() => {
    if (mode !== "demo" && mode !== "live") return;
    preloadImages(source.map((item) => item.catalogImage), "soon");
    preloadImages(source.map((item) => item.heroImage), "idle");
    const sync = () => setSaved(readSaved());
    window.addEventListener(SAVED_EVENT, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(SAVED_EVENT, sync);
      window.removeEventListener("storage", sync);
    };
  }, [source, mode]);

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase().replace(/[^a-z0-9а-яё]+/gi, "");
    const matches = (value: string) => value.toLowerCase().replace(/[^a-z0-9а-яё]+/gi, "").includes(needle);
    return source.filter((item) => {
      const group = shopSection(item.category);
      const pod = isPodCategory(item.category);
      const cartridge = item.category.trim().toLowerCase() === "cartridge";
      const inSection = section === "Все" || group === section || (section === "POD" && pod) || (section === "Картриджи" && cartridge) || (section === "Наборы" && (pod || item.category.trim().toLowerCase() === "liquids"));
      const inBrand = section !== "Жидкости" || brand === "Все бренды" || brandGroup(item.brand || "") === brand;
      const inSaved = !savedOnly || saved.includes(item.id);
      const stockOk = !inStock || (item.availability !== "out" && !item.preview);
      const inQuery = needle.length === 0
        || matches(item.name)
        || matches(item.flavor)
        || matches(item.brand || "")
        || matches(item.productLine || "")
        || item.variants.some((variant) => matches(variant.label));
      return inSection && inBrand && inSaved && stockOk && inQuery;
    });
  }, [source, query, section, brand, savedOnly, saved, inStock]);

  const catalogEmpty = mode === "live" && source.length === 0;
  const building = section === "Наборы" && (mode === "demo" || mode === "live");
  const showGrid = (mode === "demo" || mode === "live") && visible.length > 0 && !building;
  const setPods = source.filter((item) => isPodCategory(item.category) && !item.preview);
  const setLiquids = source.filter((item) => item.category.trim().toLowerCase() === "liquids" && !item.preview);
  const setCartridges = source.filter((item) => item.category.trim().toLowerCase() === "cartridge" && !item.preview);

  function chooseSection(next: (typeof sections)[number]) {
    setSection(next);
    if (next !== "Жидкости") setBrand("Все бренды");
  }

  function resetFilters() {
    setQuery("");
    setSection("Все");
    setBrand("Все бренды");
    setSavedOnly(false);
    setInStock(false);
  }

  function toggleSaved(id: string) {
    const next = saved.includes(id) ? saved.filter((item) => item !== id) : [...saved, id];
    setSaved(next);
    writeSaved(next);
  }

  function refreshCatalog() {
    onRefresh();
  }

  return (
    <div className="catalog">
      <div className="catalog-tools">
        <div className="catalog-bar">
          <img className="catalog-elf" src="/elf.jpg" alt="" />
          <p className="catalog-word">ELFIN Market</p>
          <button
            type="button"
            className={savedOnly ? "catalog-icon is-on" : "catalog-icon"}
            aria-pressed={savedOnly}
            aria-label={t("catalog.saved")}
            onClick={() => setSavedOnly((value) => !value)}
          >
            <HeartIcon filled={savedOnly} />
          </button>
        </div>
        <label className="search catalog-search">
          <span className="search-icon" aria-hidden="true">
            <SearchIcon />
          </span>
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t("catalog.placeholder")}
            enterKeyHint="search"
            aria-label={t("catalog.search")}
          />
          {query ? (
            <button type="button" className="search-clear" aria-label={t("catalog.clear")} onClick={() => setQuery("")}>
              ×
            </button>
          ) : null}
        </label>
        <div className="cat-chips" role="tablist" aria-label={t("nav.label")}>
          {sections.map((item) => (
            <button
              key={item}
              type="button"
              role="tab"
              aria-selected={item === section}
              className={item === section ? "cat-chip is-on" : "cat-chip"}
              onClick={() => chooseSection(item)}
            >
              {sectionName(item, t)}
            </button>
          ))}
        </div>
        {section === "Жидкости" ? (
          <div className="cat-chips" role="tablist" aria-label={t("catalog.brandsLabel")}>
            {brandChoices.map((item) => (
              <button
                key={item}
                type="button"
                role="tab"
                aria-selected={item === brand}
                className={item === brand ? "cat-chip is-on" : "cat-chip"}
                onClick={() => setBrand(item)}
              >
                {item === "Все бренды" ? t("catalog.brands") : item}
              </button>
            ))}
          </div>
        ) : null}
      </div>

      {mode === "loading" ? <CatalogSkeleton /> : null}

      {mode === "error" ? (
        <EmptyState
          variant="connectionError"
          size="lg"
          title={t("catalog.failTitle")}
          description={t("catalog.failText")}
          primaryAction={{ label: t("catalog.refresh"), onClick: refreshCatalog }}
        />
      ) : null}

      {mode !== "error" && mode !== "loading" && catalogEmpty ? (
        <EmptyState
          variant="catalog"
          size="lg"
          title={t("catalog.emptyTitle")}
          description={t("catalog.emptyText")}
          primaryAction={{ label: t("catalog.refresh"), onClick: refreshCatalog }}
        />
      ) : null}

      {mode === "demo" ? <p className="catalog-demo">{t("catalog.demoNote")}</p> : null}

      {mode !== "error" && mode !== "loading" && !catalogEmpty && visible.length === 0 && !building ? (
        <EmptyState
          variant="search"
          size="sm"
          title={savedOnly ? t("catalog.noneSaved") : inStock && mode === "demo" ? t("catalog.noStock") : t("catalog.none")}
          description={savedOnly ? t("catalog.noneSavedText") : inStock && mode === "demo" ? t("catalog.noStockText") : t("catalog.noneText")}
          primaryAction={{ label: t("catalog.reset"), onClick: resetFilters }}
        />
      ) : null}

      {building ? (
        <div className="home-sets">
          <div className="sets-banner">
            <img src="/assets/home/sets-banner.jpg" alt={t("home.sets")} />
          </div>
          <SetBuilder pods={setPods} liquids={setLiquids} cartridges={setCartridges} cart={cart} onAdd={onAdd} />
        </div>
      ) : null}

      {showGrid && (mode === "demo" || mode === "live") ? (
        <section className="catalog-section">
          <div className="catalog-head">
            <h2 className="section-label">{t("header.catalog")}</h2>
            <button
              type="button"
              className={inStock ? "stock-toggle is-on" : "stock-toggle"}
              aria-pressed={inStock}
              onClick={() => setInStock((value) => !value)}
            >
              {t("catalog.byStock")}
            </button>
          </div>
          <ProductGrid items={visible} cart={cart} saved={saved} mode={mode} onAdd={onAdd} onOpen={onOpen} onToggle={toggleSaved} reduce={Boolean(reduce)} />
        </section>
      ) : null}
    </div>
  );
}

function ProductGrid({
  items,
  cart,
  saved,
  mode,
  onAdd,
  onOpen,
  onToggle,
  reduce,
}: {
  items: Product[];
  cart: Record<string, number>;
  saved: string[];
  mode: "demo" | "live";
  onAdd: (id: string) => void;
  onOpen: (id: string) => void;
  onToggle: (id: string) => void;
  reduce: boolean;
}) {
  const { t } = useI18n();
  const { theme } = useTheme();
  return (
    <motion.div className="shelf" initial={reduce ? false : "hidden"} animate="show" variants={cardList}>
      {items.map((item) => {
        const liked = saved.includes(item.id);
        const demo = mode === "demo";
        const chooseFlavor = !demo && item.variants.length > 1;
        const blocked = item.availability === "out" || item.preview;
        return (
          <motion.article
            key={item.id}
            className="product"
            data-card="catalog"
            data-kind={shopSection(item.category) === "Наборы" ? "set" : undefined}
            variants={cardItem}
            whileTap={reduce ? undefined : productTap}
            onClick={() => onOpen(item.id)}
          >
            <div className="product-art">
              <ProductArt item={item} theme={theme} />
              <motion.button
                type="button"
                className={liked ? "card-heart is-on" : "card-heart"}
                aria-pressed={liked}
                aria-label={liked ? t("catalog.savedOn") : t("catalog.savedOff")}
                whileTap={reduce ? undefined : { scale: 0.96 }}
                transition={tapSpring}
                onPointerDown={(event) => event.stopPropagation()}
                onClick={(event) => {
                  event.stopPropagation();
                  onToggle(item.id);
                }}
              >
                <HeartIcon filled={liked} />
              </motion.button>
            </div>
            <h3 className="product-name">{setNumberOf(item) ? t(`set.${setNumberOf(item)}.title`) : lineTitle(item)}</h3>
            <p className="product-flavor">{setNumberOf(item) ? t(`set.${setNumberOf(item)}.line`) : item.flavor}</p>
            <p className="product-price">
              <strong>{demo ? "—" : euro(item.price)}</strong>
              {!demo && item.oldPrice ? <s>{euro(item.oldPrice)}</s> : null}
            </p>
            <p className={demo ? "stock" : `stock stock-${item.availability}`}>{demo ? t("catalog.demo") : stockLine(t, item.availability, item.variants.reduce((sum, variant) => sum + variant.stock, 0))}</p>
            <motion.button
              type="button"
              className="btn btn-primary product-cta"
              disabled={!demo && !chooseFlavor && blocked}
              whileTap={reduce || (!demo && !chooseFlavor && blocked) ? undefined : productTap}
              transition={tapSpring}
              onClick={(event) => {
                event.stopPropagation();
                if (demo || chooseFlavor || blocked) onOpen(item.id);
                else onAdd(item.id);
              }}
            >
              {demo ? t("catalog.open") : chooseFlavor ? t("catalog.choose") : blocked ? t("catalog.out") : unitsFor(cart, item.id) ? t("catalog.inCart", { count: unitsFor(cart, item.id) }) : t("catalog.add")}
            </motion.button>
          </motion.article>
        );
      })}
    </motion.div>
  );
}

function ProductArt({ item, theme }: { item: Product; theme: "light" | "dark" }) {
  const number = setNumberOf(item);
  const src = number ? setShot(number, theme) : item.catalogImage;
  const { t } = useI18n();
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const image = useRef<HTMLImageElement>(null);
  useEffect(() => {
    setFailed(false);
    const node = image.current;
    if (node?.complete && node.naturalWidth > 0) setLoaded(true);
  }, [src]);
  if (!src || failed) {
    return (
      <span className="mark-fallback">
        <span className="mark" aria-hidden="true" />
        <span className="mark-note">{t("home.noPhoto")}</span>
      </span>
    );
  }
  return (
    <img
      ref={image}
      className={loaded ? "product-photo is-in" : "product-photo"}
      src={src}
      alt=""
      decoding="async"
      onLoad={() => setLoaded(true)}
      onError={() => setFailed(true)}
    />
  );
}

function CatalogSkeleton() {
  return (
    <div className="shelf" aria-hidden="true">
      {Array.from({ length: 4 }, (_, index) => (
        <div className="product skel-product" key={index}>
          <div className="product-art skel" />
          <div className="skel skel-line" />
          <div className="skel skel-line skel-line-short" />
        </div>
      ))}
    </div>
  );
}

function SearchIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
      <circle cx="11" cy="11" r="6.2" />
      <path d="M16 16.5 20 20.5" />
    </svg>
  );
}

function HeartIcon({ filled }: { filled: boolean }) {
  return (
    <svg viewBox="0 0 24 24" fill={filled ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.7">
      <path d="M12 19.2 5.4 12.8a3.8 3.8 0 0 1 5.4-5.4L12 8.6l1.2-1.2a3.8 3.8 0 0 1 5.4 5.4Z" />
    </svg>
  );
}
