import { describe, expect, test } from "vitest";
import { products } from "../data/products";
import { defaultFilters, filterProducts } from "./filterProducts";

describe("filterProducts", () => {
  test("shows every product when no filter is used", () => {
    const result = filterProducts(products, { ...defaultFilters, maxPrice: null });
    expect(result).toHaveLength(products.length);
  });

  test("finds a product by its name", () => {
    const result = filterProducts(products, { ...defaultFilters, query: "Skillet" });
    expect(result.map((p) => p.name)).toEqual(["Cast Iron Skillet"]);
  });
});
