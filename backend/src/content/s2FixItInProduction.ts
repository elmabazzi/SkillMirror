import type { LevelDescriptors } from "../db/schema";

// ============================================================================
//  S2 "Fix It in Production": proposed version 2 (REAL CONTENT, not a placeholder)
// ============================================================================
// Written for the Junior Frontend Developer path. Fictional company, people, products
// and data only (BR-14). The rubric uses exactly the S2 criteria of rules-and-flows §5
// (F-1, HT-1, A-1, A-2, J-1, Q-1, Q-2, W-1) with their existing names; only the level
// descriptors are written here (BR-3).
//
// Changing a published version is not allowed (BR-13): edit this file, then create a
// NEW draft version and have an administrator approve it (services/contentVersions.ts,
// `npm run content:s2`).
// Answer key: kept privately, OUTSIDE this public repository (see content/s2-fix-it-in-production/README.md).
//
// The starter project is content/s2-fix-it-in-production/starter/, packed into
// frontend/public/starters/ by `npm run content:pack-starter`.

export const S2_CODE = "S2";

/** Bumped when the content changes (it names the starter ZIP, so old links keep working). */
export const S2_CONTENT_ID = "s2-fix-it-in-production-v2";

export const s2StarterUrl = `/starters/${S2_CONTENT_ID}.zip`;

/** Names checked by automatic validation (docs/flow-1.md step 5). */
export const s2RequiredDeliverables = ["bug_notes", "pr_description"];

export const s2Summary =
  "Customers of Fernbrook Supply Co., a fictional online shop, say product search and filters broke after the last release. " +
  "Find the bugs in a small React app, fix them with focused changes, make the filters usable with a keyboard and a screen reader, " +
  "add tests that stop the bugs from coming back, and explain your work in bug notes and a pull request description.";

// The brief uses a small Markdown subset: "## " headings, "- " and "1. " lists, and paragraphs.
export const s2Brief = `## Your role

You are a junior frontend developer at **Fernbrook Supply Co.**, a small online shop that sells home and garden goods. The company, its people, its products and its customers are fictional.

The shop's product page is a React application. It lets customers search products by name and filter them by category, stock and price.

## Message from your team lead

> Hi! Since Tuesday's release (version 0.4.0), customer support has received several complaints about search and filtering on the product page. Can you take this ticket? Please reproduce each problem, fix it with small, focused changes and add tests so it doesn't come back. Our accessibility check also flagged the filters, so please include that. When you're done, open a pull request with a clear description, and add your bug notes so support can answer the customers. Thanks! — Lena Marković, Frontend Team Lead

## What customers and the accessibility check reported

- "I typed lamp and got nothing, but you sell lamps!"
- "My phone added a space after the word, and then search found nothing."
- "When I tick In stock only, I only see things I can't buy."
- "Clicking Outdoor shows an empty page."
- "I set the max price to 25 and the €25 cushion cover disappeared."
- "I deleted the max price to see everything, and all products vanished. There was no message, just an empty page."
- Accessibility check: the search box and the max price field have no labels; the category buttons can't be used with a keyboard; the selected category is shown by colour only; keyboard focus is invisible; the result count is hard to read and isn't announced to screen reader users.

## Expected behaviour (acceptance criteria)

1. **Search ignores upper and lower case.** "lamp", "Lamp" and "LAMP" give the same results.
2. **Search ignores spaces at the start and end.** Searching for only spaces shows every product.
3. **"In stock only"** shows only products that are in stock. When it is not ticked, stock doesn't matter.
4. **Each category** shows exactly the products of that category, and "All" shows every category.
5. **Max price** includes products that cost exactly that amount. An empty max price means "no price limit".
6. **No results:** when nothing matches, the page says "No products match your search." and offers a "Clear filters" button that resets the search and every filter.
7. **Filters work together.** For example: search "lamp" + category Lighting + In stock only + max price 70 shows only the Brass Desk Lamp.
8. **Accessibility:**
   - The search box and the max price field have visible labels.
   - The category buttons can be reached with Tab and used with Enter or Space.
   - The selected category is shown in a way that is not colour alone.
   - Keyboard focus is clearly visible.
   - The result count is easy to read and is announced when it changes.
9. **HTML:** where you change markup, use suitable elements, for example \`button\` for things you click, a list for the products, a heading and a \`main\` area.

## Your tasks

1. Download the starter project, run it (\`npm install\`, then \`npm run dev\`) and reproduce each report. Note the steps.
2. Find the cause of each problem in the code. Use the starter's README to find your way around the project, and use the browser's developer tools, \`console.log\` or a test to narrow each problem down. A problem can have its cause in more than one place.
3. Fix each problem with small, focused changes. Do not rewrite the app or add libraries: your team wants a pull request that is easy to review.
4. Add regression tests: at least one test in \`src/lib/filterProducts.test.ts\` for each logic bug you fix. Component tests with Testing Library (already installed) are welcome, for example for the "no results" message or the keyboard. Run \`npm test\`: every test should pass.
5. Write your bug notes and your pull request description (see below).

**Out of scope:** a redesign, new features beyond the acceptance criteria (such as sorting or pagination), and changes to the product data that no bug requires. If something is unclear, choose a sensible option and write your assumption in the pull request description.

## Written deliverables

**Bug notes.** For each problem:
- what the customer sees
- the steps to reproduce it
- the expected and the actual result
- the cause (file and function)
- how you fixed it

**Pull request description:**
- a short summary
- what you changed and why (your decisions, and any alternative you rejected)
- how you tested it (the automated tests you added, and what you checked by hand, including with the keyboard)
- your assumptions and open questions
- anything you noticed but did not fix

## AI tools

You may use AI tools, for example a chat assistant or code completion. In the submission form you must say whether you used them and, if you did, how (for example: "I asked for an explanation of trim(); I wrote the fix and the tests myself"). Declaring AI use never lowers your feedback. Make sure you understand every line you submit.

## How to submit

1. **Your code:** either a link to a **public GitHub repository** with your fixed project, or a **ZIP file** of the project folder. Not both.
   - Leave out \`node_modules\` and \`dist\`; they are skipped anyway.
   - A ZIP may be up to 10 MB, with at most 40 source files of up to 30,000 characters each.
2. **Bug notes and pull request description:** paste them into the form.
3. **AI-use declaration:** complete it in the form.

You have up to **three evaluated attempts**. A submission that the automatic checks reject (for example a missing deliverable) does not use an attempt.

## Time

Suggested time-box: about 4 to 6 hours, split into as many sessions as you like. There is no timer.

## Feedback

You receive AI-assisted feedback for each rubric criterion: an estimate, not a grade. You can report any comment you disagree with, and a person will review it.`;

/** Level descriptors for each S2 criterion (rules-and-flows §5 levels 0–3). */
export const s2LevelDescriptors: Record<string, LevelDescriptors> = {
  "F-1": {
    notYetDemonstrated: "The project does not run, or none of the reported problems are fixed.",
    developing:
      "Some acceptance criteria work (for example, search ignores case), but others still don't, such as the In stock only filter, the Outdoor category, an empty max price or the missing no-results message.",
    meets:
      "Acceptance criteria 1–7 work as described, including the edge cases: spaces around the search text, a price equal to the maximum, an empty max price and no results. Any remaining issue would not stop a customer.",
    strong:
      "Every acceptance criterion works, also in combination, and the work handles a further edge case it explains (for example a max price of 0 or a negative value) without adding features the ticket did not ask for.",
  },
  "HT-1": {
    notYetDemonstrated: "Interactive and structural parts of the changed markup still use generic elements where the HTML has a suitable native element.",
    developing:
      "Some markup is improved (for example, the categories became buttons), but the page still has no heading, no main area, and the products are not a list.",
    meets:
      "Controls use native elements (button, input with a label), the products are a list, and the page has a heading and a main area. The changes stay within the components the ticket touches.",
    strong:
      "The changed markup is clear and purposeful throughout: related filters are grouped (for example fieldset and legend), headings are in a sensible order, and no ARIA is added where native HTML already does the job.",
  },
  "A-1": {
    notYetDemonstrated:
      "The search box and the max price field still have no labels, the selected category is shown by colour only, and the result count is still hard to read.",
    developing:
      "Some controls are labelled, but others are not, or rely on placeholder text only; the selected category or the result count still has a problem.",
    meets:
      "Every control has a visible label or a clear accessible name. The selected category is shown by more than colour (for example aria-pressed plus a visual mark). The result count has enough contrast (at least 4.5:1) and is announced politely when it changes.",
    strong:
      "As at the previous level, and names are short and consistent, the no-results message and the Clear filters button make sense to a screen reader user, and the pull request explains how this was checked (for example with a screen reader or the browser's accessibility tree).",
  },
  "A-2": {
    notYetDemonstrated: "The category filter still cannot be used with a keyboard, or the focus outline is still removed.",
    developing:
      "The categories can be reached with Tab, but something is still missing: focus is not visible, Enter or Space does not work, or focus is lost after Clear filters.",
    meets: "Every control can be reached and used with the keyboard in a logical order, and focus is clearly visible on each control.",
    strong:
      "As at the previous level, plus thoughtful details: focus goes somewhere sensible after Clear filters (for example to the search box), and keyboard use is covered by a test or a described manual check.",
  },
  "J-1": {
    notYetDemonstrated: "The causes of the problems are not found; changes do not fix the logic, or they introduce new errors.",
    developing:
      "Some causes are fixed, but some symptoms are patched instead of their cause (for example a special case for the word lamp), or edge cases such as spaces, an equal price or an empty price are still wrong.",
    meets:
      "Each bug is fixed at its cause rather than by patching the symptom, the edge cases in the acceptance criteria are handled, and tests in filterProducts.test.ts cover each logic fix. All tests run successfully.",
    strong:
      "As at the previous level, with focused tests that would each have caught the original bug (they fail on the starter code), including combined filters and edge cases. The bug notes show how each cause was found.",
  },
  "Q-1": {
    notYetDemonstrated: "The changed code is hard to follow: duplicated logic, unclear names, commented-out code or leftover console.log calls.",
    developing: "The code works but is hard to read in places, for example long conditions, unexplained values or unclear names.",
    meets:
      "The changed code is readable: clear names, small functions, filtering logic kept in filterProducts rather than spread over the components, consistent formatting and no leftover debugging code.",
    strong:
      "The code is very easy to review: for example a small helper for normalising search text, clearly separated filter steps, good use of types, and tests that read like examples of the expected behaviour.",
  },
  "Q-2": {
    notYetDemonstrated: "The app is rewritten or restructured without need, new libraries are added, or unrelated files are changed.",
    developing: "The fixes are mixed with unrelated changes (renaming, reformatting or a redesign) that make the pull request hard to review.",
    meets:
      "Changes are limited to what the ticket needs. The existing structure and style are kept, the existing tests still work, and new tests protect the fixes.",
    strong:
      "As at the previous level, and the pull request explains the scope decisions (what was deliberately left out) and any risks. The change is small enough to review in one sitting.",
  },
  "W-1": {
    notYetDemonstrated:
      "The bug notes or the pull request description are missing important parts: no steps to reproduce, no causes, or text that does not match the code.",
    developing: "The notes describe what goes wrong but not the cause or the fix; the pull request lists changes without saying why or how they were tested.",
    meets:
      "Each bug has steps to reproduce, the expected and actual result, its cause and its fix. The pull request description summarises the changes, the decisions and the testing in clear language a teammate can follow.",
    strong:
      "The writing is short, well organised and written for a reviewer: notes point to files and functions, and the pull request states assumptions, open questions and follow-ups (for example problems noticed but out of scope).",
  },
};

/** Everything a new S2 version needs. */
export const s2Content = {
  contentId: S2_CONTENT_ID,
  summary: s2Summary,
  brief: s2Brief,
  starterUrl: s2StarterUrl,
  requiredDeliverables: s2RequiredDeliverables,
  levelDescriptors: s2LevelDescriptors,
};
