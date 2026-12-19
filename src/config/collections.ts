import type { Db } from "mongodb";

// সব কালেকশনের ইনডেক্স এখানে তৈরি হবে
export async function createIndexes(db: Db): Promise<void> {
  // উদাহরণ (পরে যোগ হবে): await db.collection("categories").createIndex({ name: 1 }, { unique: true });
}
