import { defaultModelId, listModels } from "@/server/models";

export const dynamic = "force-dynamic";
export const GET = async () => Response.json({ models: await listModels(), default: await defaultModelId() });
