import { useState } from "react";
import { FilterPanel } from "./components/FilterPanel";
import { ProductList } from "./components/ProductList";
import { SearchBar } from "./components/SearchBar";
import { products } from "./data/products";
import { defaultFilters, filterProducts } from "./lib/filterProducts";

export function App() {
  const [query, setQuery] = useState(defaultFilters.query);
  const [category, setCategory] = useState(defaultFilters.category);
  const [inStockOnly, setInStockOnly] = useState(defaultFilters.inStockOnly);
  const [maxPrice, setMaxPrice] = useState(String(defaultFilters.maxPrice));

  const visible = filterProducts(products, {
    query,
    category,
    inStockOnly,
    maxPrice: Number(maxPrice),
  });

  return (
    <div className="page">
      <div className="header">
        <div className="header__logo">Fernbrook Supply Co.</div>
        <div className="header__tagline">Good things for home and garden</div>
      </div>
      <div className="layout">
        <FilterPanel
          category={category}
          onCategoryChange={setCategory}
          inStockOnly={inStockOnly}
          onInStockOnlyChange={setInStockOnly}
          maxPrice={maxPrice}
          onMaxPriceChange={setMaxPrice}
        />
        <div className="results">
          <SearchBar value={query} onChange={setQuery} />
          <ProductList products={visible} />
        </div>
      </div>
    </div>
  );
}
