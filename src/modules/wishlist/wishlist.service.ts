import { ObjectId, type Document } from "mongodb";
import {
  wishlistListingsCollection,
  wishlistUsersCollection,
} from "./wishlist.model.js";

// wishlist-এ listing যোগ করা হয় এবং duplicate array entry আটকানো হয়।
export async function addWishlistListing(
  userIdText: string,
  listingIdText: string,
): Promise<"added" | "not-found" | "unavailable"> {
  if (!ObjectId.isValid(userIdText) || !ObjectId.isValid(listingIdText)) {
    return "not-found";
  }

  const listingId = new ObjectId(listingIdText);
  const listing = await wishlistListingsCollection.findOne({
    _id: listingId,
    status: "active",
    isDeleted: { $ne: true },
  });
  if (!listing) {
    return "unavailable";
  }

  await wishlistUsersCollection.updateOne(
    { _id: new ObjectId(userIdText) },
    { $addToSet: { wishlist: listingIdText } },
  );
  return "added";
}

// wishlist থেকে একটি listing remove করা হয়।
export async function removeWishlistListing(
  userIdText: string,
  listingIdText: string,
): Promise<boolean> {
  if (!ObjectId.isValid(userIdText) || !ObjectId.isValid(listingIdText)) {
    return false;
  }
  const result = await wishlistUsersCollection.updateOne(
    { _id: new ObjectId(userIdText) },
    { $pull: { wishlist: listingIdText } },
  );
  return result.modifiedCount === 1;
}

// wishlist-এর active listing document-গুলো database থেকে আনা হয়।
export async function getWishlistListings(
  userIdText: string,
): Promise<Document[]> {
  if (!ObjectId.isValid(userIdText)) {
    return [];
  }
  const user = await wishlistUsersCollection.findOne({
    _id: new ObjectId(userIdText),
  });
  if (!user) {
    return [];
  }

  const listingIds: ObjectId[] = [];
  for (const value of user.wishlist || []) {
    const text = String(value);
    if (ObjectId.isValid(text)) {
      listingIds.push(new ObjectId(text));
    }
  }
  if (listingIds.length === 0) {
    return [];
  }

  return wishlistListingsCollection
    .find({
      _id: { $in: listingIds },
      status: "active",
      isDeleted: { $ne: true },
    })
    .sort({ createdAt: -1 })
    .toArray();
}
