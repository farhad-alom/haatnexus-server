import { Router, type Request, type Response } from "express";
import { sendResponse } from "./utils/sendResponse.js";

// সব মডিউলের রাউট এখানে মাউন্ট হবে
const router = Router();

// হেলথ চেক রাউট
router.get("/health", (req: Request, res: Response) => {
  return sendResponse(res, 200, true, "HaatNexus server is running");
});

export default router;
