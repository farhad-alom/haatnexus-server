import { ObjectId } from "mongodb";
import { createNotification } from "../notifications/notifications.service.js";
import { sendEmail } from "../../utils/sendEmail.js";
import {
  sellerApplicationsCollection,
  usersCollection,
  type CreateSellerApplicationInput,
  type SellerApplicationDocument,
  type SellerApplicationStatus,
  type SellerApplicationWithUser,
} from "./sellerApplications.model.js";

// ইউজারের কোনো pending আবেদন আছে কিনা চেক করা
export async function findPendingApplicationByUser(
  userId: string
): Promise<SellerApplicationDocument | null> {
  if (!ObjectId.isValid(userId)) {
    return null;
  }

  return sellerApplicationsCollection.findOne({
    userId: new ObjectId(userId),
    status: "pending",
  });
}

// নতুন সেলার আবেদন তৈরি করা
export async function createSellerApplication(
  input: CreateSellerApplicationInput
): Promise<SellerApplicationDocument> {
  const userObjectId = new ObjectId(input.userId);
  const doc: Omit<SellerApplicationDocument, "_id"> = {
    userId: userObjectId,
    businessName: input.businessName,
    businessDescription: input.businessDescription,
    nidOrDocument: input.nidOrDocument,
    status: "pending",
    createdAt: new Date(),
  };

  const result = await sellerApplicationsCollection.insertOne(doc as SellerApplicationDocument);

  // আগে rejected হয়ে থাকা seller আবার আবেদন করলে স্ট্যাটাস pending করা হবে
  await usersCollection.updateOne(
    { _id: userObjectId, role: "seller", sellerStatus: "rejected" },
    { $set: { sellerStatus: "pending", updatedAt: new Date() } }
  );

  return {
    _id: result.insertedId,
    ...doc,
  };
}

// নিজের সর্বশেষ সেলার আবেদন আনা
export async function getLatestApplicationByUser(
  userId: string
): Promise<SellerApplicationDocument | null> {
  if (!ObjectId.isValid(userId)) {
    return null;
  }

  return sellerApplicationsCollection.findOne(
    { userId: new ObjectId(userId) },
    { sort: { createdAt: -1 } }
  );
}

// অ্যাডমিনের জন্য সব সেলার আবেদন তালিকা আনা (ঐচ্ছিক status ফিল্টারসহ)
export async function getAllSellerApplications(
  status?: SellerApplicationStatus
): Promise<SellerApplicationWithUser[]> {
  const matchStage = status ? { status } : {};

  return sellerApplicationsCollection
    .aggregate<SellerApplicationWithUser>([
      { $match: matchStage },
      { $sort: { createdAt: -1 } },
      {
        $lookup: {
          from: "users",
          localField: "userId",
          foreignField: "_id",
          as: "applicantDocs",
          pipeline: [
            {
              $project: {
                name: 1,
                email: 1,
                profileImage: 1,
                role: 1,
                sellerStatus: 1,
              },
            },
          ],
        },
      },
      {
        $addFields: {
          applicant: { $arrayElemAt: ["$applicantDocs", 0] },
        },
      },
      {
        $project: {
          applicantDocs: 0,
        },
      },
    ])
    .toArray();
}

// আইডি দিয়ে একটি আবেদন খুঁজে বের করা
export async function findApplicationById(
  id: string
): Promise<SellerApplicationDocument | null> {
  if (!ObjectId.isValid(id)) {
    return null;
  }

  return sellerApplicationsCollection.findOne({ _id: new ObjectId(id) });
}

// অ্যাডমিন কর্তৃক আবেদন অনুমোদন (approve) করা
export async function approveSellerApplication(
  application: SellerApplicationDocument,
  adminId: string
): Promise<SellerApplicationDocument | null> {
  const now = new Date();
  const updatedApp = await sellerApplicationsCollection.findOneAndUpdate(
    { _id: application._id, status: "pending" },
    {
      $set: {
        status: "approved",
        reviewedBy: new ObjectId(adminId),
        reviewedAt: now,
        updatedAt: now,
      },
    },
    { returnDocument: "after" }
  );

  if (!updatedApp) {
    return null;
  }

  // ইউজারকে approved seller বানানো ও ব্যবসার তথ্য কপি করা
  await usersCollection.updateOne(
    { _id: application.userId },
    {
      $set: {
        role: "seller",
        sellerStatus: "approved",
        businessName: application.businessName,
        businessDescription: application.businessDescription,
        updatedAt: now,
      },
    }
  );

  await createNotification(
    application.userId,
    "Your seller application was approved",
    "/dashboard/seller",
  );
  // আবেদনের অনুমোদন applicant-কে email-এও জানানো হয়।
  try {
    const applicant = await usersCollection.findOne(
      { _id: application.userId },
      { projection: { email: 1 } },
    );
    if (applicant?.email) {
      await sendEmail(
        applicant.email,
        "Your HaatNexus seller application was approved",
        "<p>Your seller application was approved. You can now manage your seller account on HaatNexus.</p>",
      );
    }
  } catch {
    console.error("Seller approval email could not be prepared");
  }

  return updatedApp;
}

// অ্যাডমিন কর্তৃক আবেদন প্রত্যাখ্যান (reject) করা
export async function rejectSellerApplication(
  application: SellerApplicationDocument,
  adminId: string
): Promise<SellerApplicationDocument | null> {
  const now = new Date();
  const updatedApp = await sellerApplicationsCollection.findOneAndUpdate(
    { _id: application._id, status: "pending" },
    {
      $set: {
        status: "rejected",
        reviewedBy: new ObjectId(adminId),
        reviewedAt: now,
        updatedAt: now,
      },
    },
    { returnDocument: "after" }
  );

  if (!updatedApp) {
    return null;
  }

  // সাধারণ user হলে user-ই থাকবে; seller হিসেবে রেজিস্ট্রেশন করলে sellerStatus = rejected হবে
  await usersCollection.updateOne(
    { _id: application.userId, role: "seller" },
    {
      $set: {
        sellerStatus: "rejected",
        updatedAt: now,
      },
    }
  );

  await createNotification(
    application.userId,
    "Your seller application was rejected",
    "/dashboard/user/become-seller",
  );
  // আবেদনের প্রত্যাখ্যান applicant-কে email-এও জানানো হয়।
  try {
    const applicant = await usersCollection.findOne(
      { _id: application.userId },
      { projection: { email: 1 } },
    );
    if (applicant?.email) {
      await sendEmail(
        applicant.email,
        "Your HaatNexus seller application was rejected",
        "<p>Your seller application was not approved. Please review your information before applying again.</p>",
      );
    }
  } catch {
    console.error("Seller rejection email could not be prepared");
  }

  return updatedApp;
}
