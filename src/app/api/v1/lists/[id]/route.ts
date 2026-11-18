import { resourceHandlers } from "@/server/api/resource-handlers";

export const GET = resourceHandlers.list;
export const PATCH = resourceHandlers.renameList;
export const DELETE = resourceHandlers.deleteList;
