/**
 * Development fixture resolution for the static director stage (Prompt 3 /
 * Phase 1 Day 3).
 *
 * The caller supplies both the templates and the statuses visible in this preview.
 */
import { defaultShotStateIdFactory, type ShotStateIdFactory } from "@/domain/ids";
import type { ShotState } from "@/domain/shot-state";
import { createShotStateFromTemplate } from "@/domain/shot-state";
import type { ShotTemplate, ReviewStatus } from "@/domain/shot-template";
import { loadDevelopmentTemplates } from "@/content/loader";

export interface DevelopmentFixtureOptions {
  /** Template to load for the stage; must be reachable through the opt-in. */
  templateId: string;
  /** Explicit statuses, mirroring DevelopmentLoadOptions. */
  includeStatuses: readonly ReviewStatus[];
  /**
   * Deterministic ID factory override for tests (e.g. a shared sequence
   * factory). The default generates a unique UUIDv4 per load, matching the
   * canonical rule that every template load creates a fresh ShotState ID.
   */
  generateId?: ShotStateIdFactory;
}

export interface DevelopmentFixture {
  template: ShotTemplate;
  shotState: ShotState;
  isDirectorApproved: boolean;
}

export class FixtureTemplateNotLoadableError extends Error {
  constructor(
    readonly templateId: string,
    readonly includeStatuses: readonly ReviewStatus[],
  ) {
    super(
      `development fixture "${templateId}" is not loadable with includeStatuses=[${includeStatuses.join(", ")}]; ` +
        "engineering_ready content requires an explicit opt-in",
    );
    this.name = "FixtureTemplateNotLoadableError";
  }
}

export function resolveDevelopmentFixture(
  templates: readonly ShotTemplate[],
  options: DevelopmentFixtureOptions,
): DevelopmentFixture {
  const loadable = loadDevelopmentTemplates(templates, {
    includeStatuses: options.includeStatuses,
  });
  const template = loadable.find((candidate) => candidate.id === options.templateId);
  if (template === undefined) {
    throw new FixtureTemplateNotLoadableError(options.templateId, options.includeStatuses);
  }
  const generateId = options.generateId ?? defaultShotStateIdFactory;
  return {
    template,
    shotState: createShotStateFromTemplate(template, { generateId }),
    isDirectorApproved: template.reviewStatus === "approved",
  };
}
