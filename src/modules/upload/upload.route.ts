import { Router } from "express";
import { handleUploadImage } from "./upload.controller.js";

// upload module routes
const router = Router();

// ইমেজ আপলোড রুট (public, strict validation + rate limit)
router.post("/", handleUploadImage);

export default router;
