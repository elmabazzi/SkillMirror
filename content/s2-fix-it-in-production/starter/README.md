# Fernbrook Supply Co. — product catalogue

The shop's product list with search and filters. Fernbrook Supply Co., its products
and its people are fictional: this is the starter project of the SkillMirror
simulation "S2 — Fix It in Production".

## Run it

You need Node.js 22.12 or newer.

```
npm install
npm run dev      # opens the shop at http://localhost:5173
npm test         # runs the tests once
npm run build    # type-checks and builds
```

## Where things are

| File | What it does |
|---|---|
| `src/App.tsx` | The page: keeps the filter values and shows the results |
| `src/lib/filterProducts.ts` | Decides which products match the search and filters |
| `src/lib/filterProducts.test.ts` | Tests for `filterProducts` (Vitest) |
| `src/components/SearchBar.tsx` | The search box |
| `src/components/FilterPanel.tsx` | Category, "In stock only" and max price |
| `src/components/ProductList.tsx` | The result count and the product cards |
| `src/data/products.ts` | The fictional product catalogue and categories |
| `src/App.css` | Styles |

Read the brief in SkillMirror for the ticket and what to hand in.
