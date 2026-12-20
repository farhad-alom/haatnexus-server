import { MongoServerError, ObjectId } from "mongodb";
import {
  reviewsCollection,
  reviewOrdersCollection,
  type PublicReview,
  type ReviewDocument,
} from "./reviews.model.js";

export type CreateReviewResult =
  | { kind: "created"; review: ReviewDocument }
  | { kind: "order-not-found" }
  | { kind: "forbidden" }
  | { kind: "not-delivered" }
  | { kind: "duplicate" };

// delivered, buyer-owned order-ই একটি review লিখতে পারে।
export async function createReview(
  reviewerIdText: string,
  orderIdText: string,
  rating: number,
  comment: string,
): Promise<CreateReviewResult> {
  const reviewerId = new ObjectId(reviewerIdText);
  const orderId = new ObjectId(orderIdText);
  const order = await reviewOrdersCollection.findOne({ _id: orderId });

  if (!order) {
    return { kind: "order-not-found" };
  }
  if (!new ObjectId(order.buyerId.toString()).equals(reviewerId)) {
    return { kind: "forbidden" };
  }
  if (order.status !== "delivered") {
    return { kind: "not-delivered" };
  }

  const existing = await reviewsCollection.findOne({ orderId });
  if (existing) {
    return { kind: "duplicate" };
  }

  const now = new Date();
  const document: Omit<ReviewDocument, "_id"> = {
    orderId,
    reviewerId,
    sellerId: new ObjectId(order.sellerId.toString()),
    listingId: new ObjectId(order.listingId.toString()),
    rating,
    comment,
    createdAt: now,
  };

  try {
    const result = await reviewsCollection.insertOne(document as ReviewDocument);
    return {
      kind: "created",
      review: { _id: result.insertedId, ...document },
    };
  } catch (error) {
    if (error instanceof MongoServerError && error.code === 11000) {
      return { kind: "duplicate" };
    }
    throw error;
  }
}

// reviewer-এর নিজের review newest-first আনা হয়।
export async function getMyReviews(
  reviewerIdText: string,
): Promise<ReviewDocument[]> {
  return reviewsCollection
    .find({ reviewerId: new ObjectId(reviewerIdText) })
    .sort({ createdAt: -1 })
    .toArray();
}

// public seller review response-এ reviewer name এবং image যোগ করা হয়।
export async function getSellerReviews(
  sellerIdText: string,
): Promise<PublicReview[]> {
  if (!ObjectId.isValid(sellerIdText)) {
    return [];
  }

  const result = await reviewsCollection
    .aggregate<PublicReview>([
      { $match: { sellerId: new ObjectId(sellerIdText) } },
      { $sort: { createdAt: -1 } },
      {
        $lookup: {
          from: "users",
          localField: "reviewerId",
          foreignField: "_id",
          pipeline: [
            { $project: { name: 1, profileImage: 1 } },
          ],
          as: "reviewerDocuments",
        },
      },
      {
        $set: {
          reviewer: {
            $let: {
              vars: { reviewer: { $arrayElemAt: ["$reviewerDocuments", 0] } },
              in: {
                $cond: [
                  { $eq: ["$$reviewer", null] },
                  null,
                  {
                    _id: "$$reviewer._id",
                    name: "$$reviewer.name",
                    image: "$$reviewer.profileImage",
                  },
                ],
              },
            },
          },
        },
      },
      { $unset: "reviewerDocuments" },
    ])
    .toArray();
  return result;
}

// homepage testimonials-এর জন্য newest public review আনা হয়।
export async function getLatestReviews(): Promise<PublicReview[]> {
  return reviewsCollection
    .aggregate<PublicReview>([
      { $sort: { createdAt: -1 } },
      { $limit: 10 },
      {
        $lookup: {
          from: "users",
          localField: "reviewerId",
          foreignField: "_id",
          pipeline: [{ $project: { name: 1, profileImage: 1 } }],
          as: "reviewerDocuments",
        },
      },
      {
        $lookup: {
          from: "listings",
          localField: "listingId",
          foreignField: "_id",
          pipeline: [{ $project: { title: 1 } }],
          as: "listingDocuments",
        },
      },
      {
        $set: {
          reviewer: {
            $let: {
              vars: { reviewer: { $arrayElemAt: ["$reviewerDocuments", 0] } },
              in: {
                $cond: [
                  { $eq: ["$$reviewer", null] },
                  null,
                  {
                    _id: "$$reviewer._id",
                    name: "$$reviewer.name",
                    image: "$$reviewer.profileImage",
                  },
                ],
              },
            },
          },
          listing: { $arrayElemAt: ["$listingDocuments", 0] },
        },
      },
      { $unset: ["reviewerDocuments", "listingDocuments"] },
    ])
    .toArray();
}

// admin-এর জন্য সব review newest-first আনা হয়।
export async function getAllReviews(): Promise<ReviewDocument[]> {
  return reviewsCollection.find().sort({ createdAt: -1 }).toArray();
}

// admin review id দিয়ে abusive review মুছে ফেলতে পারে।
export async function deleteReview(idText: string): Promise<boolean> {
  if (!ObjectId.isValid(idText)) {
    return false;
  }
  const result = await reviewsCollection.deleteOne({
    _id: new ObjectId(idText),
  });
  return result.deletedCount === 1;
}
