import { useGraphStore } from './store.ts';
import { categoryColour } from './palette.ts';

/**
 * LeftRail – narrow sidebar listing file categories with colour swatches,
 * names, and counts. Clicking does nothing yet.
 */
export function LeftRail() {
  const categories = useGraphStore((s) => s.categories);

  return (
    <div className="left-rail">
      <h3 className="left-rail__heading">Categories</h3>
      <ul className="left-rail__list">
        {categories.map((cat, i) => (
          <li key={cat.category} className="left-rail__item">
            <span
              className="left-rail__swatch"
              style={{ backgroundColor: categoryColour(i) }}
            />
            <span className="left-rail__name">{cat.category}</span>
            <span className="left-rail__count">{cat.count}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
