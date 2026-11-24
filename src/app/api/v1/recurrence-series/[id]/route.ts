import { resourceHandlers } from "@/server/api/resource-handlers";

export const GET = resourceHandlers.series;
export const PATCH = resourceHandlers.editSeries;
export const DELETE = resourceHandlers.deleteSeries;
