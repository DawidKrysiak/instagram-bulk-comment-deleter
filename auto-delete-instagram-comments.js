
/**
 * Instagram Bulk Comments Deletion
 *
 * Updated for Instagram's newer wbloks_1 DOM.
 *
 * Keeps comments containing KEEP_STRING.
 * Deletes everything else, in batches of MAX.
 *
 * Bulk deletion automatically exits Select mode.
 * The script waits for that, then starts the next batch.
 *
 * Stop at any time with:
 * window.__STOP_IG_BULK_DELETE__ = true
 */

(async function instagramBulkDelete() {

  window.__STOP_IG_BULK_DELETE__ = false;

  // ==========================================
  // CONFIGURATION
  // ==========================================

  const MAX = 40;
  const KEEP_STRING = "!i!";

  const DELETE_ENABLED = true;

  const CYCLE_DELAY = 15000;
  const SELECT_DELAY = 1000;
  const ICON_DELAY = 500;
  const DELETE_DELAY = 1200;

  const SELECT_LABELS = ["Select", "Wybierz"];
  const DELETE_LABELS = ["Delete", "Usuń"];

  const sleep = ms =>
    new Promise(resolve => setTimeout(resolve, ms));

  // ==========================================
  // HELPERS
  // ==========================================

  function isVisible(el) {
    if (!el) return false;

    const r = el.getBoundingClientRect();
    const style = getComputedStyle(el);

    return (
      r.width > 0 &&
      r.height > 0 &&
      style.display !== "none" &&
      style.visibility !== "hidden"
    );
  }

  function realClick(el) {
    if (!el || !isVisible(el)) return false;

    el.scrollIntoView({
      block: "center",
      inline: "nearest"
    });

    const r = el.getBoundingClientRect();

    const options = {
      bubbles: true,
      cancelable: true,
      view: window,
      clientX: r.left + r.width / 2,
      clientY: r.top + r.height / 2,
      button: 0,
      buttons: 1
    };

    el.dispatchEvent(
      new MouseEvent("mousedown", options)
    );

    el.dispatchEvent(
      new MouseEvent("mouseup", {
        ...options,
        buttons: 0
      })
    );

    el.dispatchEvent(
      new MouseEvent("click", {
        ...options,
        buttons: 0
      })
    );

    return true;
  }

  async function waitFor(fn, timeout = 8000) {
    const end = Date.now() + timeout;

    while (Date.now() < end) {
      if (window.__STOP_IG_BULK_DELETE__) return null;

      const result = fn();

      if (result) return result;

      await sleep(250);
    }

    return null;
  }

  // ==========================================
  // SELECT CONTROL
  // ==========================================

  function isClickable(el) {
    if (!el || !isVisible(el)) return false;

    const style = getComputedStyle(el);
    if (style.pointerEvents === "none") return false;

    return (
      el.tagName === "BUTTON" ||
      el.tagName === "A" ||
      el.getAttribute("role") === "button" ||
      el.hasAttribute("tabindex") ||
      style.cursor === "pointer"
    );
  }

  // Text belonging to the element itself, ignoring nested elements.
  function ownText(el) {
    return [...el.childNodes]
      .filter(n => n.nodeType === Node.TEXT_NODE)
      .map(n => n.textContent)
      .join("")
      .trim();
  }

  function matchesSelectLabel(el) {
    return (
      SELECT_LABELS.includes(ownText(el)) ||
      SELECT_LABELS.includes(el.getAttribute("aria-label")?.trim())
    );
  }

  function findSelectTarget() {
    // Any element type: Instagram keeps moving this label
    // between span/div/button.
    const labels = [
      ...document.querySelectorAll("body *")
    ].filter(el => matchesSelectLabel(el) && isVisible(el));

    for (const label of labels) {
      // Walk up to the nearest actually clickable ancestor.
      let el = label;

      for (let i = 0; el && i < 8; i++, el = el.parentElement) {
        if (isClickable(el)) return el;
      }
    }

    return null;
  }

  function logSelectDiagnostics() {
    const hits = [
      ...document.querySelectorAll("body *")
    ].filter(el =>
      SELECT_LABELS.some(l =>
        ownText(el).includes(l) ||
        el.getAttribute("aria-label")?.includes(l)
      )
    );

    console.warn(
      `Select diagnostics: ${hits.length} element(s) mention a Select label`,
      hits.map(el => ({
        el,
        visible: isVisible(el),
        pointerEvents: getComputedStyle(el).pointerEvents,
        html: el.outerHTML.slice(0, 200),
        parentHtml: el.parentElement?.outerHTML.slice(0, 300)
      }))
    );
  }

  // ==========================================
  // INSTAGRAM DOM SELECTORS
  // ==========================================

  function getSelectableIcons() {
    return [
      ...document.querySelectorAll(
        'div[style*="circle__outline"]'
      )
    ].filter(isVisible);
  }

  function getCommentRowFromIcon(icon) {
    let el = icon.parentElement;

    for (let i = 0; el && i < 10; i++, el = el.parentElement) {
      if (
        el.getAttribute("role") === "button" &&
        el.innerText?.trim().length > 0
      ) {
        return el;
      }
    }

    return null;
  }

  function getCommentTextFromIcon(icon) {
    const row = getCommentRowFromIcon(icon);
    return row?.innerText?.trim() || "";
  }

  // ==========================================
  // FIND THE ACTUAL BULK DELETE BUTTON
  // ==========================================

  function findBulkDeleteButton() {

    const candidates = [
      ...document.querySelectorAll(
        '[role="button"]'
      )
    ].filter(el =>
      isVisible(el) &&
      DELETE_LABELS.includes(el.innerText?.trim()) &&
      getComputedStyle(el).pointerEvents !== "none"
    );

    // The bulk toolbar has an ancestor containing
    // text such as "40 selected".
    const bulkCandidates = candidates.filter(button => {

      let node = button.parentElement;

      for (let i = 0; node && i < 8; i++, node = node.parentElement) {
        if (/\d+\s+selected/i.test(node.innerText || "")) {
          return true;
        }
      }

      return false;
    });

    if (bulkCandidates.length !== 1) {
      console.warn(
        "Expected exactly one actionable bulk Delete button.",
        {
          candidates: candidates.length,
          bulkCandidates: bulkCandidates.length
        }
      );

      return null;
    }

    return bulkCandidates[0];
  }

  // ==========================================
  // SELECTION MODE
  // ==========================================

  async function activateSelectMode() {

    const existingIcons = getSelectableIcons();

    if (existingIcons.length > 0) {
      console.log(
        `Selection mode already active (${existingIcons.length} checkboxes)`
      );
      return;
    }

    // The activity page renders lazily; give it time.
    const selectTarget = await waitFor(
      () => findSelectTarget(),
      10000
    );

    if (!selectTarget) {
      logSelectDiagnostics();
      throw new Error(
        "Select control not found and selection mode is not active"
      );
    }

    console.log("Activating selection mode");

    realClick(selectTarget);

    const icons = await waitFor(() => {
      const found = getSelectableIcons();
      return found.length > 0 ? found : null;
    }, 10000);

    if (!icons) {
      throw new Error(
        "Selection mode did not activate: no checkboxes appeared"
      );
    }

    console.log(
      `Selection mode activated (${icons.length} checkboxes)`
    );
  }

  // ==========================================
  // SELECT COMMENTS
  // ==========================================

  async function selectComments(max) {

    const icons = getSelectableIcons();

    console.log("Checkboxes found:", icons.length);

    let selected = 0;
    let kept = 0;
    let skipped = 0;

    for (const icon of icons) {

      if (window.__STOP_IG_BULK_DELETE__) break;
      if (selected >= max) break;

      const row = getCommentRowFromIcon(icon);

      if (!row) {
        console.warn("Skipping: comment row not found");
        skipped++;
        continue;
      }

      const commentText = getCommentTextFromIcon(icon);

      if (!commentText) {
        console.warn("Skipping: comment text unavailable");
        skipped++;
        continue;
      }

      if (commentText.includes(KEEP_STRING)) {
        console.log("KEEP:", commentText);
        kept++;
        continue;
      }

      if (!isVisible(row)) {
        skipped++;
        continue;
      }

      row.scrollIntoView({
        block: "center"
      });

      await sleep(300);

      console.log("SELECT:", commentText);

      if (realClick(row)) {
        selected++;
      }

      await sleep(ICON_DELAY);
    }

    console.log(
      `Selection summary: ${selected} selected, ${kept} kept, ${skipped} skipped`
    );

    return selected;
  }

  // ==========================================
  // BULK DELETE
  // ==========================================

  async function clickDelete() {

    await sleep(SELECT_DELAY);

    const deleteBtn = await waitFor(
      () => findBulkDeleteButton()
    );

    if (!deleteBtn) {
      throw new Error(
        "Actionable bulk Delete button not found"
      );
    }

    console.log(
      "Clicking bulk Delete:",
      deleteBtn.outerHTML.slice(0, 300)
    );

    if (!realClick(deleteBtn)) {
      throw new Error("Could not click bulk Delete button");
    }

    await sleep(DELETE_DELAY);
  }

  // ==========================================
  // WAIT FOR INSTAGRAM TO EXIT SELECT MODE
  // ==========================================

  // ==========================================
  // CONFIRM BULK DELETION
  // ==========================================

  async function confirmBulkDelete() {

    console.log("Waiting for bulk deletion confirmation button");

    const confirmButton = await waitFor(() => {

      const buttons = [
        ...document.querySelectorAll("button")
      ].filter(el =>
        isVisible(el) &&
        DELETE_LABELS.includes(el.innerText?.trim())
      );

      // The confirmation popup has Delete and Cancel
      // as sibling buttons inside the same container.
      return buttons.find(button => {
        const parent = button.parentElement;

        if (!parent) return false;

        const siblingButtons = [
          ...parent.querySelectorAll("button")
        ].map(el => el.innerText?.trim());

        return (
          siblingButtons.some(t => DELETE_LABELS.includes(t)) &&
          siblingButtons.some(t => ["Cancel", "Anuluj"].includes(t))
        );
      });

    }, 15000);

    if (!confirmButton) {
      throw new Error(
        "Bulk confirmation button not found. Nothing further clicked."
      );
    }

    console.log(
      "Confirming bulk deletion:",
      confirmButton.outerHTML
    );

    realClick(confirmButton);

    // Wait for the confirmation popup to disappear.
    const closed = await waitFor(() => {
      return !isVisible(confirmButton);
    }, 20000);

    if (!closed) {
      throw new Error(
        "Bulk confirmation button did not disappear."
      );
    }

    console.log("Bulk deletion confirmed; confirmation popup closed");
  }

  async function waitForBulkDeletion() {

    console.log(
      "Waiting for Instagram to finish bulk deletion and exit Select mode"
    );

    const normalMode = await waitFor(() => {

      const selectButton = findSelectTarget();
      const icons = getSelectableIcons();

      if (selectButton && icons.length === 0) {
        return selectButton;
      }

      return null;

    }, 30000);

    if (!normalMode) {
      throw new Error(
        "Instagram did not return to normal mode after bulk deletion. Stopping safely."
      );
    }

    console.log(
      "Bulk deletion action completed; Instagram returned to normal mode"
    );
  }

  // ==========================================
  // MAIN LOOP
  // ==========================================

  let cycle = 1;

  console.log("Instagram bulk deletion started");

  console.log(
    DELETE_ENABLED
      ? "DELETION ENABLED"
      : "SELECTION-ONLY MODE"
  );

  while (!window.__STOP_IG_BULK_DELETE__) {

    try {

      console.log(`========== CYCLE ${cycle} ==========`);

      await activateSelectMode();

      const count = await selectComments(MAX);

      if (window.__STOP_IG_BULK_DELETE__) break;

      if (!count) {
        console.log("No eligible comments selected. Stopping.");
        break;
      }

      console.log(`Selected ${count} comments`);

      if (!DELETE_ENABLED) {
        console.log(
          "TEST MODE: deletion disabled. Inspect selected comments."
        );
        break;
      }

      await clickDelete();

      await confirmBulkDelete();

      await waitForBulkDeletion();

      console.log(
        `Cycle ${cycle}: bulk deletion submitted for ${count} comments`
      );

      cycle++;

      console.log(
        `Waiting ${CYCLE_DELAY / 1000}s before next batch`
      );

      await sleep(CYCLE_DELAY);

    } catch (error) {

      console.error("EXECUTION STOPPED:", error);

      break;
    }
  }

  console.log("Instagram bulk deletion stopped");

})();
