// ─────────────────────────────────────────────────────────────────────────────
//  drafts/test-draft.js
//
//  INSTRUCTIONS FOR TESTERS:
//  ─────────────────────────
//  1. Use the test case prompt from README.md in your Claude conversation
//     (paste project-context.md at the start for better results)
//  2. Claude gives you a filled FEATURE and TEST_CASES object
//  3. Replace ONLY the sections between the ═══ lines with Claude's output
//  4. Do NOT change anything else in this file
//  5. Save the file
//  6. Run: node push-tests.mjs
//
//  IMPORTANT: Only edit between the two ═══ lines below.
//  Do not delete the export keywords at the start of each section.
// ─────────────────────────────────────────────────────────────────────────────

// ═══════════════════ PASTE CLAUDE'S FEATURE OBJECT BELOW ════════════════════

export const FEATURE = {
  name:  "Refund to credit",
  plan:  "Release_v5_2026",
  suite: "Return",
  epic:  "Return",
  tags:  "POS;Return;Regression",
};

export const TEST_CASES = [
  {
    id:    "RC-001",
    title: "TC-RC-001 | Happy Path — Credit tap on pinpad for scenarios getting refund to credit",
    type:  "positive",
    steps: [
      { action: "Complete a sale using a credit card", expected: "Sale is completed successfully" },
      { action: "Search and select the completed sale for return", expected: "Sale details are displayed" },
      { action: "Initiate return for full amount", expected: "Return screen is displayed with refund option as credit" },
      { action: "Select refund to credit card", expected: "System prompts to tap card on pinpad" },
      { action: "Customer taps the same credit card on pinpad", expected: "Card is detected and validated" },
      { action: "Confirm refund", expected: "Refund is processed successfully" },
      { action: "Search for the same sale again", expected: "Sale is not available for return" },
    ],
  },
  {
    id:    "RC-002",
    title: "TC-RC-002 | Happy Path — Partial refund with credit tap on pinpad for scenarios getting refund to credit",
    type:  "positive",
    steps: [
      { action: "Complete a sale with multiple items using a credit card", expected: "Sale is completed successfully" },
      { action: "Select the sale for return", expected: "Sale details are displayed" },
      { action: "Select one item for return", expected: "Partial return amount is calculated" },
      { action: "Select refund to credit card", expected: "System prompts to tap card on pinpad" },
      { action: "Customer taps card on pinpad", expected: "Card is detected successfully" },
      { action: "Confirm refund", expected: "Partial refund is processed successfully" },
      { action: "Attempt to return the same item again", expected: "Returned item is not available for return" },
    ],
  },
  {
    id:    "RC-003",
    title: "TC-RC-003 | Negative — Credit tap on pinpad for scenarios getting refund to credit with no card tap",
    type:  "negative",
    steps: [
      { action: "Complete a sale using a credit card", expected: "Sale is completed successfully" },
      { action: "Initiate return for the sale", expected: "Return screen is displayed" },
      { action: "Select refund to credit card", expected: "System prompts to tap card on pinpad" },
      { action: "Do not tap card and wait", expected: "System shows timeout or prompt reminder" },
      { action: "Attempt to proceed without tapping card", expected: "Refund is not processed and error is displayed" },
    ],
  },
  {
    id:    "RC-004",
    title: "TC-RC-004 | Negative — Credit tap on pinpad for scenarios getting refund to credit with different card",
    type:  "negative",
    steps: [
      { action: "Complete a sale using credit card A", expected: "Sale is completed successfully" },
      { action: "Initiate return for the sale", expected: "Return screen is displayed" },
      { action: "Select refund to credit card", expected: "System prompts to tap card" },
      { action: "Customer taps a different credit card (card B)", expected: "System detects mismatch" },
      { action: "Confirm refund", expected: "Refund is declined with appropriate error message" },
    ],
  },
  {
    id:    "RC-005",
    title: "TC-RC-005 | Negative — Credit tap on pinpad for scenarios getting refund to credit when pinpad disconnected",
    type:  "negative",
    steps: [
      { action: "Complete a sale using a credit card", expected: "Sale is completed successfully" },
      { action: "Disconnect pinpad device", expected: "Pinpad is unavailable" },
      { action: "Initiate return and select refund to credit", expected: "System attempts to connect to pinpad" },
      { action: "Proceed with refund", expected: "Error displayed indicating pinpad not connected" },
    ],
  },
  {
    id:    "RC-006",
    title: "TC-RC-006 | Edge Case — Credit tap on pinpad for scenarios getting refund to credit for already returned sale",
    type:  "edge",
    steps: [
      { action: "Complete a sale using a credit card", expected: "Sale is completed successfully" },
      { action: "Perform full refund with card tap", expected: "Refund is processed successfully" },
      { action: "Search for the same sale again", expected: "Sale is not available for return" },
      { action: "Attempt to force return via manual entry", expected: "System blocks return and shows already returned message" },
    ],
  },
  {
    id:    "RC-007",
    title: "TC-RC-007 | Edge Case — Credit tap on pinpad for scenarios getting refund to credit with network failure during refund",
    type:  "edge",
    steps: [
      { action: "Complete a sale using a credit card", expected: "Sale is completed successfully" },
      { action: "Initiate return and select refund to credit", expected: "System prompts for card tap" },
      { action: "Customer taps card", expected: "Card is detected" },
      { action: "Simulate network failure before confirmation", expected: "Transaction is interrupted" },
      { action: "Retry refund", expected: "System either resumes or safely cancels without duplicate refund" },
    ],
  },
  {
    id:    "RC-008",
    title: "TC-RC-008 | Edge Case — Credit tap on pinpad for scenarios getting refund to credit with expired card",
    type:  "edge",
    steps: [
      { action: "Complete a sale using a credit card", expected: "Sale is completed successfully" },
      { action: "Initiate return for the sale", expected: "Return screen is displayed" },
      { action: "Select refund to credit card", expected: "Prompt for card tap appears" },
      { action: "Customer taps an expired card", expected: "System detects invalid/expired card" },
      { action: "Proceed with refund", expected: "Refund is declined with proper error message" },
    ],
  },
  {
    id:    "RC-009",
    title: "TC-RC-009 | Happy Path — Credit tap on pinpad for scenarios getting refund to credit ensures sale not reusable",
    type:  "positive",
    steps: [
      { action: "Complete a sale using a credit card", expected: "Sale is completed successfully" },
      { action: "Perform full refund with card tap", expected: "Refund is successful" },
      { action: "Attempt to search the sale in return screen", expected: "Sale is not listed" },
      { action: "Attempt to scan receipt barcode", expected: "System shows no eligible return found" },
    ],
  },
   {
    id:    "EC-010",
    title: "TC-EC-010 | Return Exchange Order Paid Online",
    type:  "edge",
    steps: [
      { action: "Select an e-comm order that was exchanged in-store (originally paid online).", expected: "Order and exchange details are displayed." },
      { action: "Return exchanged item.", expected: "Refund is issued to original tender as per e-comm policy (e.g., original credit card, PayPal, or gift card)." },
    ],
  },
];

// ═══════════════════ STOP EDITING HERE ══════════════════════════════════════
