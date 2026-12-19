import { createIndexes } from "../config/collections.js";
import { connectToMongoDB, db } from "../config/db.js";

interface SeedCategoryItem {
  name: string;
  description: string;
  image: string;
}

// প্রারম্ভিক ৬টি ক্যাটাগরির তালিকা
const INITIAL_CATEGORIES: SeedCategoryItem[] = [
  {
    name: "Electronics",
    description: "Pre-owned laptops, smartphones, cameras, audio gear, and accessories.",
    image:
      "https://images.unsplash.com/photo-1498049794561-7780e7231661?auto=format&fit=crop&w=800&q=80",
  },
  {
    name: "Furniture",
    description: "Quality second-hand sofas, study desks, chairs, shelves, and home decor.",
    image:
      "https://images.unsplash.com/photo-1555041469-a586c61ea9bc?auto=format&fit=crop&w=800&q=80",
  },
  {
    name: "Vehicles",
    description: "Used motorcycles, bicycles, scooters, cars, and automotive parts.",
    image:
      "https://images.unsplash.com/photo-1533473359331-0135ef1b58bf?auto=format&fit=crop&w=800&q=80",
  },
  {
    name: "Books",
    description: "Academic textbooks, novels, comics, and collectible pre-loved editions.",
    image:
      "https://images.unsplash.com/photo-1512820790803-83ca734da794?auto=format&fit=crop&w=800&q=80",
  },
  {
    name: "Fashion",
    description: "Gently used clothing, footwear, watches, bags, and vintage style pieces.",
    image:
      "https://images.unsplash.com/photo-1445205170230-053b83016050?auto=format&fit=crop&w=800&q=80",
  },
  {
    name: "Home Appliances",
    description: "Tested refrigerators, microwaves, fans, blenders, and everyday appliances.",
    image:
      "https://images.unsplash.com/photo-1556911220-bff31c812dba?auto=format&fit=crop&w=800&q=80",
  },
];

// ক্যাটাগরি সিড করার ফাংশন (দুইবার চালালেও ডুপ্লিকেট হবে না)
async function seedCategories() {
  const client = await connectToMongoDB();

  try {
    await createIndexes(db);
    const collection = db.collection("categories");

    let insertedCount = 0;

    for (const item of INITIAL_CATEGORIES) {
      const result = await collection.updateOne(
        { name: item.name },
        {
          $setOnInsert: {
            name: item.name,
            description: item.description,
            image: item.image,
            isActive: true,
            createdAt: new Date(),
          },
        },
        { upsert: true }
      );

      if (result.upsertedCount > 0) {
        insertedCount += 1;
      }
    }

    console.log(
      `Categories seed complete. Inserted: ${insertedCount}, Already existed: ${INITIAL_CATEGORIES.length - insertedCount}`
    );
  } finally {
    await client.close();
  }
}

seedCategories().catch((error) => {
  console.error("Failed to seed categories:", error);
  process.exit(1);
});
