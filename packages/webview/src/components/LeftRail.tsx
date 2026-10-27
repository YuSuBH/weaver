import { useGraphStore } from '../state/store';
import { categoryColour } from '../styles/palette';

/**
 * LeftRail – narrow sidebar listing file categories with colour swatches,
 * names, and counts. Clicking does nothing yet.
 */
export function LeftRail() {
  const categories = useGraphStore((s) => s.categories);
  const activeCategory = useGraphStore((s) => s.activeCategory);
  const setActiveCategory = useGraphStore((s) => s.setActiveCategory);

  return (
    <div className="left-rail">
      <h3 className="left-rail__heading">Categories</h3>
      <ul className="left-rail__list">
        {categories.map((cat, i) => (
          <li
            key={cat.category}
            className={`left-rail__item ${activeCategory === cat.category ? 'left-rail__item--active' : ''}`}
            onClick={() => setActiveCategory(activeCategory === cat.category ? null : cat.category)}
            role="button"
            tabIndex={0}
            onKeyDown={(event) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                setActiveCategory(activeCategory === cat.category ? null : cat.category);
              }
            }}
          >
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
