import { z } from "zod";
import type { SearchCatalog, schemaForCatalog } from "./interpret";
import type { MarciSearch } from "./search";

// Evidence is used only during interpretation. URLs and saved filters still
// contain the original catalog labels, never the model's quotes.
export function groundedTreatmentSchema(
  base: ReturnType<typeof schemaForCatalog>,
  catalog: SearchCatalog,
) {
  const labels = [
    ...new Set(
      Object.values(catalog).flatMap((options) => options.levelOfCare),
    ),
  ];
  return base.extend({
    levelOfCare: z
      .array(
        z.object({
          label: (labels.length
            ? z.enum(labels as [string, ...string[]])
            : z.string()
          )
            .nullable()
            .describe(
              "Use null for a broad category. Choose a catalog label only for an explicit request for that particular service or intensity.",
            ),
          phrase: z
            .string()
            .describe(
              "Exact words describing the requested care in the original search.",
            ),
        }),
      )
      .max(labels.length ? 10 : 0)
      .describe(
        "Identify requested care by meaning. Leave empty when no service or category is requested.",
      ),
  });
}

type Draft = z.infer<ReturnType<typeof groundedTreatmentSchema>>;

function normalize(text: string) {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

export function resolveTreatmentChoices(
  input: string,
  draft: Draft,
): MarciSearch {
  const original = " " + normalize(input) + " ";
  const levelOfCare = new Set<string>();
  let needsClarification = draft.needsClarification;
  for (const choice of draft.levelOfCare) {
    if (choice.label === null) continue;
    const phrase = normalize(choice.phrase);
    if (!phrase || !original.includes(" " + phrase + " ")) {
      needsClarification = true;
      continue;
    }
    levelOfCare.add(choice.label);
  }
  return { ...draft, levelOfCare: [...levelOfCare], needsClarification };
}
