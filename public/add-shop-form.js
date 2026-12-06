/* Progressive enhancement for `/shops/new`:
 * - Auto-fills city, neighborhood, and address when choosing an existing shop
 * - Updates the default "Milk applicable" selector when changing drink style
 */
(() => {
  const form = document.querySelector("form[data-add-shop-form='true']");
  if (!form) return;

  const shopDataScript = form.querySelector("script[data-existing-shops='true']");
  let shopsByName = new Map();
  if (shopDataScript && shopDataScript.textContent) {
    try {
      const list = JSON.parse(shopDataScript.textContent);
      for (const s of list) {
        shopsByName.set(String(s.name).toLowerCase(), s);
      }
    } catch {
      shopsByName = new Map();
    }
  }

  const shopInput = form.querySelector("#shopName");
  const cityInput = form.querySelector("#city");
  const neighborhoodInput = form.querySelector("#neighborhood");
  const addressInput = form.querySelector("#address");
  const typeSelect = form.querySelector("#drinkType");
  const milkApplicableSelect = form.querySelector("#milkApplicable");
  const milkTypeSelect = form.querySelector("#milkType");

  if (shopInput) {
    shopInput.addEventListener("change", () => {
      const match = shopsByName.get(shopInput.value.trim().toLowerCase());
      if (!match) return;
      if (cityInput && match.city) cityInput.value = match.city;
      if (neighborhoodInput && match.neighborhood) neighborhoodInput.value = match.neighborhood;
      if (addressInput && match.address) addressInput.value = match.address;
    });
  }

  const NON_MILK_TYPES = new Set(["fruit-tea", "pure-tea", "cheese-foam"]);
  if (typeSelect && milkApplicableSelect) {
    typeSelect.addEventListener("change", () => {
      const val = typeSelect.value;
      if (!val) return;
      const isMilk = !NON_MILK_TYPES.has(val);
      milkApplicableSelect.value = isMilk ? "1" : "0";
      if (milkTypeSelect && !isMilk && !milkTypeSelect.value) {
        milkTypeSelect.value = "none";
      }
    });
  }
})();
