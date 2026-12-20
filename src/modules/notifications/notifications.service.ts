import { ObjectId } from "mongodb";
import {
  notificationsCollection,
  type NotificationDocument,
} from "./notifications.model.js";

// এক জায়গা থেকে notification document তৈরি করা হয়।
export async function createNotification(
  userId: string | ObjectId,
  message: string,
  link: string,
): Promise<NotificationDocument> {
  const ownerId =
    typeof userId === "string" ? new ObjectId(userId) : userId;
  const document: Omit<NotificationDocument, "_id"> = {
    userId: ownerId,
    type: "general",
    message,
    link,
    isRead: false,
    createdAt: new Date(),
  };
  const result = await notificationsCollection.insertOne(
    document as NotificationDocument,
  );
  return { _id: result.insertedId, ...document };
}

export async function getMyNotifications(
  userIdText: string,
): Promise<NotificationDocument[]> {
  return notificationsCollection
    .find({ userId: new ObjectId(userIdText) })
    .sort({ createdAt: -1 })
    .toArray();
}

export async function markNotificationRead(
  idText: string,
  userIdText: string,
): Promise<boolean> {
  if (!ObjectId.isValid(idText) || !ObjectId.isValid(userIdText)) {
    return false;
  }
  const result = await notificationsCollection.updateOne(
    { _id: new ObjectId(idText), userId: new ObjectId(userIdText) },
    { $set: { isRead: true } },
  );
  return result.modifiedCount === 1;
}

export async function markAllNotificationsRead(
  userIdText: string,
): Promise<void> {
  await notificationsCollection.updateMany(
    { userId: new ObjectId(userIdText), isRead: false },
    { $set: { isRead: true } },
  );
}
