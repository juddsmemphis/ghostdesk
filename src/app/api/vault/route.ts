import { fail } from "@/server/http";
import { addVaultEntry, listVault, removeVaultEntry } from "@/server/vault";

export const dynamic = "force-dynamic";

/** Entries with their field names. Values never leave the server. */
export const GET = () => Response.json({ entries: listVault() });

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as Parameters<typeof addVaultEntry>[0];
    addVaultEntry(body);
    return Response.json({ entries: listVault() });
  } catch (e) {
    return fail(e);
  }
}

export async function DELETE(req: Request) {
  try {
    const id = new URL(req.url).searchParams.get("id");
    if (!id) throw new Error("id is required");
    removeVaultEntry(id);
    return Response.json({ entries: listVault() });
  } catch (e) {
    return fail(e);
  }
}
