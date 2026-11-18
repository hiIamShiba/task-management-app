import { resourceHandlers } from "@/server/api/resource-handlers";

export const GET = resourceHandlers.task;
export const PATCH = resourceHandlers.editTask;
export const DELETE = resourceHandlers.deleteTask;
