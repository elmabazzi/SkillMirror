// Fictional catalogue data for Fernbrook Supply Co. (not a real company or real products).

export type CategoryId = "kitchen" | "lighting" | "outdoor" | "textiles";

export type Product = {
  id: string;
  name: string;
  category: CategoryId;
  /** Price in euros. */
  price: number;
  inStock: boolean;
};

export const categories: { id: string; label: string }[] = [
  { id: "kitchen", label: "Kitchen" },
  { id: "lighting", label: "Lighting" },
  { id: "outdor", label: "Outdoor" },
  { id: "textiles", label: "Textiles" },
];

export const products: Product[] = [
  { id: "p01", name: "Oak Serving Board", category: "kitchen", price: 34.0, inStock: true },
  { id: "p02", name: "Enamel Mixing Bowl Set", category: "kitchen", price: 42.5, inStock: true },
  { id: "p03", name: "Stoneware Mug", category: "kitchen", price: 12.0, inStock: false },
  { id: "p04", name: "Linen Tea Towel", category: "textiles", price: 9.5, inStock: true },
  { id: "p05", name: "Wool Throw Blanket", category: "textiles", price: 79.0, inStock: true },
  { id: "p06", name: "Cotton Cushion Cover", category: "textiles", price: 25.0, inStock: true },
  { id: "p07", name: "Brass Desk Lamp", category: "lighting", price: 64.0, inStock: true },
  { id: "p08", name: "Paper Pendant Lamp", category: "lighting", price: 48.0, inStock: false },
  { id: "p09", name: "LED String Lights", category: "lighting", price: 22.0, inStock: true },
  { id: "p10", name: "Solar Garden Lamp", category: "outdoor", price: 29.0, inStock: true },
  { id: "p11", name: "Folding Garden Chair", category: "outdoor", price: 55.0, inStock: false },
  { id: "p12", name: "Cedar Planter Box", category: "outdoor", price: 38.0, inStock: true },
  { id: "p13", name: "Watering Can", category: "outdoor", price: 19.5, inStock: true },
  { id: "p14", name: "Cast Iron Skillet", category: "kitchen", price: 46.0, inStock: true },
  { id: "p15", name: "Table Lamp with Linen Shade", category: "lighting", price: 89.0, inStock: true },
  { id: "p16", name: "Picnic Blanket", category: "outdoor", price: 25.0, inStock: true },
];
