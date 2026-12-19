import type { Db } from "mongodb";

// সব কালেকশনের ইনডেক্স এখানে তৈরি হবে
export async function createIndexes(db: Db): Promise<void> {
  await db.collection("categories").createIndex({ name: 1 }, { unique: true });
  await db.collection("sellerApplications").createIndex({ userId: 1, createdAt: -1 });
}
