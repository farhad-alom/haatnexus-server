import type { Request, Response } from "express";
import { sendResponse } from "../../utils/sendResponse.js";
import { chatWithAssistant } from "./assistant.service.js";
import type { AssistantHistoryMessage } from "./assistant.model.js";

const requestCounts = new Map<string, { count: number; resetAt: number }>();
const RATE_LIMIT = 20;
const RATE_WINDOW_MS = 60_000;

// IP প্রতি মিনিটে সর্বোচ্চ ২০টি chat request অনুমোদন করা হয়।
function isRateLimited(ip: string): boolean {
  const now = Date.now();
  for (const [key, value] of requestCounts) {
    if (value.resetAt <= now) requestCounts.delete(key);
  }

  const current = requestCounts.get(ip);
  if (!current || current.resetAt <= now) {
    requestCounts.set(ip, { count: 1, resetAt: now + RATE_WINDOW_MS });
    return false;
  }
  if (current.count >= RATE_LIMIT) return true;
  current.count += 1;
  return false;
}

// chat history-র role ও text হাতে যাচাই করা হয়।
function getHistory(value: unknown): AssistantHistoryMessage[] | null {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > 10) return null;

  const history: AssistantHistoryMessage[] = [];
  for (const item of value) {
    if (typeof item !== "object" || item === null || Array.isArray(item)) return null;
    const entry = item as Record<string, unknown>;
    if (
      (entry.role !== "user" && entry.role !== "assistant") ||
      typeof entry.content !== "string" ||
      !entry.content.trim() ||
      entry.content.length > 500
    ) return null;
    history.push({ role: entry.role, content: entry.content.trim() });
  }
  return history;
}

// public chat request validate করে assistant response পাঠানো হয়।
export async function handleAssistantChat(req: Request, res: Response) {
  const ip = req.ip || req.socket.remoteAddress || "unknown";
  if (isRateLimited(ip)) {
    return sendResponse(res, 429, false, "Too many chat requests. Please try again shortly.");
  }

  const body = req.body;
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return sendResponse(res, 400, false, "A valid message is required.");
  }
  const input = body as Record<string, unknown>;
  if (typeof input.message !== "string" || !input.message.trim() || input.message.length > 500) {
    return sendResponse(res, 400, false, "Message must be between 1 and 500 characters.");
  }
  const history = getHistory(input.history);
  if (!history) {
    return sendResponse(res, 400, false, "History must contain up to 10 valid chat messages.");
  }

  try {
    const result = await chatWithAssistant(input.message.trim(), history);
    return sendResponse(res, 200, true, "Assistant replied", result);
  } catch {
    return sendResponse(res, 502, false, "Haat Assistant is temporarily unavailable. Please try again.");
  }
}
