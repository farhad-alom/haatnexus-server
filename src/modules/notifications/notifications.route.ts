import { Router } from "express";
import { verifyToken } from "../../middlewares/auth.js";
import {
  handleGetMyNotifications,
  handleMarkAllNotificationsRead,
  handleMarkNotificationRead,
} from "./notifications.controller.js";

const router = Router();

router.get("/mine", verifyToken, handleGetMyNotifications);
router.patch("/read-all", verifyToken, handleMarkAllNotificationsRead);
router.patch("/:id/read", verifyToken, handleMarkNotificationRead);

export default router;
