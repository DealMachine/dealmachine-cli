/**
 * Recipes command: list the app's quick filters as ready-made searches (APP-28438)
 */

import chalk from 'chalk';

import { apiRequest } from '../lib/client.js';
import { printJson, printHeader, printTable, truncate, createSpinner } from '../lib/output.js';

interface RecipeFilter {
  filter_id: string;
  operator: string;
  value: unknown;
}

interface Recipe {
  recipe_id: string;
  name: string;
  description: string;
  source_type: string;
  section: string | null;
  premium: boolean;
  filters: RecipeFilter[];
}

interface RecipesResponse {
  data: Recipe[];
}

function filterText(filter: RecipeFilter): string {
  return `${filter.filter_id} ${filter.operator} ${JSON.stringify(filter.value)}`;
}

export async function recipes(options: {
  sourceType?: string;
  search?: string;
  json?: boolean;
}): Promise<void> {
  const query: Record<string, string> = {};
  if (options.sourceType) query.source_type = options.sourceType;
  if (options.search) query.search = options.search;

  const spinner = createSpinner('Fetching recipes...').start();
  const data = await apiRequest<RecipesResponse>('/filters/recipes', { query });
  spinner.stop();

  if (options.json) {
    printJson(data);
    return;
  }

  printHeader('Search Recipes');
  console.log(
    chalk.dim("  Copy a recipe's filters into a search, count or export as they are.")
  );
  console.log();

  if (data.data.length === 0) {
    console.log(chalk.dim('  No recipes for this search.'));
    console.log();
    return;
  }

  const rows = data.data.map((recipe) => ({
    recipe_id: recipe.recipe_id,
    name: truncate(recipe.name, 28),
    source: recipe.source_type,
    premium: recipe.premium ? 'Premium' : '',
    filters: truncate(recipe.filters.map(filterText).join('; '), 60),
  }));
  printTable(rows, ['recipe_id', 'name', 'source', 'premium', 'filters']);
  console.log();
}
