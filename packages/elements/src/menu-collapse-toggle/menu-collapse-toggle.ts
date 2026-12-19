/**
 * Collapses the menu to its icons or expands it again, and remembers the choice in the `menu`
 * cookie that the layout reads when it renders the page.
 */
class MenuCollapseToggle extends HTMLElement {
  connectedCallback() {
    this.addEventListener("click", this.#onClick);
  }

  disconnectedCallback() {
    this.removeEventListener("click", this.#onClick);
  }

  #onClick = () => {
    const root = document.documentElement;
    const menu = root.dataset.menu === "collapsed" ? "expanded" : "collapsed";
    root.dataset.menu = menu;
    this.querySelector("button")?.setAttribute("aria-pressed", String(menu === "collapsed"));
    // The menu has already changed, so a cookie that fails to save only costs the next page load.
    cookieStore
      .set({ name: "menu", value: menu, expires: Date.now() + 365 * 86_400_000, sameSite: "lax" })
      .catch(() => {});
  };
}

customElements.define("menu-collapse-toggle", MenuCollapseToggle);
