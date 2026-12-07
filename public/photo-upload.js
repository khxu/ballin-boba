/* Progressive enhancement for review photo uploads:
 * Reveals the "Remove location & photo metadata (EXIF)" toggle once one or more
 * photos are attached (and leaves it visible when JavaScript is disabled).
 */
(() => {
  const inputs = document.querySelectorAll("input[type='file']#photos");
  for (const input of inputs) {
    if (!(input instanceof HTMLInputElement)) continue;
    if (input.dataset.exifToggleBound === "true") continue;
    input.dataset.exifToggleBound = "true";

    const container = input.closest("fieldset");
    const optionBox = container
      ? container.querySelector("[data-photo-exif-option='true']")
      : null;
    if (!(optionBox instanceof HTMLElement)) continue;

    const syncVisibility = () => {
      const hasFiles = Boolean(input.files && input.files.length > 0);
      optionBox.hidden = !hasFiles;
    };

    input.addEventListener("change", syncVisibility);
    const form = input.form;
    if (form) {
      form.addEventListener("reset", () => {
        window.setTimeout(syncVisibility, 0);
      });
    }

    syncVisibility();
  }
})();
