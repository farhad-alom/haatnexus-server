import "dotenv/config";
import { ObjectId } from "mongodb";
import { db, connectToMongoDB } from "../config/db.js";
import {
  categoriesCollection,
  type CategoryDocument,
} from "../modules/categories/categories.model.js";
import type { ListingDocument } from "../modules/listings/listings.model.js";

interface SellerSummary {
  _id: ObjectId;
  name?: string;
  businessName?: string;
}

interface FeaturedPick {
  listing: ListingDocument;
  category: CategoryDocument;
  seller: string;
}

const listingsCollection = db.collection<ListingDocument>("listings");

// বেশি ছবি, views ও নতুন তারিখ অনুযায়ী সেরা listing বাছা হয়।
function compareListings(
  first: ListingDocument,
  second: ListingDocument,
): number {
  const imageDifference =
    (second.images?.length ?? 0) - (first.images?.length ?? 0);
  if (imageDifference !== 0) return imageDifference;

  const viewDifference = (second.views ?? 0) - (first.views ?? 0);
  if (viewDifference !== 0) return viewDifference;

  return second.createdAt.getTime() - first.createdAt.getTime();
}

// primary ranking-এ tie হলে seller, condition ও price level আলাদা রাখা হয়।
function compareDiversity(
  first: ListingDocument,
  second: ListingDocument,
  picks: FeaturedPick[],
  minimumPrice: number,
  maximumPrice: number,
): number {
  const priceRange = maximumPrice - minimumPrice || 1;
  const firstPriceLevel = Math.min(
    2,
    Math.floor(((first.price - minimumPrice) / priceRange) * 3),
  );
  const secondPriceLevel = Math.min(
    2,
    Math.floor(((second.price - minimumPrice) / priceRange) * 3),
  );
  const firstDuplicateScore =
    (picks.some((pick) => pick.listing.sellerId.equals(first.sellerId))
      ? 2
      : 0) +
    (picks.some((pick) => pick.listing.condition === first.condition) ? 1 : 0) +
    (picks.some(
      (pick) =>
        Math.min(
          2,
          Math.floor(((pick.listing.price - minimumPrice) / priceRange) * 3),
        ) === firstPriceLevel,
    )
      ? 2
      : 0);
  const secondDuplicateScore =
    (picks.some((pick) => pick.listing.sellerId.equals(second.sellerId))
      ? 2
      : 0) +
    (picks.some((pick) => pick.listing.condition === second.condition)
      ? 1
      : 0) +
    (picks.some(
      (pick) =>
        Math.min(
          2,
          Math.floor(((pick.listing.price - minimumPrice) / priceRange) * 3),
        ) === secondPriceLevel,
    )
      ? 2
      : 0);
  return firstDuplicateScore - secondDuplicateScore;
}

// প্রতিটি category-র active item থেকে সেরা একটি বাছা হয়।
async function findFeaturedPicks(): Promise<FeaturedPick[]> {
  const categories = await categoriesCollection
    .find({})
    .sort({ name: 1 })
    .toArray();
  const activeListings = await listingsCollection
    .find({ status: "active", isDeleted: { $ne: true } })
    .toArray();
  const sellerIds = [
    ...new Map(
      activeListings.map((listing) => [
        listing.sellerId.toString(),
        listing.sellerId,
      ]),
    ).values(),
  ];
  const sellers = await db
    .collection<SellerSummary>("users")
    .find(
      { _id: { $in: sellerIds } },
      { projection: { name: 1, businessName: 1 } },
    )
    .toArray();
  const sellerNames = new Map(
    sellers.map((seller) => [
      seller._id.toString(),
      seller.businessName || seller.name || "Unknown seller",
    ]),
  );
  const picks: FeaturedPick[] = [];
  const prices = activeListings.map((listing) => listing.price);
  const minimumPrice = prices.length ? Math.min(...prices) : 0;
  const maximumPrice = prices.length ? Math.max(...prices) : 0;

  for (const category of categories) {
    const candidates = activeListings
      .filter((listing) => listing.categoryId.equals(category._id))
      .sort((first, second) => {
        const rankingDifference = compareListings(first, second);
        if (rankingDifference !== 0) return rankingDifference;
        return compareDiversity(
          first,
          second,
          picks,
          minimumPrice,
          maximumPrice,
        );
      });
    const listing = candidates[0];
    if (!listing) {
      console.warn(`No active listing found for category: ${category.name}`);
      continue;
    }
    picks.push({
      listing,
      category,
      seller: sellerNames.get(listing.sellerId.toString()) || "Unknown seller",
    });
  }

  return picks;
}

// সব নির্বাচিত তথ্য update-এর আগে table-এ দেখানো হয়।
function printPicks(picks: FeaturedPick[]): void {
  console.table(
    picks.map(({ listing, category, seller }) => ({
      category: category.name,
      title: listing.title,
      price: `৳${new Intl.NumberFormat("en-BD").format(listing.price)}`,
      condition: listing.condition,
      seller,
      images: listing.images?.length ?? 0,
    })),
  );
  if (picks.length !== 6) {
    console.warn(
      `Expected 6 featured listings, but found ${picks.length} active categories.`,
    );
  }
}

// শুধু isFeatured বদলে বাছা ছয়টি item রেখে বাকি সব false করা হয়।
async function updateFeaturedListings(picks: FeaturedPick[]): Promise<void> {
  const selectedIds = picks.map(({ listing }) => listing._id);
  await listingsCollection.updateMany({}, { $set: { isFeatured: false } });
  if (selectedIds.length > 0) {
    await listingsCollection.updateMany(
      { _id: { $in: selectedIds } },
      { $set: { isFeatured: true } },
    );
  }
  console.log(
    `Featured ${selectedIds.length} listings. All other listings are unfeatured.`,
  );
}

// database connect, table output ও feature update ক্রমানুসারে চালানো হয়।
async function main(): Promise<void> {
  try {
    await connectToMongoDB();
    const picks = await findFeaturedPicks();
    printPicks(picks);
    await updateFeaturedListings(picks);
  } catch (error) {
    console.error(
      "Could not update featured listings",
      error instanceof Error ? error.message : "Unknown error",
    );
    process.exitCode = 1;
  } finally {
    await db.client.close();
  }
}

await main();
