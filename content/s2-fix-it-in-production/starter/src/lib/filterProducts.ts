import type { Product } from "../data/products";

export type ProductFilters = {
  /** Text typed in the search box. */
  query: string;
  /** A category id, or "all". */
  category: string;
  inStockOnly: boolean;
  /** Highest price in euros, or null for no limit. */
  maxPrice: number | null;
};

export const defaultFilters: ProductFilters = {
  query: "",
  category: "all",
  inStockOnly: false,
  maxPrice: 200,
};

/** Returns the products that match every active filter, in catalogue order. */
export function filterProducts(products: Product[], filters: ProductFilters): Product[] {
  return products.filter((product) => {
    if (filters.query && !product.name.includes(filters.query)) {
      return false;
    }
    if (filters.category !== "all" && product.category !== filters.category) {
      return false;
    }
    if (filters.inStockOnly ? product.inStock : false) {
      return false;
    }
    if (filters.maxPrice !== null && product.price >= filters.maxPrice) {
      return false;
    }
    return true;
  });
}
