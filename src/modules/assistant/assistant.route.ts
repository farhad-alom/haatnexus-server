import { Router } from "express";
import { handleAssistantChat } from "./assistant.controller.js";

// public Haat Assistant chat endpoint তৈরি করা হয়।
const router = Router();
router.post("/chat", handleAssistantChat);

export default router;
