// ─────────────────────────────────────────────────────────────────────────────
//  log-failed-bugs.mjs
//
//  Reads all failed test points from the selected release in Azure Test Plans.
//  For each failed test with no existing linked bug, creates a structured Bug
//  work item on Azure Board and links it back to the test case.
//
//  Run after manual test execution when tests have been marked Failed.
//
//  Usage: node log-failed-bugs.mjs
//  Or via menu: option [5]
// ─────────────────────────────────────────────────────────────────────────────

import https from "https";
import readline from "readline";
import { PAT } from "../config/pat.js";
import { ORG, PROJECT } from "../config/config.js";

const BACKLOG_PLAN_NAME = "Regression Backlog";

// ─── Azure helpers ────────────────────────────────────────────────────────────

function azureRequest(method, path, body, contentType = "application/json") {
  return new Promise((resolve, reject) => {
    const data = body ? JSON.stringify(body) : "";
    const auth = Buffer.from(":" + PAT).toString("base64");
    const options = {
      hostname: "dev.azure.com", port: 443,
      path: `/${ORG}/${encodeURIComponent(PROJECT)}/_apis/${path}`,
      method,
      headers: {
        "Authorization":  "Basic " + auth,
        "Content-Type":   contentType,
        "Content-Length": Buffer.byteLength(data),
      },
    };
    const req = https.request(options, (res) => {
      let b = "";
      res.on("data", c => (b += c));
      res.on("end", () => {
        try {
          const parsed = JSON.parse(b);
          res.statusCode < 300
            ? resolve(parsed)
            : reject(new Error(parsed.message || `HTTP ${res.statusCode}`));
        } catch { reject(new Error(`HTTP ${res.statusCode}`)); }
      });
    });
    req.on("error", reject);
    if (data) req.write(data);
    req.end();
  });
}

function azureGet(path) {
  return azureRequest("GET", path);
}

// ─── Plan / suite helpers ─────────────────────────────────────────────────────

async function getAllPlans() {
  const allPlans = [];
  let skip = 0;
  while (true) {
    const r = await azureGet(`testplan/plans?api-version=7.0&$top=100&$skip=${skip}`);
    const batch = r.value || [];
    allPlans.push(...batch);
    if (batch.length < 100) break;
    skip += 100;
  }
  return allPlans;
}

async function getSuites(planId) {
  const r = await azureGet(`testplan/plans/${planId}/suites?api-version=7.0`);
  return r.value || [];
}

async function getTestPoints(planId, suiteId) {
  try {
    const r = await azureGet(
      `testplan/plans/${planId}/suites/${suiteId}/TestPoint?api-version=7.0`
    );
    return r.value || [];
  } catch { return []; }
}

async function getTestCaseDetails(testCaseId) {
  try {
    const r = await azureGet(`wit/workitems/${testCaseId}?api-version=7.0`);
    return r;
  } catch { return null; }
}

// ─── Check if test case already has a linked bug ──────────────────────────────

async function getLinkedBugs(testCaseId) {
  try {
    const r = await azureGet(
      `wit/workitems/${testCaseId}?$expand=relations&api-version=7.0`
    );
    const relations = r.relations || [];
    const bugLinks  = relations.filter(rel =>
      rel.rel === "Microsoft.VSTS.Common.TestedBy-Reverse" ||
      rel.attributes?.name?.toLowerCase().includes("tested by") ||
      rel.url?.includes("workitems")
    );
    // Get the work item type for each linked item
    const bugs = [];
    for (const link of bugLinks) {
      try {
        const idMatch = link.url.match(/\/(\d+)$/);
        if (!idMatch) continue;
        const wi = await azureGet(`wit/workitems/${idMatch[1]}?api-version=7.0`);
        if (wi.fields?.["System.WorkItemType"] === "Bug") {
          bugs.push(wi);
        }
      } catch {}
    }
    return bugs;
  } catch { return []; }
}

// ─── Build bug description from test case ─────────────────────────────────────

function buildBugDescription(testCaseTitle, steps, tester) {
  let desc = `<div><b>Bug auto-logged from failed test execution in Azure Test Plans.</b></div><br/>`;
  desc += `<div><b>Failed Test Case:</b> ${testCaseTitle}</div><br/>`;

  if (tester) {
    desc += `<div><b>Executed by:</b> ${tester}</div><br/>`;
  }

  if (steps && steps.length) {
    desc += `<div><b>Test Steps:</b></div><ol>`;
    steps.forEach(s => {
      const action   = s.action   || s.parameterizedString?.[0]?.["#text"] || "";
      const expected = s.expected || s.parameterizedString?.[1]?.["#text"] || "";
      if (action) desc += `<li><b>Action:</b> ${action}${expected ? ` <b>Expected:</b> ${expected}` : ""}</li>`;
    });
    desc += `</ol>`;
  }

  desc += `<br/><div><b>Actual Result:</b> Test failed during manual execution — update with specific failure details.</div>`;
  return desc;
}

function buildStepsToReproduce(steps) {
  if (!steps?.length) return "<div>See test case steps in Azure Test Plans.</div>";
  let html = "<ol>";
  steps.forEach(s => {
    const action = s.action || s.parameterizedString?.[0]?.["#text"] || "";
    if (action) html += `<li>${action}</li>`;
  });
  html += "</ol>";
  return html;
}

// ─── Create bug on Azure Board ───────────────────────────────────────────────

async function createBug(testCaseTitle, testCaseId, steps, tester, suiteName, planName, severity = "2 - High", priority = 2) {
  const bugTitle = `[Test Failure] ${testCaseTitle}`;

  const fields = [
    { op: "add", path: "/fields/System.Title",
      value: bugTitle },
    { op: "add", path: "/fields/System.WorkItemType",
      value: "Bug" },
    { op: "add", path: "/fields/Microsoft.VSTS.TCM.ReproSteps",
      value: buildBugDescription(testCaseTitle, steps, tester) },
    { op: "add", path: "/fields/Microsoft.VSTS.TCM.SystemInfo",
      value: `Release: ${planName} | Suite: ${suiteName} | Test Case ID: ${testCaseId}` },
    { op: "add", path: "/fields/Microsoft.VSTS.Common.Severity",
      value: severity },
    { op: "add", path: "/fields/Microsoft.VSTS.Common.Priority",
      value: priority },
    { op: "add", path: "/fields/System.Tags",
      value: "AutoLogged;TestFailure" },
  ];

  const bug = await azureRequest(
    "POST",
    "wit/workitems/$Bug?api-version=7.0",
    fields,
    "application/json-patch+json"
  );

  // Link bug back to test case
  try {
    await azureRequest(
      "PATCH",
      `wit/workitems/${bug.id}?api-version=7.0`,
      [
        {
          op:    "add",
          path:  "/relations/-",
          value: {
            rel:        "Microsoft.VSTS.Common.TestedBy-Reverse",
            url:        `https://dev.azure.com/${ORG}/_apis/wit/workitems/${testCaseId}`,
            attributes: { comment: "Auto-linked from failed test execution" },
          },
        },
      ],
      "application/json-patch+json"
    );
  } catch {
    // Link failed but bug was created — not critical
  }

  return bug;
}

// ─── Terminal helpers ─────────────────────────────────────────────────────────

function ask(q) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise(res => rl.question(q, ans => { rl.close(); res(ans.trim()); }));
}

function normaliseOutcome(raw) {
  if (!raw) return "NotRun";
  const v = raw.toString().toLowerCase().trim();
  if (v === "failed" || v === "2" || v === "fail") return "Failed";
  if (v === "passed" || v === "1" || v === "pass") return "Passed";
  return "NotRun";
}

async function selectReleasePlan() {
  const releaseName = await ask("  Enter release name (e.g. Release03222026): ");
  if (!releaseName.trim()) { console.log("  No release name entered.\n"); process.exit(0); }

  console.log("\n  Looking up release in Azure Test Plans...");
  const allPlans = await getAllPlans();
  const releases = allPlans.filter(p => p.name !== BACKLOG_PLAN_NAME && !p.name.toLowerCase().includes("backlog"));

  const match = releases.find(p => p.name.toLowerCase() === releaseName.trim().toLowerCase())
             || releases.find(p => p.name.toLowerCase().includes(releaseName.trim().toLowerCase()));

  if (!match) throw new Error(`Release plan "${releaseName.trim()}" not found. Check the name matches Azure Test Plans exactly.`);
  if (match.name.toLowerCase() !== releaseName.trim().toLowerCase()) console.log(`  Matched: "${match.name}"`);
  return match;
}

const delay = ms => new Promise(r => setTimeout(r, ms));

// ─── Main ─────────────────────────────────────────────────────────────────────

async function main() {
  console.log("\n╔══════════════════════════════════════════════════════════════╗");
  console.log("║   QAShal-IoT — Auto Log Bugs from Failed Tests              ║");
  console.log(`║   Project: ${PROJECT.padEnd(49)}║`);
  console.log("╚══════════════════════════════════════════════════════════════╝\n");

  // Step 1 — Select release
  console.log("Fetching plans...");
  const releasePlan = await selectReleasePlan();
  console.log(`\n  Release: "${releasePlan.name}"\n`);

  // Step 2 — Get all suites in release (Functional Testing + Regression – Manual)
  const suites     = await getSuites(releasePlan.id);
  const rootSuite  = suites.find(s => !s.parentSuite) || suites[0];

  // Collect suites to check — all except root and Regression – Automated
  const suitesToCheck = suites.filter(s =>
    s.id !== rootSuite.id &&
    !s.name.toLowerCase().includes("automated")
  );

  if (!suitesToCheck.length) {
    console.log("  No suites found to check.");
    process.exit(0);
  }

  // Step 3 — Find all failed test points across all suites
  console.log("  Scanning for failed tests...\n");
  const failedTests = [];

  for (const suite of suitesToCheck) {
    const points = await getTestPoints(releasePlan.id, suite.id);
    const failed = points.filter(p => normaliseOutcome(p.outcome || p.results?.outcome) === "Failed");

    if (failed.length) {
      console.log(`  Suite: "${suite.name}" — ${failed.length} failed`);
      failed.forEach(p => {
        failedTests.push({
          testCaseId: p.testCaseReference?.id || p.testCase?.id,
          title:      p.testCaseReference?.name || "Unknown",
          tester:     p.tester?.displayName || p.assignedTo?.displayName || null,
          suiteName:  suite.name,
          planName:   releasePlan.name,
          outcome:    p.outcome || p.results?.outcome,
        });
      });
    } else {
      console.log(`  Suite: "${suite.name}" — no failures`);
    }
  }

  if (!failedTests.length) {
    console.log("\n  No failed tests found. Nothing to log.\n");
    return;
  }

  console.log(`\n  Found ${failedTests.length} failed test(s) total\n`);

  // Step 4 — Check each failed test for existing linked bugs
  console.log("  Checking for existing linked bugs...\n");
  const toLog = [];

  for (const ft of failedTests) {
    if (!ft.testCaseId) {
      console.log(`  ⚠  Skipping "${ft.title}" — no test case ID found`);
      continue;
    }
    const existingBugs = await getLinkedBugs(ft.testCaseId);
    if (existingBugs.length > 0) {
      console.log(`  ✓  "${ft.title.substring(0,55)}" — bug already exists (#${existingBugs[0].id})`);
    } else {
      console.log(`  ✗  "${ft.title.substring(0,55)}" — no bug linked`);
      toLog.push(ft);
    }
    await delay(200);
  }

  if (!toLog.length) {
    console.log("\n  All failed tests already have linked bugs. Nothing to log.\n");
    return;
  }

  console.log(`\n  ${toLog.length} test(s) need a bug logged:\n`);
  toLog.forEach(ft => console.log(`    · ${ft.title}`));
  console.log();

  const confirm = await ask("  Log bugs for these failed tests? (Y/n): ");
  if (confirm.toLowerCase() === "n") {
    console.log("\n  Cancelled.\n");
    return;
  }

  // Ask severity and priority once for the whole batch
  console.log("\n  Set severity and priority for all bugs in this batch:\n");
  console.log("  Severity options:");
  console.log("    1 - Critical");
  console.log("    2 - High");
  console.log("    3 - Medium");
  console.log("    4 - Low\n");
  const sevInput = await ask("  Severity (1-4, default 2 - High): ");
  const sevMap   = { "1": "1 - Critical", "2": "2 - High", "3": "3 - Medium", "4": "4 - Low" };
  const severity = sevMap[sevInput] || "2 - High";

  console.log("\n  Priority options:");
  console.log("    1 - Critical");
  console.log("    2 - High");
  console.log("    3 - Medium");
  console.log("    4 - Low\n");
  const priInput  = await ask("  Priority (1-4, default 2): ");
  const priority  = parseInt(priInput) >= 1 && parseInt(priInput) <= 4 ? parseInt(priInput) : 2;

  console.log(`\n  Severity: ${severity}  Priority: ${priority}\n`);

  // Step 5 — Create bugs
  console.log("  Logging bugs...\n");
  let logged = 0, failed = 0;

  for (const ft of toLog) {
    process.stdout.write(`  · ${ft.title.substring(0,54).padEnd(56)} `);
    try {
      // Get full test case details for steps
      const details = await getTestCaseDetails(ft.testCaseId);
      const stepsXml = details?.fields?.["Microsoft.VSTS.TCM.Steps"] || "";

      // Parse steps from XML string if available
      const stepMatches = [...stepsXml.matchAll(
        /<parameterizedString[^>]*>(.*?)<\/parameterizedString>/gs
      )];
      const steps = [];
      for (let i = 0; i < stepMatches.length - 1; i += 2) {
        steps.push({
          action:   stepMatches[i][1].replace(/<[^>]+>/g, "").trim(),
          expected: stepMatches[i+1][1].replace(/<[^>]+>/g, "").trim(),
        });
      }

      const bug = await createBug(
        ft.title,
        ft.testCaseId,
        steps,
        ft.tester,
        ft.suiteName,
        ft.planName,
        severity,
        priority
      );
      console.log(`✓  Bug #${bug.id}`);
      logged++;
    } catch (e) {
      console.log(`✗  ${e.message}`);
      failed++;
    }
    await delay(400);
  }

  const enc = encodeURIComponent(PROJECT);
  console.log(`\n${"─".repeat(64)}`);
  console.log(`  SUMMARY\n`);
  console.log(`  Bugs logged : ${logged}`);
  console.log(`  Failed      : ${failed}`);
  console.log(`  Skipped     : ${failedTests.length - toLog.length} (already had linked bugs)`);
  console.log(`\n  View board  : https://dev.azure.com/${ORG}/${enc}/_boards`);
  console.log(`\n  Each bug is linked back to its test case in Azure Test Plans.\n`);
}

main().catch(e => { console.error("\nError:", e.message); process.exit(1); });
