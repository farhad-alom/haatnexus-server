import type { Request, Response } from "express";
import { ObjectId } from "mongodb";
import { sendResponse } from "../../utils/sendResponse.js";
import {
  getMyNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from "./notifications.service.js";

export async function handleGetMyNotifications(req: Request, res: Response) {
  try {
    const notifications = await getMyNotifications(req.user!.id);
    return sendResponse(res, 200, true, "Notifications retrieved", notifications);
  } catch {
    return sendResponse(res, 500, false, "Failed to retrieve notifications");
  }
}

export async function handleMarkNotificationRead(req: Request, res: Response) {
  const id = typeof req.params.id === "string" ? req.params.id : "";
  if (!ObjectId.isValid(id)) {
    return sendResponse(res, 400, false, "Invalid notification id");
  }
  try {
    const updated = await markNotificationRead(id, req.user!.id);
    if (!updated) {
      return sendResponse(res, 404, false, "Notification not found");
    }
    return sendResponse(res, 200, true, "Notification marked as read");
  } catch {
    return sendResponse(res, 500, false, "Failed to update notification");
  }
}

export async function handleMarkAllNotificationsRead(
  req: Request,
  res: Response,
) {
  try {
    await markAllNotificationsRead(req.user!.id);
    return sendResponse(res, 200, true, "All notifications marked as read");
  } catch {
    return sendResponse(res, 500, false, "Failed to update notifications");
  }
}
