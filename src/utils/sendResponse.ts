import type { Request, Response } from "express";

// সঠিক ফরম্যাটে রেসপন্স পাঠানোর ছোট হেল্পার
export function sendResponse(
  res: Response,
  statusCode: number,
  success: boolean,
  message: string,
  data?: unknown
) {
  const body: { success: boolean; message: string; data?: unknown } = {
    success,
    message,
  };

  // data থাকলে শুধু তখন যোগ করা হবে
  if (data !== undefined) {
    body.data = data;
  }

  return res.status(statusCode).json(body);
}
