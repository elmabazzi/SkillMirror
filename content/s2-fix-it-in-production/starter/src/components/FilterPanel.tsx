import { categories } from "../data/products";

type FilterPanelProps = {
  category: string;
  onCategoryChange: (category: string) => void;
  inStockOnly: boolean;
  onInStockOnlyChange: (value: boolean) => void;
  maxPrice: string;
  onMaxPriceChange: (value: string) => void;
};

export function FilterPanel(props: FilterPanelProps) {
  const options = [{ id: "all", label: "All" }, ...categories];

  return (
    <div className="filters">
      <div className="filters__title">Category</div>
      <div className="chips">
        {options.map((option) => (
          <span
            key={option.id}
            className={props.category === option.id ? "chip chip--active" : "chip"}
            onClick={() => props.onCategoryChange(option.id)}
          >
            {option.label}
          </span>
        ))}
      </div>

      <label className="filters__check">
        <input
          type="checkbox"
          checked={props.inStockOnly}
          onChange={(event) => props.onInStockOnlyChange(event.target.checked)}
        />
        In stock only
      </label>

      <div className="filters__title">Max price (€)</div>
      <input
        className="filters__price"
        type="number"
        min="0"
        value={props.maxPrice}
        onChange={(event) => props.onMaxPriceChange(event.target.value)}
      />
    </div>
  );
}
