import type { Db } from "mongodb";

// সব কালেকশনের ইনডেক্স এখানে তৈরি হবে
export async function createIndexes(db: Db): Promise<void> {
  await db.collection("categories").createIndex({ name: 1 }, { unique: true });
  await db.collection("sellerApplications").createIndex({ userId: 1, createdAt: -1 });
  await db.collection("listings").createIndex({ sellerId: 1 });
  await db.collection("listings").createIndex({ status: 1 });
  await db.collection("listings").createIndex({ title: "text", description: "text" });
  await db.collection("orders").createIndex({ buyerId: 1 });
  await db.collection("orders").createIndex({ sellerId: 1 });
  await db.collection("orders").createIndex({ listingId: 1 });
  await db.collection("orders").createIndex(
    { buyerId: 1, listingId: 1 },
    {
      unique: true,
      partialFilterExpression: { status: "pending", paymentStatus: "unpaid" },
    },
  );
}
