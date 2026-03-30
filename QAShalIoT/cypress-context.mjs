// ─────────────────────────────────────────────────────────────────────────────
//  cypress-context.mjs
//
//  Describes your Cypress repository structure so classify-and-generate.mjs
//  can generate meaningful scaffold files that reference your actual code.
//
//  HOW TO USE:
//  Fill in your page objects, custom commands and fixtures below.
//  The more detail you provide the better the scaffolds generated.
//
//  KEYWORD MAPPING:
//  Each page object has a keywords array. When a test step contains one of
//  those keywords, the scaffold will import and use that page object.
// ─────────────────────────────────────────────────────────────────────────────

export const CYPRESS_CONTEXT = {

  // ── Page objects ────────────────────────────────────────────────────────────
  // Add one entry per page object file in your Cypress repos
  pages: [
    {
      name:     "POSPage",
      path:     "../pages/POSPage",
      keywords: ["transaction", "cart", "item", "tender", "payment", "receipt", "complete", "initialize", "pos"],
      methods:  [
        "initializeTransaction()",
        "addItemToCart(itemName, price)",
        "selectTenderMethod(method)",       // method: 'cash' | 'giftCard' | 'credit' | 'debit'
        "completeTransaction()",
        "voidTransaction()",
        "verifyTotal(amount)",
        "verifyReceiptPrinted()",
        "verifyTransactionComplete()",
      ],
    },
    {
      name:     "GiftCardPage",
      path:     "../pages/GiftCardPage",
      keywords: ["gift card", "gc", "gift", "card balance", "load gift", "swipe"],
      methods:  [
        "enterValidCard(cardNumber)",
        "enterCardAmount(amount)",
        "verifyBalance(expectedBalance)",
        "verifyBalanceUpdated()",
        "verifyInsufficientBalanceError()",
        "verifyCardExpiredError()",
        "verifyInvalidFormatError()",
        "loadGiftCard(amount)",
      ],
    },
    {
      name:     "RefundPage",
      path:     "../pages/RefundPage",
      keywords: ["return", "refund", "exchange"],
      methods:  [
        "initiateReturn(receiptNumber)",
        "selectRefundMethod(method)",         // method: 'giftCard' | 'cash' | 'original'
        "processRefund(amount)",
        "verifyRefundComplete()",
        "verifyCashRefund(amount)",
        "verifyGiftCardRefund(amount)",
      ],
    },
    {
      name:     "LoginPage",
      path:     "../pages/LoginPage",
      keywords: ["login", "sign in", "cashier", "associate"],
      methods:  [
        "login(username, password)",
        "loginAsCashier()",
        "loginAsManager()",
        "logout()",
      ],
    },
  ],

  // ── Custom Cypress commands ─────────────────────────────────────────────────
  // List commands defined in cypress/support/commands.js
  commands: [
    "cy.login(role)",                         // role: 'cashier' | 'manager'
    "cy.clearCart()",
    "cy.selectStore(storeId)",
    "cy.resetGiftCard(cardNumber, balance)",
    "cy.verifyAuditLog(transactionId)",
  ],

  // ── Fixtures ────────────────────────────────────────────────────────────────
  // List fixture files in cypress/fixtures/
  fixtures: [
    {
      name: "giftCard",
      path: "giftCard",
      description: "Gift card test data — valid cards, expired cards, zero balance cards",
    },
    {
      name: "products",
      path: "products",
      description: "Product catalogue — items with prices for transaction tests",
    },
    {
      name: "users",
      path: "users",
      description: "Test user credentials — cashier and manager roles",
    },
  ],

  // ── Base URL ────────────────────────────────────────────────────────────────
  baseUrl: "http://localhost:3000",           // update to your POS app URL

  // ── Before each setup ───────────────────────────────────────────────────────
  // Code added to beforeEach in every generated scaffold
  beforeEach: [
    "cy.login('cashier')",
    "cy.clearCart()",
  ],
};
