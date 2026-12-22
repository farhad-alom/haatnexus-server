import "dotenv/config";
import { db, connectToMongoDB } from "../config/db.js";

// সব manual pin বন্ধ করে automatic featured mode চালু করা হয়।
async function main(): Promise<void> {
  try {
    await connectToMongoDB();
    const result = await db
      .collection("listings")
      .updateMany({}, { $set: { isFeatured: false } });
    console.log(`Cleared featured pins on ${result.modifiedCount} listings.`);
  } catch (error) {
    console.error(
      "Could not clear featured pins",
      error instanceof Error ? error.message : "Unknown error",
    );
    process.exitCode = 1;
  } finally {
    await db.client.close();
  }
}

await main();
