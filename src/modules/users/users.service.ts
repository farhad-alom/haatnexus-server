import { ObjectId } from "mongodb";
import { usersCollection, type UpdateMeInput, type UserDocument } from "./users.model.js";

// আইডি দিয়ে ইউজার খুঁজে বের করা
export async function getUserById(userId: string): Promise<UserDocument | null> {
  if (!ObjectId.isValid(userId)) {
    return null;
  }

  return usersCollection.findOne({ _id: new ObjectId(userId) });
}

// নিজের প্রোফাইল তথ্য আপডেট করা (শুধু অনুমোদিত ফিল্ড)
export async function updateUserById(
  userId: string,
  role: string,
  updates: UpdateMeInput
): Promise<UserDocument | null> {
  if (!ObjectId.isValid(userId)) {
    return null;
  }

  const fieldsToSet: Partial<UserDocument> = {
    updatedAt: new Date(),
  };

  if (updates.name !== undefined) {
    fieldsToSet.name = updates.name;
  }
  if (updates.profileImage !== undefined) {
    fieldsToSet.profileImage = updates.profileImage;
  }
  if (updates.phone !== undefined) {
    fieldsToSet.phone = updates.phone;
  }
  if (updates.address !== undefined) {
    fieldsToSet.address = updates.address;
  }

  // শুধু বিক্রেতারাই ব্যবসার নাম ও বিবরণ আপডেট করতে পারবে
  if (role === "seller") {
    if (updates.businessName !== undefined) {
      fieldsToSet.businessName = updates.businessName;
    }
    if (updates.businessDescription !== undefined) {
      fieldsToSet.businessDescription = updates.businessDescription;
    }
  }

  const result = await usersCollection.findOneAndUpdate(
    { _id: new ObjectId(userId) },
    { $set: fieldsToSet },
    { returnDocument: "after" }
  );

  return result;
}
