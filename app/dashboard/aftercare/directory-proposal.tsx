import { getAftercareDashboardUser } from "@/lib/protected-routing";
import { prisma } from "@/lib/prisma";
import { revalidatePath } from "next/cache";
const path = "/dashboard/aftercare?tab=account";
async function propose(form: FormData) {
  "use server";
  const actor = await getAftercareDashboardUser(path);
  if (
    !actor.orgId ||
    actor.role !== "aftercare_admin" ||
    actor.orgId.startsWith("system-unclaimed-")
  )
    throw Error("Administrator required");
  const read = (name: string) => String(form.get(name) || "").trim();
  const fields = {
    author: actor.id,
    displayName: read("name").slice(0, 150),
    description: read("description").slice(0, 2500),
    website: read("website") || null,
    logo: read("logo") || null,
  };
  if (
    !fields.displayName ||
    [fields.website, fields.logo].some((v) => v && !v.startsWith("https://"))
  )
    throw Error("Provide a name and HTTPS links.");
  await prisma.directoryProposal.upsert({
    where: { orgId: actor.orgId },
    create: { ...fields, orgId: actor.orgId },
    update: fields,
  });
  revalidatePath("/dashboard/aftercare");
}
export async function DirectoryProposal({ orgId }: { orgId: string }) {
  const org = await prisma.organization.findUniqueOrThrow({
    where: { id: orgId },
    select: { name: true, directory: true, directoryProposal: true },
  });
  const d = org.directoryProposal || org.directory;
  return (
    <details className="my-5 rounded-xl border p-4">
      <summary>
        Organization page{" "}
        {org.directoryProposal ? "· Changes awaiting review" : ""}
      </summary>
      <form className="mt-4 grid gap-3" action={propose}>
        <p>
          Staff will review your changes before publishing. Use public business
          details only.
        </p>
        <label>
          Public name
          <input
            className="block w-full rounded border p-2"
            name="name"
            defaultValue={d?.displayName || org.name}
            required
            maxLength={150}
          />
        </label>
        <label>
          Description
          <textarea
            className="block w-full rounded border p-2"
            name="description"
            defaultValue={d?.description}
            maxLength={2500}
          />
        </label>
        {(["website", "logo"] as const).map((k) => (
          <label key={k}>
            {k === "website" ? "Website" : "Logo URL"}
            <input
              className="block w-full rounded border p-2"
              type="url"
              pattern="https://.*"
              name={k}
              defaultValue={d?.[k] || ""}
            />
          </label>
        ))}
        <button className="rounded-xl bg-teal-800 p-3 text-white">
          Submit changes for review
        </button>
      </form>
    </details>
  );
}
