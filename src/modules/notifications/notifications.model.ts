import type { ObjectId } from "mongodb";
import { db } from "../../config/db.js";

export interface NotificationDocument {
  _id: ObjectId;
  userId: ObjectId;
  type: string;
  message: string;
  link: string;
  isRead: boolean;
  createdAt: Date;
}

export const notificationsCollection =
  db.collection<NotificationDocument>("notifications");
