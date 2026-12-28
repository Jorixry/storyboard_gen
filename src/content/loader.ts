/**
 * Production/test template-loading boundary.
 *
 * - `loadProductionTemplates` is the only production-facing entry. It returns
 *   exclusively `reviewStatus === "approved"` templates.
 * - `loadDevelopmentTemplates` is the explicit opt-in for tests and clearly
 *   labeled development APIs: the caller must name the non-production
 *   statuses it wants; nothing is included implicitly.
 *
 * The review-status boundary must not be bypassed through environment
 * variables, implicit defaults or UI flags. Templates are treated as
 * immutable shared data; the loaders return new arrays, not copies of the
 * template objects themselves.
 */
import type { ReviewStatus } from "@/domain/shot-template";

/** Anything with a template identity and review status (legacy views, format-2 templates, composites). */
interface Reviewed {
  id: string;
  reviewStatus: ReviewStatus;
}

export function isProductionLoadable(template: Reviewed): boolean {
  return template.reviewStatus === "approved";
}

/** Production-facing loader: only director-approved templates, sorted by id. */
export function loadProductionTemplates<T extends Reviewed>(templates: readonly T[]): T[] {
  return templates.filter(isProductionLoadable).sort(byTemplateId);
}

export interface DevelopmentLoadOptions {
  /**
   * Explicitly declared statuses to include. There is no implicit default:
   * an omitted or empty list loads nothing, and `engineering_ready` content
   * only loads when it is named here by a test or development API.
   */
  includeStatuses: readonly ReviewStatus[];
}

/** Explicit opt-in shared by the creator preview, legacy studio and director fixture. */
export const DEVELOPMENT_PREVIEW = {
  includeStatuses: ["engineering_ready", "approved"],
} as const satisfies DevelopmentLoadOptions;

/** Development/test loader: explicit opt-in only, sorted by id. */
export function loadDevelopmentTemplates<T extends Reviewed>(
  templates: readonly T[],
  options: DevelopmentLoadOptions,
): T[] {
  const included = new Set(options.includeStatuses);
  return templates.filter((template) => included.has(template.reviewStatus)).sort(byTemplateId);
}

function byTemplateId(a: Reviewed, b: Reviewed): number {
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}
