import type { Product } from "../data/products";

type ProductListProps = {
  products: Product[];
};

const euro = new Intl.NumberFormat("en-IE", { style: "currency", currency: "EUR" });

export function ProductList({ products }: ProductListProps) {
  return (
    <div className="products">
      <div className="products__count">{products.length} products</div>
      <div className="products__grid">
        {products.map((product) => (
          <div key={product.id} className="card">
            <div className="card__name">{product.name}</div>
            <div className="card__price">{euro.format(product.price)}</div>
            <div className={product.inStock ? "card__stock" : "card__stock card__stock--out"}>
              {product.inStock ? "In stock" : "Out of stock"}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
