import { fail } from "@/server/http";
import { addVaultEntry, importVaultEntries, listVault, removeVaultEntry, updateVaultEntry } from "@/server/vault";

export const dynamic = "force-dynamic";

/** Entries with their field names and which bots may use them. Values never leave the server. */
export const GET = () => Response.json({ entries: listVault() });

/** A new entry, or `{ import: rows, bots }` for a CSV import (the file itself is parsed in the browser). */
export async function POST(req: Request) {
  try {
    const body = (await req.json()) as Parameters<typeof addVaultEntry>[0] & { import?: Parameters<typeof importVaultEntries>[0] };
    if (Array.isArray(body.import)) {
      const result = importVaultEntries(body.import, body.bots);
      return Response.json({ entries: listVault(), ...result });
    }
    addVaultEntry(body);
    return Response.json({ entries: listVault() });
  } catch (e) {
    return fail(e);
  }
}

/** `{ id, label?, sites?, hint?, bots?, fields? }`: blank fields keep their saved value. */
export async function PATCH(req: Request) {
  try {
    const { id, ...patch } = (await req.json()) as { id?: string } & Parameters<typeof updateVaultEntry>[1];
    if (!id) throw new Error("id is required");
    updateVaultEntry(id, patch);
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
