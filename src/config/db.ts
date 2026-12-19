import "dotenv/config";
import { MongoClient } from "mongodb";

// MongoDB URI env theke neya hocche
const mongoUri = process.env.MONGODB_URI;

if (!mongoUri) {
  throw new Error("MONGODB_URI is missing in .env");
}

// MongoDB client toiri
const client = new MongoClient(mongoUri);

// Database connect korar function
export async function connectToMongoDB() {
  await client.connect();
  console.log("Connected to MongoDB");
  return client;
}

// HaatNexus database export
export const db = client.db("HaatNexus");
