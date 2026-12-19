import type { Request, Response } from "express";
import { sendResponse } from "../utils/sendResponse.js";

// অজানা রুটের জন্য 404 JSON রেসপন্স
export function notFound(req: Request, res: Response) {
  return sendResponse(res, 404, false, "Route not found");
}
