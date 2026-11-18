import { authHandlers } from "@/server/auth/handlers";

export const GET = authHandlers.me;
export const PATCH = authHandlers.patchMe;
