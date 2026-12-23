import { MongoServerError, ObjectId, type Filter } from "mongodb";
import {
  orderListingsCollection,
  ordersCollection,
  type OrderDocument,
  type OrderStatus,
  type ShippingAddress,
} from "./orders.model.js";
import { usersCollection } from "../users/users.model.js";

export type CreateOrderResult =
  | { kind: "created" | "existing"; order: OrderDocument }
  | { kind: "listing-unavailable" };

export type OrderActionResult =
  | { kind: "updated"; order: OrderDocument }
  | { kind: "not-found" }
  | { kind: "forbidden" }
  | { kind: "invalid-status" };

// buyer-এর একই listing-এর খোলা unpaid order খুঁজে পাওয়া হয়।
async function findOpenOrder(
  buyerId: ObjectId,
  listingId: ObjectId,
): Promise<OrderDocument | null> {
  return ordersCollection.findOne({
    buyerId,
    listingId,
    status: "pending",
    paymentStatus: "unpaid",
  });
}

// সক্রিয় listing-এর database price দিয়ে order তৈরি বা পুনরায় ব্যবহার করা হয়।
export async function createOrder(
  buyerIdText: string,
  listingIdText: string,
  shippingAddress: ShippingAddress,
): Promise<CreateOrderResult> {
  const buyerId = new ObjectId(buyerIdText);
  const listingId = new ObjectId(listingIdText);
  const listing = await orderListingsCollection.findOne({
    _id: listingId,
    status: "active",
    isDeleted: { $ne: true },
  });

  if (!listing) {
    return { kind: "listing-unavailable" };
  }

  if (listing.sellerId.equals(buyerId)) {
    return { kind: "listing-unavailable" };
  }

  const seller = await usersCollection.findOne(
    { _id: listing.sellerId },
    { projection: { isBanned: 1 } },
  );
  if (!seller || seller.isBanned === true) {
    return { kind: "listing-unavailable" };
  }

  const existingOrder = await findOpenOrder(buyerId, listingId);
  if (existingOrder) {
    const updatedOrder = await ordersCollection.findOneAndUpdate(
      { _id: existingOrder._id, status: "pending", paymentStatus: "unpaid" },
      { $set: { shippingAddress, updatedAt: new Date() } },
      { returnDocument: "after" },
    );
    return { kind: "existing", order: updatedOrder || existingOrder };
  }

  const now = new Date();
  const document: Omit<OrderDocument, "_id"> = {
    buyerId,
    sellerId: listing.sellerId,
    listingId,
    amount: listing.price,
    status: "pending",
    paymentStatus: "unpaid",
    shippingAddress,
    listingSnapshot: {
      title: listing.title,
      image: listing.images[0] || "",
      price: listing.price,
    },
    statusHistory: [{ status: "pending", date: now }],
    createdAt: now,
    updatedAt: now,
  };

  try {
    const result = await ordersCollection.insertOne(
      document as OrderDocument,
    );
    return {
      kind: "created",
      order: { _id: result.insertedId, ...document },
    };
  } catch (error) {
    if (!(error instanceof MongoServerError) || error.code !== 11000) {
      throw error;
    }

    const concurrentOrder = await findOpenOrder(buyerId, listingId);
    if (!concurrentOrder) {
      throw error;
    }
    return { kind: "existing", order: concurrentOrder };
  }
}

// buyer-এর নিজের order তালিকা নতুন order আগে দেখিয়ে আনা হয়।
export async function getOrdersByBuyer(
  buyerIdText: string,
): Promise<OrderDocument[]> {
  return ordersCollection
    .find({ buyerId: new ObjectId(buyerIdText) })
    .sort({ createdAt: -1 })
    .toArray();
}

// approved seller-এর sales তালিকা নতুন order আগে দেখিয়ে আনা হয়।
export async function getOrdersBySeller(
  sellerIdText: string,
): Promise<OrderDocument[]> {
  return ordersCollection
    .find({ sellerId: new ObjectId(sellerIdText) })
    .sort({ createdAt: -1 })
    .toArray();
}

// নির্দিষ্ট order খুঁজে পাওয়া হয়।
export async function getOrderById(id: string): Promise<OrderDocument | null> {
  if (!ObjectId.isValid(id)) {
    return null;
  }
  return ordersCollection.findOne({ _id: new ObjectId(id) });
}

// order status বদলে ইতিহাসে নতুন ধাপ যোগ করা হয়।
async function updateOrderStatus(
  filter: Filter<OrderDocument>,
  status: OrderStatus,
): Promise<OrderDocument | null> {
  const now = new Date();
  const result = await ordersCollection.findOneAndUpdate(
    filter,
    {
      $set: { status, updatedAt: now },
      $push: { statusHistory: { status, date: now } },
    },
    { returnDocument: "after" },
  );
  return result;
}

// seller-এর confirmed order-ই shipped করা হয়।
export async function shipOrder(
  id: string,
  sellerIdText: string,
): Promise<OrderActionResult> {
  if (!ObjectId.isValid(id) || !ObjectId.isValid(sellerIdText)) {
    return { kind: "not-found" };
  }

  const orderId = new ObjectId(id);
  const sellerId = new ObjectId(sellerIdText);
  const order = await ordersCollection.findOne({ _id: orderId });
  if (!order) {
    return { kind: "not-found" };
  }
  if (!order.sellerId.equals(sellerId)) {
    return { kind: "forbidden" };
  }
  if (order.status !== "confirmed") {
    return { kind: "invalid-status" };
  }

  const updatedOrder = await updateOrderStatus(
    { _id: orderId, sellerId, status: "confirmed" },
    "shipped",
  );
  return updatedOrder
    ? { kind: "updated", order: updatedOrder }
    : { kind: "invalid-status" };
}

// shipped order-ই buyer বা approved seller delivered করতে পারে।
export async function deliverOrder(
  id: string,
  actorIdText: string,
  actorRole: string,
  sellerStatus?: string,
): Promise<OrderActionResult> {
  if (!ObjectId.isValid(id) || !ObjectId.isValid(actorIdText)) {
    return { kind: "not-found" };
  }

  const orderId = new ObjectId(id);
  const actorId = new ObjectId(actorIdText);
  const order = await ordersCollection.findOne({ _id: orderId });
  if (!order) {
    return { kind: "not-found" };
  }

  const isBuyer = order.buyerId.equals(actorId);
  const isApprovedSeller =
    actorRole === "seller" &&
    sellerStatus === "approved" &&
    order.sellerId.equals(actorId);
  if (!isBuyer && !isApprovedSeller) {
    return { kind: "forbidden" };
  }
  if (order.status !== "shipped") {
    return { kind: "invalid-status" };
  }

  const ownershipFilter = isBuyer
    ? { buyerId: actorId }
    : { sellerId: actorId };
  const updatedOrder = await updateOrderStatus(
    { _id: orderId, status: "shipped", ...ownershipFilter },
    "delivered",
  );
  return updatedOrder
    ? { kind: "updated", order: updatedOrder }
    : { kind: "invalid-status" };
}

// pending unpaid order buyer বা admin cancel করতে পারে।
export async function cancelOrder(
  id: string,
  actorIdText: string,
  isAdmin: boolean,
): Promise<OrderActionResult> {
  if (!ObjectId.isValid(id) || !ObjectId.isValid(actorIdText)) {
    return { kind: "not-found" };
  }

  const orderId = new ObjectId(id);
  const buyerId = new ObjectId(actorIdText);
  const order = await ordersCollection.findOne({ _id: orderId });
  if (!order) {
    return { kind: "not-found" };
  }
  if (!isAdmin && !order.buyerId.equals(buyerId)) {
    return { kind: "forbidden" };
  }
  if (order.status !== "pending" || order.paymentStatus !== "unpaid") {
    return { kind: "invalid-status" };
  }

  const updatedOrder = await updateOrderStatus(
    {
      _id: orderId,
      status: "pending",
      paymentStatus: "unpaid",
      ...(isAdmin ? {} : { buyerId }),
    },
    "cancelled",
  );
  return updatedOrder
    ? { kind: "updated", order: updatedOrder }
    : { kind: "invalid-status" };
}
