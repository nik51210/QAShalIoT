// ─────────────────────────────────────────────────────────────────────────────
//  drafts/bug-draft.js
//
//  INSTRUCTIONS FOR TESTERS:
//  ─────────────────────────
//  1. Use the bug prompt from README.md in your Claude conversation
//     (paste project-context.md at the start for better results)
//  2. Claude gives you a filled BUG object
//  3. Replace ONLY the BUG = { ... } section below with Claude's output
//  4. Do NOT change anything else in this file
//  5. Save the file
//  6. Run: node log-bug.mjs
//
//  IMPORTANT: Only edit between the two ═══ lines below.
//  Do not delete the export keyword at the start.
// ─────────────────────────────────────────────────────────────────────────────

// ═══════════════════ PASTE CLAUDE'S BUG OUTPUT BELOW ════════════════════════

export const BUG = {
  title: "Payment by Gift Card fails for orders less than $5",
  description: `When attempting to complete a transaction using a gift card for orders with a total amount less than $5, the payment fails. The system does not allow the transaction to proceed even though the gift card has sufficient balance. This impacts small-value transactions and creates a poor customer experience at checkout.`,
  stepsToReproduce: [
    "Create a sale with total amount less than $5 (e.g., $3.50)",
    "Proceed to checkout and select Gift Card as payment method",
    "Enter or scan a valid gift card with sufficient balance",
    "Attempt to complete the payment"
  ],
  expectedResult: `Payment should be successfully processed using the gift card regardless of low order total, as long as sufficient balance is available.`,
  actualResult: `Payment fails or is blocked when the order total is less than $5, despite the gift card having sufficient balance.`,
  severity: "2 - High",
  priority: 2,
  module: "Payment",
  environment: "POS v3.2 · Windows 10 · Verifone VX820 pinpad",
  tags: ["GiftCard", "PaymentFailure", "POS", "Regression"]
};

// ═══════════════════ STOP EDITING HERE ══════════════════════════════════════
