import { LAUNCH_RECIPES, type LaunchRecipe } from "@/features/launchpad/model/recipes";

export function LaunchRecipes({
  activeId,
  disabled,
  onSelect,
}: {
  activeId: string | null;
  disabled: boolean;
  onSelect: (recipe: LaunchRecipe) => void;
}) {
  return (
    <section className="launchpad-recipes" aria-label="创作预设">
      {LAUNCH_RECIPES.map((recipe) => (
        <button
          type="button"
          key={recipe.id}
          aria-label={recipe.label}
          aria-pressed={activeId === recipe.id}
          disabled={disabled}
          onClick={() => onSelect(recipe)}
        >
          <div className="launchpad-recipe-head">
            <span className={`feature-icon tone-${recipe.tone}`} aria-hidden="true">
              <recipe.icon size={18} weight="duotone" />
            </span>
            <small className="launchpad-recipe-badge">{recipe.badge}</small>
          </div>
          <strong>{recipe.label}</strong>
          <small className="launchpad-recipe-desc">{recipe.desc}</small>
        </button>
      ))}
    </section>
  );
}
