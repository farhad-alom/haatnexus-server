import PDFDocument from "pdfkit";
import type { PaymentReceiptData } from "./payments.model.js";

const PAGE_MARGIN = 40;
const TEAL = "#0F5C5E";
const INK = "#172B35";
const MUTED = "#526574";
const BORDER = "#DED8CD";
const PANEL = "#F5F2EC";

// তথ্য অনুযায়ী এক পৃষ্ঠার A4 payment receipt তৈরি করা হয়।
export function createPaymentReceiptPdf(data: PaymentReceiptData): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const document = new PDFDocument({
      size: "A4",
      margins: { top: PAGE_MARGIN, right: PAGE_MARGIN, bottom: PAGE_MARGIN, left: PAGE_MARGIN },
      info: { Title: `HaatNexus receipt ${data.transactionId}`, Author: "HaatNexus" },
    });
    const chunks: Buffer[] = [];

    document.on("data", (chunk: Buffer) => chunks.push(chunk));
    document.on("end", () => resolve(Buffer.concat(chunks)));
    document.on("error", reject);

    const width = document.page.width - PAGE_MARGIN * 2;

    // receipt header-এ brand, type এবং payment status দেখানো হয়।
    document.font("Helvetica-Bold").fontSize(21).fillColor(TEAL)
      .text("HaatNexus", PAGE_MARGIN, 42, { width: 280 });
    document.font("Helvetica").fontSize(9).fillColor(MUTED)
      .text("Local pre-owned marketplace | Bangladesh", PAGE_MARGIN, 69, { width: 280 });
    document.font("Helvetica-Bold").fontSize(14).fillColor(INK)
      .text("PAYMENT RECEIPT", PAGE_MARGIN + 310, 46, { width: width - 310, align: "right" });
    document.roundedRect(PAGE_MARGIN + width - 58, 70, 58, 20, 10)
      .fillAndStroke("#E5F5EC", "#B9E5C8");
    document.font("Helvetica-Bold").fontSize(9).fillColor("#167647")
      .text("Paid", PAGE_MARGIN + width - 58, 75, { width: 58, align: "center" });
    document.moveTo(PAGE_MARGIN, 101).lineTo(PAGE_MARGIN + width, 101)
      .lineWidth(1.4).stroke(TEAL);

    // receipt number, transaction id এবং payment date আলাদা কলামে দেখানো হয়।
    const metaY = 119;
    const metaHeight = 62;
    const metaColumn = width / 3;
    document.roundedRect(PAGE_MARGIN, metaY, width, metaHeight, 9)
      .fillAndStroke(PANEL, BORDER);
    const meta = [
      { label: "RECEIPT NUMBER", value: data.transactionId },
      { label: "TRANSACTION ID", value: data.transactionId },
      { label: "PAYMENT DATE", value: formatReceiptDate(data.date) },
    ];
    meta.forEach((item, index) => {
      const x = PAGE_MARGIN + 12 + index * metaColumn;
      document.font("Helvetica").fontSize(7.5).fillColor(MUTED)
        .text(item.label, x, metaY + 12, { width: metaColumn - 20 });
      document.font("Helvetica-Bold").fontSize(8.5).fillColor(INK)
        .text(item.value, x, metaY + 31, { width: metaColumn - 20, ellipsis: true });
    });

    // buyer ও seller summary পাশাপাশি card-এ দেখানো হয়।
    const partyY = 198;
    const partyGap = 14;
    const partyWidth = (width - partyGap) / 2;
    drawPartyCard(document, PAGE_MARGIN, partyY, partyWidth, "BILLED TO (BUYER)", [
      { text: data.buyer.name, bold: true },
      { text: data.buyer.email },
      { text: data.buyer.address },
      { text: data.buyer.phone },
    ]);
    drawPartyCard(document, PAGE_MARGIN + partyWidth + partyGap, partyY, partyWidth, "SOLD BY (SELLER)", [
      { text: data.seller.name, bold: true },
      { text: data.seller.email },
      { text: data.seller.address },
    ]);

    // listing title ও database-এ থাকা BDT order amount দেখানো হয়।
    const itemY = 337;
    document.roundedRect(PAGE_MARGIN, itemY, width, 82, 9)
      .fillAndStroke("#FFFFFF", BORDER);
    document.roundedRect(PAGE_MARGIN, itemY, width, 27, 9)
      .fillAndStroke(PANEL, BORDER);
    document.rect(PAGE_MARGIN, itemY + 17, width, 10).fill(PANEL);
    document.font("Helvetica-Bold").fontSize(8).fillColor(MUTED)
      .text("ITEM DESCRIPTION", PAGE_MARGIN + 12, itemY + 9, { width: 350 });
    document.text("AMOUNT (BDT)", PAGE_MARGIN + width - 125, itemY + 9, { width: 113, align: "right" });
    document.font("Helvetica-Bold").fontSize(11).fillColor(INK)
      .text(data.listingTitle, PAGE_MARGIN + 12, itemY + 42, { width: 355, height: 28, ellipsis: true });
    document.font("Helvetica-Bold").fontSize(13).fillColor(INK)
      .text(formatBdt(data.amountBdt), PAGE_MARGIN + width - 145, itemY + 41, { width: 133, align: "right" });

    // payment method ও currency conversion দুটোই স্পষ্টভাবে দেখানো হয়।
    const summaryY = 444;
    document.font("Helvetica-Bold").fontSize(8).fillColor(MUTED)
      .text("PAYMENT METHOD", PAGE_MARGIN, summaryY, { width: 220 });
    document.font("Helvetica").fontSize(10).fillColor(INK)
      .text(data.method, PAGE_MARGIN, summaryY + 17, { width: 220 });
    document.font("Helvetica").fontSize(8.5).fillColor(MUTED)
      .text(`Order ID: #${data.orderId.slice(-8).toUpperCase()}`, PAGE_MARGIN, summaryY + 36, { width: 220 });

    const totalX = PAGE_MARGIN + width - 230;
    document.font("Helvetica").fontSize(9).fillColor(INK)
      .text("Total paid (BDT)", totalX, summaryY + 2, { width: 105 });
    document.font("Helvetica-Bold").fontSize(13).fillColor(INK)
      .text(formatBdt(data.amountBdt), totalX + 105, summaryY, { width: 125, align: "right" });
    document.moveTo(totalX, summaryY + 25).lineTo(totalX + 230, summaryY + 25)
      .lineWidth(0.8).stroke(BORDER);
    if (data.currency === "usd" && data.amountUsd !== undefined) {
      document.font("Helvetica").fontSize(9).fillColor(MUTED)
        .text("Charged by Stripe (USD)", totalX, summaryY + 35, { width: 135 });
      document.font("Helvetica-Bold").fontSize(10).fillColor(INK)
        .text(formatUsd(data.amountUsd), totalX + 135, summaryY + 34, { width: 95, align: "right" });
    } else {
      document.font("Helvetica").fontSize(9).fillColor(MUTED)
        .text(`Charged via ${data.method} (BDT)`, totalX, summaryY + 35, { width: 145 });
      document.font("Helvetica-Bold").fontSize(10).fillColor(INK)
        .text(formatBdt(data.amountBdt), totalX + 145, summaryY + 34, { width: 85, align: "right" });
    }

    // footer-এ receipt authenticity note রাখা হয়।
    document.moveTo(PAGE_MARGIN, 744).lineTo(PAGE_MARGIN + width, 744)
      .lineWidth(0.7).stroke(BORDER);
    document.font("Helvetica").fontSize(8).fillColor(MUTED)
      .text("Generated by HaatNexus", PAGE_MARGIN, 759, { width: 220 });
    document.text("Official payment record | No signature required", PAGE_MARGIN + 235, 759, {
      width: width - 235,
      align: "right",
    });

    document.end();
  });
}

interface PartyLine {
  text: string;
  bold?: boolean;
}

// buyer/seller তথ্য card-এর ভেতর সীমার মধ্যে রাখা হয়।
function drawPartyCard(
  document: PDFKit.PDFDocument,
  x: number,
  y: number,
  width: number,
  title: string,
  lines: PartyLine[],
) {
  document.roundedRect(x, y, width, 118, 9).fillAndStroke("#FFFFFF", BORDER);
  document.font("Helvetica-Bold").fontSize(8).fillColor(TEAL)
    .text(title, x + 12, y + 13, { width: width - 24 });
  let textY = y + 34;
  for (const line of lines) {
    document.font(line.bold ? "Helvetica-Bold" : "Helvetica")
      .fontSize(line.bold ? 10 : 8.5)
      .fillColor(line.bold ? INK : MUTED)
      .text(line.text || "Not provided", x + 12, textY, {
        width: width - 24,
        height: line.bold ? 17 : 15,
        ellipsis: true,
      });
    textY += line.bold ? 20 : 17;
  }
}

// payment date readable format-এ দেখানো হয়।
function formatReceiptDate(value: Date): string {
  return new Intl.DateTimeFormat("en-US", {
    year: "numeric",
    month: "short",
    day: "2-digit",
    hour: "numeric",
    minute: "2-digit",
    timeZone: "UTC",
    timeZoneName: "short",
  }).format(value);
}

// currency symbol font-safe রাখতে BDT code দিয়ে amount দেখানো হয়।
function formatBdt(value: number): string {
  return `BDT ${new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 }).format(value)}`;
}

// Stripe-এর USD charge দুই decimal-এ দেখানো হয়।
function formatUsd(value: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
  }).format(value);
}
