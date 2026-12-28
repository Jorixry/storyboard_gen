import { GenericVideoPromptAdapter } from "@/adapters/video-prompts/generic";
import { SeedanceVideoPromptAdapter } from "@/adapters/video-prompts/seedance";
import { loadRealContent } from "./content-test-utils";

export async function loadRealAdapters() {
  const { adapterConfigs } = await loadRealContent();
  const generic = adapterConfigs.find((config) => config.id === "generic_video");
  const target = adapterConfigs.find((config) => config.id === "seedance_video");
  if (!generic || !target)
    throw new Error("Missing generic or Seedance config in content/adapters");
  return {
    generic: new GenericVideoPromptAdapter(generic),
    target: new SeedanceVideoPromptAdapter(target),
  };
}
