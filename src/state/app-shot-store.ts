/**
 * The application-wide canonical shot-state store singleton.
 *
 * Unit tests never import this module; they build stores from
 * createShotStore with injected fixtures.
 */
import { COMPILED_SHOT_TEMPLATES } from "@/content/compiled-content";
import { DEVELOPMENT_PREVIEW } from "@/content/loader";

import { createShotStore } from "./shot-store";

export const appShotStore = createShotStore({
  templates: COMPILED_SHOT_TEMPLATES,
  ...DEVELOPMENT_PREVIEW,
});
