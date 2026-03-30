// ─────────────────────────────────────────────────────────────────────────────
//  classify-and-generate.mjs
//
//  Reads all sub-suites under Functional Testing in the selected release.
//  Classifies tests as automatable or hardware-dependent.
//
//  Creates inside the same release:
//    Release v2.0
//      └── Regression
//            └── Regression – Manual   ← backlog tests + new manual tests
//
//  Syncs Regression Backlog to exactly match Regression – Manual in this release.
//  Generates Cypress scaffold files for automatable tests (pending-automation only).
//
//  Usage: node classify-and-generate.mjs
// ─────────────────────────────────────────────────────────────────────────────

import https from "https";
import fs from "fs";
import readline from "readline";
import { PAT } from "../config/pat.js";
import { ORG, PROJECT } from "../config/config.js";

// Load Cypress context if available — used for scaffold generation
let CYPRESS_CONTEXT = null;
try {
  const ctx = await import("./cypress-context.mjs");
  CYPRESS_CONTEXT = ctx.CYPRESS_CONTEXT;
  console.log("  ✓  cypress-context.mjs loaded\n");
} catch {
  // No context file — scaffolds will use basic TODO placeholders
}

const FUNCTIONAL_SUITE_NAME = "Functional Testing";
const REGRESSION_SUITE_NAME = "Regression";
const MANUAL_SUITE_NAME     = "Regression \u2013 Manual";
const BACKLOG_PLAN_NAME     = "Regression Backlog";
const BACKLOG_SUITE_NAME    = "Regression \u2013 Manual Backlog";
const CYPRESS_DIR           = "../cypress/pending-automation";

const HARDWARE_PATTERNS = [
  "chip insert", "chip card", "insert card", "insert the card",
  "pin entry", "enter pin", "pin pad", "pinpad",
  "contactless", "tap card", "tap the card",
  "receipt print", "print receipt", "printer", "thermal print",
  "physical card", "card reader", "card machine",
  "swipe card", "swipe the card",
];

// ─── Azure helpers ────────────────────────────────────────────────────────────

function azureGet(path) {
  return new Promise((resolve, reject) => {
    const auth = Buffer.from(":" + PAT).toString("base64");
    const opts = {
      hostname: "dev.azure.com", port: 443,
      path: `/${ORG}/${encodeURIComponent(PROJECT)}/_apis/${path}`,
      method: "GET",
      headers: { "Authorization": "Basic " + auth, "Content-Type": "application/json" },
    };
    const req = https.request(opts, (res) => {
      let b = "";
      res.on("data", c => (b += c));
      res.on("end", () => {
        try {
          const p = JSON.parse(b);
          res.statusCode < 300 ? resolve(p) : reject(new Error(p.message || `HTTP ${res.statusCode}`));
        } catch { reject(new Error(`HTTP ${res.statusCode}`)); }
      });
    });
    req.on("error", reject);
    req.end();
  });
}

function azurePost(path, body) {
  return new Promise((resolve, reject) => {
    const auth = Buffer.from(":" + PAT).toString("base64");
    const data = JSON.stringify(body);
    const opts = {
      hostname: "dev.azure.com", port: 443,
      path: `/${ORG}/${encodeURIComponent(PROJECT)}/_apis/${path}`,
      method: "POST",
      headers: {
        "Authorization":  "Basic " + auth,
        "Content-Type":   "application/json",
        "Content-Length": Buffer.byteLength(data),
      },
    };
    const req = https.request(opts, (res) => {
      let b = "";
      res.on("data", c => (b += c));
      res.on("end", () => {
        try {
          const p = JSON.parse(b);
          res.statusCode < 300 ? resolve(p) : reject(new Error(p.message || `HTTP ${res.statusCode}`));
        } catch { reject(new Error(`HTTP ${res.statusCode}`)); }
      });
    });
    req.on("error", reject);
    req.write(data);
    req.end();
  });
}


// ─── Plan and suite helpers ───────────────────────────────────────────────────

async function getAllPlans() {
  // Azure paginates at 100 — fetch all pages to handle projects with 100+ test plans
  const allPlans = [];
  let skip = 0;
  const batchSize = 100;
  while (true) {
    const r = await azureGet(`testplan/plans?api-version=7.0&$top=${batchSize}&$skip=${skip}`);
    const batch = r.value || [];
    allPlans.push(...batch);
    if (batch.length < batchSize) break;  // no more pages
    skip += batchSize;
  }
  return allPlans;
}

async function getOrCreatePlan(name) {
  const plans    = await getAllPlans();
  const existing = plans.find(p => p.name === name);
  if (existing) return existing;
  console.log(`  Creating plan: "${name}"...`);
  return azurePost("testplan/plans?api-version=7.0", { name });
}

async function getSuites(planId) {
  const r = await azureGet(`testplan/plans/${planId}/suites?api-version=7.0`);
  return r.value || [];
}

async function getOrCreateSuite(planId, parentSuiteId, suiteName) {
  const suites   = await getSuites(planId);
  const existing = suites.find(s => s.name === suiteName);
  if (existing) return existing;
  return azurePost(
    `testplan/plans/${planId}/suites?api-version=7.0`,
    { suiteType: "staticTestSuite", name: suiteName, parentSuite: { id: parentSuiteId } }
  );
}

async function getTestCasesInSuite(planId, suiteId) {
  try {
    // Use /testcase endpoint — more reliable, returns all tests regardless of execution status
    const r = await azureGet(`testplan/plans/${planId}/suites/${suiteId}/testcase?api-version=7.0`);
    if (r.value?.length) {
      return r.value.map(tc => ({
        id:    tc.workItem?.id ? String(tc.workItem.id) : null,
        title: tc.workItem?.name
               || tc.workItem?.fields?.["System.Title"]
               || tc.workItem?.title
               || "No title",
        steps: [],
      })).filter(t => t.id !== null);
    }
  } catch {}
  try {
    // Fallback to TestPoint endpoint
    const r = await azureGet(`testplan/plans/${planId}/suites/${suiteId}/TestPoint?api-version=7.0`);
    return (r.value || []).map(p => ({
      id:    p.testCaseReference?.id ? String(p.testCaseReference.id) : null,
      title: p.testCaseReference?.name || "No title",
      steps: [],
    })).filter(t => t.id !== null);
  } catch { return []; }
}

async function addTestCaseToSuite(planId, suiteId, testCaseId) {
  // Try format 1: [{ id: "123" }]  — used by testplan API
  try {
    const res = await azurePost(
      `testplan/plans/${planId}/suites/${suiteId}/testcase?api-version=7.0`,
      [{ id: String(testCaseId) }]
    );
    if (res && (res.value?.length > 0 || Array.isArray(res))) return true;
  } catch (e) {
    if (e.message?.includes("already") || e.message?.includes("duplicate")) return true;
    // Format 1 failed — try format 2
  }

  // Try format 2: [{ workItem: { id: 123 } }]
  try {
    const res = await azurePost(
      `testplan/plans/${planId}/suites/${suiteId}/testcase?api-version=7.0`,
      [{ workItem: { id: Number(testCaseId) } }]
    );
    if (res && (res.value?.length > 0 || Array.isArray(res))) return true;
  } catch (e2) {
    if (e2.message?.includes("already") || e2.message?.includes("duplicate")) return true;
    console.log(`    ✗  Could not add test case ${testCaseId}: ${e2.message}`);
    return false;
  }

  return false;
}

// ─── Plan and suite helpers ───────────────────────────────────────────────────

function isHardwareDependent(tc) {
  const text = (tc.title + " " + JSON.stringify(tc.steps || [])).toLowerCase();
  return HARDWARE_PATTERNS.some(p => text.includes(p));
}

// ─── Cypress scaffold ─────────────────────────────────────────────────────────

function sanitise(name) {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

function getRelevantPages(steps) {
  if (!CYPRESS_CONTEXT?.pages) return [];
  const stepText = steps.map(s => (s.action + " " + (s.expected || "")).toLowerCase()).join(" ");
  return CYPRESS_CONTEXT.pages.filter(page =>
    page.keywords.some(kw => stepText.includes(kw.toLowerCase()))
  );
}

function generateCypressFile(suiteName, testCases) {
  const ctx     = CYPRESS_CONTEXT;
  const baseUrl = ctx?.baseUrl || "/";
  const before  = ctx?.beforeEach || [];

  // Collect all page imports needed across all test cases
  const allPages = new Set();
  testCases.forEach(tc => getRelevantPages(tc.steps || []).forEach(p => allPages.add(p)));

  const lines = [
    `// Auto-generated by classify-and-generate.mjs`,
    `// Suite: ${suiteName}`,
    `// Complete selectors and assertions before moving to cypress/e2e/`,
    ``,
  ];

  // Add imports for relevant page objects
  if (allPages.size > 0) {
    allPages.forEach(page => {
      lines.push(`import { ${page.name} } from '${page.path}';`);
    });
    lines.push(``);
  }

  // Add fixture imports if context available
  if (ctx?.fixtures?.length) {
    lines.push(`// Fixtures — import as needed`);
    ctx.fixtures.forEach(f => {
      lines.push(`// import ${f.name}Data from '../fixtures/${f.path}.json'; // ${f.description}`);
    });
    lines.push(``);
  }

  lines.push(`describe("${suiteName}", () => {`);
  lines.push(``);

  // Add beforeEach if context has setup commands
  if (before.length > 0) {
    lines.push(`  beforeEach(() => {`);
    before.forEach(cmd => lines.push(`    ${cmd};`));
    lines.push(`    cy.visit("${baseUrl}");`);
    lines.push(`  });`);
    lines.push(``);
  }

  for (const tc of testCases) {
    const relevantPages = getRelevantPages(tc.steps || []);
    const pageInstances = relevantPages.map(p => {
      const varName = p.name.charAt(0).toLowerCase() + p.name.slice(1).replace("Page","");
      return { varName, page: p };
    });

    lines.push(`  it("${tc.title}", () => {`);

    // Instantiate page objects
    if (pageInstances.length > 0) {
      pageInstances.forEach(({ varName, page }) => {
        lines.push(`    const ${varName} = new ${page.name}();`);
      });
      lines.push(``);
    }

    // Generate step comments with suggested method calls
    if (tc.steps?.length) {
      tc.steps.forEach((s, i) => {
        const action   = s.action   || `Step ${i+1}`;
        const expected = s.expected || "";
        lines.push(`    // Step ${i+1}: ${action}`);
        if (expected) lines.push(`    // Expected: ${expected}`);

        // Suggest relevant page methods based on step text
        const stepText = (action + " " + expected).toLowerCase();
        let suggested = false;
        pageInstances.forEach(({ varName, page }) => {
          page.methods.forEach(method => {
            const methodName = method.split("(")[0].toLowerCase();
            if (stepText.includes(methodName.replace(/([A-Z])/g, " $1").toLowerCase().trim())) {
              lines.push(`    // ${varName}.${method};`);
              suggested = true;
            }
          });
        });
        if (!suggested && pageInstances.length > 0) {
          const firstVar = pageInstances[0].varName;
          const firstPage = pageInstances[0].page;
          lines.push(`    // ${firstVar}.${firstPage.methods[0]}; // TODO: select correct method`);
        } else if (!suggested) {
          lines.push(`    // cy.get('[data-testid="TODO"]').click();`);
        }
        lines.push(``);
      });
    }

    lines.push(`    // TODO: add assertions`);
    lines.push(`  });`);
    lines.push(``);
  }

  lines.push(`});`);
  return lines.join("\n");
}

// ─── Terminal ─────────────────────────────────────────────────────────────────

function ask(q) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise(res => rl.question(q, ans => { rl.close(); res(ans.trim()); }));
}

async function getReleasePlanByName(releaseName) {
  const allPlans = await getAllPlans();
  const releases = allPlans.filter(p => p.name !== BACKLOG_PLAN_NAME && !p.name.toLowerCase().includes("backlog"));
  // Exact match first
  const exact = releases.find(p => p.name.toLowerCase() === releaseName.toLowerCase());
  if (exact) return exact;
  // Partial match fallback
  const partial = releases.find(p => p.name.toLowerCase().includes(releaseName.toLowerCase()));
  if (partial) { console.log(`  Matched: "${partial.name}"`); return partial; }
  throw new Error(`Release plan "${releaseName}" not found in Azure Test Plans. Check the name and try again.`);
}

const delay = ms => new Promise(r => setTimeout(r, ms));

// ─── Main ─────────────────────────────────────────────────────────────────────

async function main() {
  console.log("\n╔══════════════════════════════════════════════════════════════╗");
  console.log("║   QAShal-IoT — Classify & Build Regression Suite            ║");
  console.log(`║   Project: ${PROJECT.padEnd(49)}║`);
  console.log("╚══════════════════════════════════════════════════════════════╝\n");

  // Step 1 — Ask tester to type the release name
  const releaseName = await ask("  Enter release name (e.g. Release03222026): ");
  if (!releaseName.trim()) { console.log("  No release name entered. Exiting.\n"); process.exit(0); }
  console.log("\n  Looking up release in Azure Test Plans...");
  const releasePlan = await getReleasePlanByName(releaseName.trim());
  console.log(`  ✓  Found: "${releasePlan.name}"\n`);

  // Step 2 — Find Functional Testing and its sub-suites
  const releaseSuites = await getSuites(releasePlan.id);
  const rootSuite     = releaseSuites.find(s => !s.parentSuite) || releaseSuites[0];
  const funcSuite     = releaseSuites.find(s =>
    s.name.toLowerCase().includes("functional") || s.name.toLowerCase().includes("feature")
  );

  if (!funcSuite) {
    console.log("  ✗  No Functional Testing suite found. Run push-tests.mjs first.");
    process.exit(1);
  }

  const subSuites = releaseSuites.filter(s => s.parentSuite?.id === funcSuite.id);
  if (!subSuites.length) {
    console.log("  No feature sub-suites found under Functional Testing.");
    process.exit(0);
  }

  // Step 3 — Collect all test cases from Functional Testing sub-suites
  console.log(`  Reading Functional Testing...`);
  const allTCs = [];
  for (const sub of subSuites) {
    const tcs = await getTestCasesInSuite(releasePlan.id, sub.id);
    console.log(`    · "${sub.name}" — ${tcs.length} tests`);
    allTCs.push(...tcs);
  }
  console.log(`  Total: ${allTCs.length} test cases\n`);

  // Step 4 — Classify
  const manualTCs = allTCs.filter(tc =>  isHardwareDependent(tc));
  const autoTCs   = allTCs.filter(tc => !isHardwareDependent(tc));
  console.log(`  Classification:`);
  console.log(`    Hardware-dependent (manual) : ${manualTCs.length}`);
  console.log(`    Automatable                 : ${autoTCs.length}\n`);

  // Step 5 — Create Regression > Regression – Manual inside this release
  console.log(`  Setting up Regression suite in release...`);
  const regressionSuite = await getOrCreateSuite(releasePlan.id, rootSuite.id, REGRESSION_SUITE_NAME);
  const manualSuite     = await getOrCreateSuite(releasePlan.id, regressionSuite.id, MANUAL_SUITE_NAME);
  console.log(`  ✓  Regression suite ready\n`);

  // Step 6 — Get Regression Backlog and copy existing backlog into Regression – Manual
  console.log(`  Fetching Regression Backlog...`);
  let backlogPlan = null, backlogSuite = null, backlogTests = [];
  try {
    backlogPlan        = await getOrCreatePlan(BACKLOG_PLAN_NAME);
    const bSuites      = await getSuites(backlogPlan.id);
    const bRoot        = bSuites.find(s => !s.parentSuite) || bSuites[0];
    backlogSuite       = bSuites.find(s => s.name === BACKLOG_SUITE_NAME)
                         || await getOrCreateSuite(backlogPlan.id, bRoot.id, BACKLOG_SUITE_NAME);
    backlogTests       = await getTestCasesInSuite(backlogPlan.id, backlogSuite.id);
    console.log(`  ✓  ${backlogTests.length} tests in backlog\n`);
  } catch (e) {
    console.log(`  Backlog unavailable: ${e.message}\n`);
  }

  // Step 7 — Copy backlog tests into Regression – Manual (this release)
  console.log(`  Copying backlog into Regression \u2013 Manual...`);
  const existingManualIds = new Set(
    (await getTestCasesInSuite(releasePlan.id, manualSuite.id)).map(t => t.id)
  );
  let backlogCopied = 0, backlogSkipped = 0;
  for (const tc of backlogTests) {
    if (!tc.id) { console.log(`  ⚠  Skipping backlog test with no id: ${tc.title}`); continue; }
    if (existingManualIds.has(tc.id)) { backlogSkipped++; continue; }
    const ok = await addTestCaseToSuite(releasePlan.id, manualSuite.id, tc.id);
    if (ok) {
      existingManualIds.add(tc.id);
      backlogCopied++;
      console.log(`    + ${tc.title}`);
    }
    await delay(150);
  }
  console.log(`  ✓  Copied: ${backlogCopied}  Already present: ${backlogSkipped}\n`);

  // Step 8 — Add new manual tests from this release to Regression – Manual
  console.log(`  Adding new manual tests from this release...`);
  let manualAdded = 0;
  for (const tc of manualTCs) {
    if (existingManualIds.has(tc.id)) continue;
    await addTestCaseToSuite(releasePlan.id, manualSuite.id, tc.id);
    existingManualIds.add(tc.id);
    manualAdded++;
    console.log(`    + ${tc.title}`);
    await delay(150);
  }
  console.log(`  ✓  ${manualAdded} new manual tests added\n`);

  // Step 9 — Sync Regression Backlog to exactly match Regression – Manual in this release
  // Get final state of Regression – Manual
  const finalManualTests = await getTestCasesInSuite(releasePlan.id, manualSuite.id);
  if (backlogSuite) {
    console.log(`  Syncing Regression Backlog to match Regression \u2013 Manual...`);
    const currentBacklogIds = new Set(backlogTests.map(t => t.id));

    // Add new manual tests to backlog — backlog only grows, never shrinks
    let syncAdded = 0;
    for (const tc of finalManualTests) {
      if (!currentBacklogIds.has(tc.id)) {
        await addTestCaseToSuite(backlogPlan.id, backlogSuite.id, tc.id);
        syncAdded++;
        console.log(`    + [Backlog] ${tc.title}`);
        await delay(150);
      }
    }
    console.log(`  ✓  Backlog updated — ${syncAdded} new tests added (backlog total: ${backlogTests.length + syncAdded})\n`);
  }

  // Step 10 — Generate Cypress scaffolds for automatable tests
  if (autoTCs.length) {
    console.log(`  Generating Cypress scaffold files...`);
    if (!fs.existsSync(CYPRESS_DIR)) fs.mkdirSync(CYPRESS_DIR, { recursive: true });
    for (const sub of subSuites) {
      const subTCs   = await getTestCasesInSuite(releasePlan.id, sub.id);
      const autoOnes = subTCs.filter(tc => !isHardwareDependent(tc));
      if (!autoOnes.length) continue;
      const filename = `${sanitise(sub.name)}.cy.js`;
      const filepath = `${CYPRESS_DIR}/${filename}`;
      fs.writeFileSync(filepath, generateCypressFile(sub.name, autoOnes), "utf8");
      console.log(`  ✓  ${filepath}  (${autoOnes.length} tests)`);
    }
    console.log();
  }

  // Summary
  console.log(`${"─".repeat(64)}`);
  console.log(`  SUMMARY — ${releasePlan.name}\n`);
  console.log(`  ${releasePlan.name}`);
  console.log(`    ├── Functional Testing  (unchanged)`);
  console.log(`    └── Regression`);
  console.log(`          └── Regression \u2013 Manual`);
  console.log(`                ${backlogCopied} copied from backlog`);
  console.log(`                ${manualAdded} new manual tests from this release`);
  console.log(`  Regression Backlog grows with each release — never shrinks.`);
  if (autoTCs.length) console.log(`  Cypress scaffolds: ${CYPRESS_DIR}/`);
  console.log();
}

main().catch(e => { console.error("\nError:", e.message); process.exit(1); });
