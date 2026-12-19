import { connectToMongoDB, db } from "../config/db.js";

// CLI থেকে ইমেইল নিয়ে ইউজারকে admin বানানোর স্ক্রিপ্ট
async function makeAdmin() {
  const emailArg = process.argv[2];

  if (!emailArg || !emailArg.trim()) {
    console.error("Usage: npm run make-admin -- <email>");
    process.exit(1);
  }

  const email = emailArg.trim().toLowerCase();
  const client = await connectToMongoDB();

  try {
    const result = await db.collection("users").findOneAndUpdate(
      { email },
      { $set: { role: "admin", updatedAt: new Date() } },
      { returnDocument: "after" }
    );

    if (!result) {
      console.error(`User not found with email: ${email}`);
      process.exitCode = 1;
      return;
    }

    console.log(`Updated ${email} to role: admin (id: ${result._id.toString()})`);
  } finally {
    await client.close();
  }
}

makeAdmin().catch((error) => {
  console.error("Failed to promote user to admin:", error);
  process.exit(1);
});
