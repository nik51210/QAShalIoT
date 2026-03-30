# QAShal-IoT

AI-assisted QA framework for agile teams. Connects Microsoft Copilot, Azure DevOps and GitHub Actions into one integrated workflow — reducing test documentation overhead so QA teams can focus on testing.

> **Shal** — layered like a shallot, revealing deeper capability with each layer peeled back.
> **IoT** — interconnected systems communicating seamlessly, like the Internet of Things.

---

## What this tool does

| Capability | How |
|---|---|
| Generate structured test cases | Describe feature to Copilot → paste output → push to Azure Test Plans |
| Log structured bug reports | Describe bug to Copilot → paste output → push to Azure Board |
| Build regression suite automatically | Classify tests as manual or automatable → create Regression suite in release |
| Maintain regression backlog | New manual tests added to permanent backlog each release — never shrinks |
| Generate Cypress scaffold files | Automatable tests get scaffold files ready for developers to complete |
| Auto-log bugs from failed tests | Scan failed Azure test points → create linked Bug work items on Azure Board |
| Combined release report | Azure manual results + GitHub Cypress results in one HTML report |

---

## Azure Test Plans structure created by this tool

```
Azure Test Plans
│
├── Release03222026                        ← created by push-tests
│     ├── Functional Testing
│     │     └── Payment Refund Feature    ← sub-suite from FEATURE.name in draft
│     │           TC-001, TC-002, TC-003
│     │
│     └── Regression                      ← created by classify-and-generate
│           └── Regression – Manual       ← backlog tests + new manual tests
│
└── Regression Backlog                    ← permanent plan, grows each release
      └── Regression – Manual Backlog     ← accumulates all manual tests, never shrinks
```

---

## Prerequisites — install once per machine

### 1. Node.js
Download and install from **https://nodejs.org** — use the LTS version.

Verify:
```powershell
node --version
npm --version
```

### 2. Git
Download from **https://git-scm.com** if not already installed.

### 3. curl
Built into Windows 10+, Mac and Linux. Verify:
```powershell
curl --version
```
If not found, download from https://curl.se

---

## Setup — new machine from scratch

### Step 1 — Clone the repository
```powershell
git clone https://github.com/YOUR-ORG/YOUR-REPO.git
cd QAShalIoT
```

### Step 2 — Install dependencies
```powershell
npm install
```

### Step 3 — Create `config/pat.js`
This file is gitignored — create it manually on each machine. It will never be committed.

Windows:
```powershell
notepad config/pat.js
```

Mac:
```bash
open -e config/pat.js
```

Paste this and replace with your Azure PAT:
```js
export const PAT = "paste-your-azure-personal-access-token-here";
```

**How to create an Azure PAT:**
1. Go to https://dev.azure.com
2. Click your profile icon → Personal Access Tokens → New Token
3. Give it a name e.g. `qashaliot`
4. Scopes needed: **Work Items (Read & Write)** and **Test Management (Read & Write)**
5. Copy the token and paste into `config/pat.js`

---

### Step 4 — Create `config/github-config.js`
This file is gitignored — create it manually on each machine.

Windows:
```powershell
notepad config/github-config.js
```

Mac:
```bash
open -e config/github-config.js
```

Paste this and fill in your values:
```js
export const GITHUB_TOKEN = "paste-your-github-read-only-token-here";
export const GITHUB_OWNER = "your-github-org-or-username";

export const REPOS = [
  { label: "UI",  repo: "pos-ui",  workflowFile: "cypress.yml", branch: "main" },
  { label: "API", repo: "pos-api", workflowFile: "cypress.yml", branch: "main" },
  // add more repos here following the same format
];
```

**How to create a GitHub read-only token:**
1. GitHub → Settings → Developer Settings → Fine-grained personal access tokens
2. New token → name it `qashaliot-read`
3. Repository access: select your Cypress repos
4. Permissions: **Actions = Read only**, **Metadata = Read only**
5. Generate and paste into `config/github-config.js`

---

### Step 5 — Update `config/config.js`
Open the file and set your Azure DevOps organisation and project name:
```js
export const ORG     = "your-azure-organisation";
export const PROJECT = "your-azure-project-name";
```

This file is safe to commit — it contains no credentials.

---

### Step 6 — Start the tool
```powershell
npm start
```

The interactive menu will appear. The tool is ready.

---

## GitHub Actions setup — do this once per Cypress repo

Each GitHub repository that runs Cypress tests needs these changes so QAShal-IoT can read the results in the combined report.

### Step 1 — Install mochawesome in each repo

Navigate to each Cypress repo folder on your machine and run:
```powershell
npm install --save-dev mochawesome
```

> **Important:** Install mochawesome in your GitHub repos — NOT in the QAShalIoT folder.

### Step 2 — Update `cypress.config.js` in each repo

Add the reporter configuration (keep all your existing config):
```js
const { defineConfig } = require('cypress')

module.exports = defineConfig({
  e2e: {
    // your existing config stays here — do not remove anything
  },
  reporter: 'mochawesome',
  reporterOptions: {
    reportDir:    'cypress/results',
    overwrite:    true,
    html:         false,
    json:         true,
    reportFilename: 'output',
  },
})
```

### Step 3 — Add artifact upload to your workflow file

Open your existing `.github/workflows/cypress.yml` and add these steps after the Cypress run step:

```yaml
      - name: Save Cypress results for QAShal-IoT report
        uses: actions/upload-artifact@v4
        if: always()
        with:
          name: cypress-results
          path: cypress/results/output.json
          if-no-files-found: ignore
          retention-days: 7
```

### Step 4 — Update `.gitignore` in each repo

Add these lines:
```
cypress/results/
cypress/screenshots/
cypress/videos/
```

### Step 5 — Commit and push each repo
```powershell
git add .
git commit -m "Add mochawesome reporter and QAShal-IoT artifact upload"
git push
```

After the workflow runs, confirm a `cypress-results` artifact appears in the Actions tab on GitHub.

---

## Day-to-day usage

Start the tool with:
```powershell
npm start
```

The menu appears:
```
╔══════════════════════════════════════════════════════════════╗
║                        QAShal-IoT                           ║
║         AI-assisted QA framework for agile teams            ║
╠══════════════════════════════════════════════════════════════╣
║                                                              ║
║   [1]  Push test cases to Azure Test Plans                  ║
║   [2]  Log a bug to Azure Board                             ║
║   [3]  Classify tests and build regression suite            ║
║   [4]  Generate combined release report                     ║
║   [5]  Check failed tests and log bugs automatically        ║
║                                                              ║
║   [0]  Exit                                                  ║
╚══════════════════════════════════════════════════════════════╝
```

---

## Option 1 — Push test cases to Azure Test Plans

**When to use:** After generating test cases with Copilot for a new feature or story.

**Steps:**
1. Use the Copilot prompt below to generate test cases
2. Paste the output into `drafts/test-draft.js` between the marker lines
3. Run `npm start` → option `1`
4. Review the preview showing the destination structure
5. Confirm with `Y`
6. Clear `drafts/test-draft.js` after each successful push

**Result in Azure Test Plans:**
```
Release03222026
  └── Functional Testing
        └── Payment Refund Feature   ← FEATURE.name from draft file
              TC-001, TC-002 ...
```

**Copilot prompt to use:**
```
Generate test cases for our POS system.

Feature name: [e.g. Payment Refund]
Release:      [e.g. Release03222026]
Epic:         [e.g. Payments]

Description:
[describe the feature in plain English]

IMPORTANT title format rules:
- Write titles as: TC-001 | Brief description of what is being tested
- Do NOT include "Happy Path —", "Negative —" or "Edge Case —" in the title
- Good: "TC-001 | Tender full transaction with valid Gift Card"
- Bad:  "TC-001 | Happy Path — Tender full transaction with valid Gift Card"

Give me the output in this exact format:

export const FEATURE = {
  name:  "",
  plan:  "",
  epic:  "",
  tags:  "POS;;Regression",
};

export const TEST_CASES = [
  {
    id:    "TC-001",
    title: "TC-001 | Description without type prefix",
    type:  "positive",
    steps: [
      { action: "action text", expected: "expected result" },
    ],
  },
];
```

---

## Option 2 — Log a bug to Azure Board

**When to use:** When a tester finds a defect during manual test execution.

**Steps:**
1. Use the Copilot prompt below to format the bug
2. Paste the output into `drafts/bug-draft.js`
3. Run `npm start` → option `2`
4. Set severity and priority when prompted
5. Confirm with `Y`

**Copilot prompt to use:**
```
Format this bug for our POS system.

[describe the bug in plain English]

Give me a BUG object in this exact format:

const BUG = {
  title: "",
  description: ``,
  stepsToReproduce: ["step 1", "step 2"],
  expectedResult: ``,
  actualResult: ``,
  severity: "2 - High",
  priority: 2,
  module: "Payment",
  environment: "POS v3.2 · Windows 10 · Verifone VX820",
  tags: [],
};
```

---

## Option 3 — Classify tests and build regression suite

**When to use:** After pushing all test cases for a release, before testers begin execution.

**Steps:**
1. Run `npm start` → option `3`
2. Type the release name when prompted (latest 10 shown)
3. Script reads Functional Testing, classifies each test, creates Regression suite

**What happens:**
- Hardware-dependent tests → `Regression – Manual` (populated from backlog + new manual tests)
- Automatable tests → Cypress scaffold files in `cypress/pending-automation/`
- Regression Backlog updated with any new manual tests

**Result in Azure Test Plans:**
```
Release03222026
  ├── Functional Testing  (unchanged)
  └── Regression
        └── Regression – Manual   ← ready for testers to execute
```

---

## Option 4 — Generate combined release report

**When to use:** At the end of a release to produce the formal sign-off report.

**Steps:**
1. Run `npm start` → option `4`
2. Type the release name when prompted
3. Report opens automatically in the browser
4. Print to PDF for formal sign-off

**Report includes:**
- Functional Testing results from the selected release (Azure)
- Regression – Manual results from the selected release (Azure)
- Cypress automation results from all GitHub repos (GitHub Actions)

---

## Option 5 — Log bugs from failed tests automatically

**When to use:** After testers have marked tests as Failed in Azure Test Plans.

**Steps:**
1. Run `npm start` → option `5`
2. Type the release name when prompted
3. Script scans all suites for failed tests with no linked bug
4. For each unlinked failure — set severity and priority when prompted
5. Confirm with `Y`

**What happens:**
- Structured Bug work item created on Azure Board
- Bug linked back to the failed test case in Azure Test Plans
- Duplicate check — if a bug is already linked the test is skipped

---

## Cypress scaffold files

After running option 3, automatable tests get scaffold files in:
```
cypress/pending-automation/
  payment-refund-feature.cy.js
  gift-card-tender.cy.js
```

These files are excluded from CI. When a developer fills in the element selectors they move the file to `cypress/e2e/` and it runs automatically on the next CI run.

If you have filled in `cypress-context.mjs` with your page objects and custom commands, the scaffold files will reference your actual code rather than empty TODO placeholders.

---

## Folder structure

```
QAShalIoT/
│
├── qa.mjs                      ← run this — npm start
├── cypress-context.mjs         ← edit to match your Cypress repo structure
├── package.json
├── .gitignore
├── README.md
│
├── scripts/                    ← automation scripts (do not edit)
│   ├── push-tests.mjs
│   ├── log-bug.mjs
│   ├── log-failed-bugs.mjs
│   ├── classify-and-generate.mjs
│   └── open-report.mjs
│
├── config/                     ← credentials (gitignored — create manually)
│   ├── pat.js                  ← YOUR Azure PAT goes here
│   ├── github-config.js        ← YOUR GitHub token and repo list
│   └── config.js               ← Azure org and project name
│
├── drafts/                     ← paste Copilot output here before pushing
│   ├── test-draft.js
│   └── bug-draft.js
│
└── cypress/
    └── pending-automation/     ← generated scaffold files appear here
```

---

## npm commands (alternative to the menu)

| Command | What it does |
|---|---|
| `npm start` | Opens the interactive menu |
| `npm run push` | Push test cases directly |
| `npm run bug` | Log a bug directly |
| `npm run classify` | Classify and build regression directly |
| `npm run report` | Generate report directly |
| `npm run failed-bugs` | Log bugs from failed tests directly |

---

## Security

| File | Contains | Rule |
|---|---|---|
| `config/pat.js` | Azure PAT | Local only — never commit |
| `config/github-config.js` | GitHub token | Local only — never commit |
| `config/config.js` | Org and project name | Safe to commit |
| All scripts | No credentials | Safe to commit |
| `drafts/` | Test content only | Safe to commit |

**External connections made by QAShal-IoT:**
- `dev.azure.com` — push and read test cases, bugs, results
- `api.github.com` — read workflow runs and artifact metadata
- GitHub artifact storage (Amazon S3, internal to GitHub) — download Cypress results zip
- Microsoft Copilot — used manually in browser only, never called automatically

---

## Troubleshooting

**`node: command not found`**
Node.js is not installed. Download from https://nodejs.org

**`Cannot find module './config/pat.js'`**
`config/pat.js` does not exist. Follow Step 3 in Setup above.

**`HTTP 401` Azure error**
PAT is invalid or expired. Create a new PAT in Azure DevOps → User Settings → Personal Access Tokens. Required scopes: Work Items (Read & Write) and Test Management (Read & Write).

**`HTTP 403` GitHub error**
GitHub token lacks permissions. Recreate with Actions = Read only and Metadata = Read only.

**No `cypress-results` artifact found in report**
mochawesome is not configured in that repo, or the workflow has not run since you added the artifact upload steps. Check the Actions tab in GitHub for a `cypress-results` artifact on the latest run.

**Regression folder empty after classify**
The test case IDs may not be reading correctly from the Azure API. Check that tests were pushed using `push-tests.mjs` rather than created manually in Azure, and that the Functional Testing suite contains tests in the selected release.

**Release not found when typing name**
Type the name exactly as shown in the list. Matching is case-insensitive but spacing and punctuation must match. The latest 10 releases are shown — if your release is older, type the name in full and it will still be found.

**Test titles showing `No title` in report**
The `testCaseReference.name` field is empty in Azure. Confirm test cases were pushed using `push-tests.mjs`.

---

## Files that must never be committed

```
config/pat.js
config/github-config.js
cypress/results/
cypress/screenshots/
cypress/videos/
report-*.html
tmp-*.zip
```

These are already listed in `.gitignore` — as long as you do not force-add them they will not be committed.
