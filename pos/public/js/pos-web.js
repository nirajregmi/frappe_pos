/**
 * POS Web Terminal — Standalone iPad-Optimized POS
 * No Frappe desk dependency. Uses Frappe API calls only.
 */

(function () {
	"use strict";

	const CTX = window.__POS_CONTEXT__ || {};
	const API_BASE = "/api/method/pos.api.pos";

	// ─── Utility Functions ───────────────────────────────────────
	function format_currency(amount) {
		return new Intl.NumberFormat("en-US", {
			style: "currency",
			currency: "EUR",
			minimumFractionDigits: 2,
		}).format(amount || 0);
	}

	function escape_html(str) {
		if (!str) return "";
		const el = document.createElement("div");
		el.textContent = str;
		return el.innerHTML;
	}

	async function api_call(method, args = {}) {
		const url = `${API_BASE}.${method}`;

		const res = await fetch(url, {
			method: "POST",
			headers: {
				"Content-Type": "application/json",
				"Accept": "application/json",
				"X-Frappe-CSRF-Token": CTX.csrf_token,
			},
			body: JSON.stringify(args),
			redirect: "error",
		});

		if (!res.ok) {
			const err = await res.json().catch(() => ({}));
			throw new Error(err._server_messages || err.message || "Request failed");
		}

		const data = await res.json();
		return data.message;
	}

	async function logout_user() {
		const res = await fetch("/api/method/logout", {
			method: "POST",
			headers: {
				"Content-Type": "application/json",
				"Accept": "application/json",
				"X-Frappe-CSRF-Token": CTX.csrf_token,
			},
			body: "{}",
		});

		if (!res.ok) {
			let message = "Sign out failed";
			try {
				const err = await res.json();
				message = err.message || message;
			} catch (e) {
				// Keep the generic message if response body is not JSON.
			}
			throw new Error(message);
		}

		window.location.href = "/login";
	}

	// ─── Main App ────────────────────────────────────────────────
	class POSApp {
		constructor() {
			this.root = document.getElementById("pos-app");
			this.cart = [];
			this.warehouse = null;
			this.warehouse_name = null;
			this.items = [];
			this.categories = [];
			this.active_category = null;
			this.search_query = "";
			this.clock_interval = null;
			this.is_submitting = false;

			this.init();
		}

		init() {
			if (CTX.warehouses && CTX.warehouses.length === 1) {
				this.warehouse = CTX.warehouses[0].name;
				this.warehouse_name = CTX.warehouses[0].warehouse_name || CTX.warehouses[0].name;
				this.render_terminal();
			} else if (CTX.warehouses && CTX.warehouses.length > 1) {
				this.render_location_picker();
			} else {
				this.render_no_access();
			}
		}

		// ─── Location Picker ─────────────────────────────────────
		render_location_picker() {
			const icons = ["🏪", "🏬", "🏢", "🛒", "🏭", "📍", "🎯", "⭐", "🌟", "💫", "🏠", "🏗️", "🎪", "🏟️", "🛍️", "🏦", "🏨", "🏩"];

			this.root.innerHTML = `
				<div class="pos-wrapper">
					<div class="pos-location-screen">
						<div class="pos-location-header">
							<div class="pos-location-avatar">${CTX.user_full_name ? CTX.user_full_name.charAt(0).toUpperCase() : "U"}</div>
							<div class="pos-location-greeting">Hello, ${escape_html(CTX.user_full_name)}</div>
						</div>
						<h1 class="pos-location-title">Select Your Location</h1>
						<p class="pos-location-subtitle">Choose the store you're working at today</p>
						<div class="pos-location-grid">
							${CTX.warehouses.map((wh, i) => `
								<button class="pos-location-card" data-warehouse="${escape_html(wh.name)}" data-wh-name="${escape_html(wh.warehouse_name || wh.name)}">
									<div class="pos-location-card-icon">${icons[i % icons.length]}</div>
									<div class="pos-location-card-name">${escape_html(wh.warehouse_name || wh.name)}</div>
									${wh.company ? `<div class="pos-location-card-company">${escape_html(wh.company)}</div>` : ""}
								</button>
							`).join("")}
						</div>
						<button class="pos-logout-link" id="pos-location-logout">Sign Out</button>
					</div>
				</div>
			`;

			this.root.querySelectorAll(".pos-location-card").forEach((card) => {
				card.addEventListener("click", () => {
					this.warehouse = card.dataset.warehouse;
					this.warehouse_name = card.dataset.whName;
					this.render_terminal();
				});
			});

			this.root.querySelector("#pos-location-logout").addEventListener("click", async () => {
				try {
					await logout_user();
				} catch (e) {
					this.show_toast("Sign out failed. Please try again.", "error");
				}
			});
		}

		render_no_access() {
			this.root.innerHTML = `
				<div class="pos-wrapper">
					<div class="pos-location-screen">
						<div class="pos-no-access-icon">🚫</div>
						<h1 class="pos-location-title">No Access</h1>
						<p class="pos-location-subtitle">You don't have any locations assigned. Please contact your administrator.</p>
						<button class="pos-logout-link" id="pos-no-access-logout">Sign Out</button>
					</div>
				</div>
			`;

			this.root.querySelector("#pos-no-access-logout").addEventListener("click", async () => {
				try {
					await logout_user();
				} catch (e) {
					this.show_toast("Sign out failed. Please try again.", "error");
				}
			});
		}

		// ─── Main Terminal ───────────────────────────────────────
		async render_terminal() {
			this.root.innerHTML = `
				<div class="pos-wrapper">
					<!-- Header -->
					<header class="pos-header">
						<div class="pos-header-left">
							<div class="pos-header-brand">
								<span class="pos-brand-icon">⚡</span>
								<span class="pos-brand-text">POS</span>
							</div>
							<div class="pos-header-location">
								<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
									<path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"></path>
									<circle cx="12" cy="10" r="3"></circle>
								</svg>
								<span>${escape_html(this.warehouse_name)}</span>
							</div>
						</div>
						<div class="pos-header-right">
							<div class="pos-header-clock"></div>
							<div class="pos-header-user">
								<span class="pos-user-name">${escape_html(CTX.user_full_name)}</span>
								<span class="pos-user-role">${escape_html(CTX.pos_role)}</span>
							</div>
							<button class="pos-btn-icon" id="pos-btn-refresh" title="Refresh">
								<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
									<polyline points="23 4 23 10 17 10"></polyline>
									<polyline points="1 20 1 14 7 14"></polyline>
									<path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"></path>
								</svg>
							</button>
							${this.is_manager_or_admin() ? `
							<button class="pos-btn-action" id="pos-btn-add-product" title="Add Product">
								<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
									<line x1="12" y1="5" x2="12" y2="19"></line>
									<line x1="5" y1="12" x2="19" y2="12"></line>
								</svg>
								<span>Add Product</span>
							</button>
							<button class="pos-btn-action pos-btn-action-stock" id="pos-btn-receive-stock" title="Receive Stock">
								<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
									<path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"></path>
									<polyline points="3.27 6.96 12 12.01 20.73 6.96"></polyline>
									<line x1="12" y1="22.08" x2="12" y2="12"></line>
								</svg>
								<span>Receive Stock</span>
							</button>
							` : ''}
							<button class="pos-btn-icon" id="pos-btn-location" title="Change Location">
								<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
									<rect x="3" y="3" width="7" height="7"></rect>
									<rect x="14" y="3" width="7" height="7"></rect>
									<rect x="14" y="14" width="7" height="7"></rect>
									<rect x="3" y="14" width="7" height="7"></rect>
								</svg>
							</button>
							<button class="pos-btn-icon pos-btn-logout" id="pos-btn-logout" title="Sign Out">
								<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
									<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"></path>
									<polyline points="16 17 21 12 16 7"></polyline>
									<line x1="21" y1="12" x2="9" y2="12"></line>
								</svg>
							</button>
						</div>
					</header>

					<!-- Main Body -->
					<div class="pos-body">
						<!-- Items Panel -->
						<div class="pos-items-panel">
							<div class="pos-toolbar">
								<div class="pos-search">
									<svg class="pos-search-icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
										<circle cx="11" cy="11" r="8"></circle>
										<line x1="21" y1="21" x2="16.65" y2="16.65"></line>
									</svg>
									<input type="text" class="pos-search-input" id="pos-search" placeholder="Search products..." autocomplete="off" autocorrect="off" />
								</div>
							</div>
							<div class="pos-categories" id="pos-categories"></div>
							<div class="pos-items-scroll">
								<div class="pos-items-grid" id="pos-items-grid">
									<div class="pos-loading-inline">
										<div class="pos-spinner"></div>
									</div>
								</div>
							</div>
						</div>

						<!-- Cart Panel -->
						<div class="pos-cart-panel">
							<div class="pos-cart-header">
								<h2 class="pos-cart-title">Current Order</h2>
								<span class="pos-cart-count" id="pos-cart-count">0</span>
							</div>
							<div class="pos-cart-items" id="pos-cart-items">
								<div class="pos-cart-empty">
									<div class="pos-cart-empty-icon">🛒</div>
									<div class="pos-cart-empty-text">Tap products to add</div>
								</div>
							</div>
							<div class="pos-cart-footer">
								<div class="pos-cart-summary-row">
									<span>Items</span>
									<span id="pos-total-items">0</span>
								</div>
								<div class="pos-cart-total-row">
									<span>Total</span>
									<span id="pos-grand-total">${format_currency(0)}</span>
								</div>
								<button class="pos-submit-btn" id="pos-submit-btn" disabled>
									<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
										<polyline points="20 6 9 17 4 12"></polyline>
									</svg>
									<span>Complete Sale</span>
								</button>
								<button class="pos-clear-btn" id="pos-clear-btn">Clear Order</button>
							</div>
						</div>
					</div>
				</div>
			`;

			this.start_clock();
			this.bind_events();
			await this.load_data();
		}

		start_clock() {
			const el = this.root.querySelector(".pos-header-clock");
			const update = () => {
				const now = new Date();
				el.textContent = now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
			};
			update();
			this.clock_interval = setInterval(update, 30000);
		}

		async load_data() {
			try {
				const [items, groups] = await Promise.all([
					api_call("get_pos_items", { warehouse: this.warehouse }),
					api_call("get_item_groups"),
				]);
				this.items = items || [];
				this.categories = groups || [];
				this.render_categories();
				this.render_items();
			} catch (e) {
				this.show_toast("Failed to load items", "error");
			}
		}

		render_categories() {
			const el = this.root.querySelector("#pos-categories");
			let html = `<button class="pos-cat-btn active" data-group="">All</button>`;
			this.categories.forEach((g) => {
				html += `<button class="pos-cat-btn" data-group="${escape_html(g.name)}">${escape_html(g.label)}</button>`;
			});
			el.innerHTML = html;
		}

		render_items() {
			const el = this.root.querySelector("#pos-items-grid");
			let items = this.items;

			// Filter by category
			if (this.active_category) {
				items = items.filter((i) => i.item_group === this.active_category);
			}

			// Filter by search
			if (this.search_query) {
				const q = this.search_query.toLowerCase();
				items = items.filter(
					(i) => i.item_name.toLowerCase().includes(q) || i.name.toLowerCase().includes(q)
				);
			}

			if (items.length === 0) {
				el.innerHTML = `
					<div class="pos-empty-state">
						<div class="pos-empty-icon">📦</div>
						<div class="pos-empty-text">No products found</div>
					</div>
				`;
				return;
			}

			el.innerHTML = items.map((item) => {
				const oos = item.stock_qty <= 0;
				const stock_level = item.stock_qty <= 3 ? "critical" : item.stock_qty <= 10 ? "low" : "ok";
				const emoji = this.get_emoji(item.item_group);

				const img = item.image
					? `<img class="pos-card-img" src="${item.image}" alt="" loading="lazy" />`
					: `<div class="pos-card-emoji">${emoji}</div>`;

				return `
					<button class="pos-card ${oos ? 'pos-card-oos' : ''}" 
						data-code="${escape_html(item.name)}"
						data-name="${escape_html(item.item_name)}"
						data-rate="${item.standard_rate}"
						data-uom="${escape_html(item.stock_uom || 'Nos')}"
						${oos ? 'disabled' : ''}>
						${img}
						<div class="pos-card-name">${escape_html(item.item_name)}</div>
						<div class="pos-card-price">${format_currency(item.standard_rate)}</div>
						<div class="pos-card-stock pos-stock-${stock_level}">
							${oos ? 'Out of stock' : item.stock_qty + ' available'}
						</div>
						${oos ? '<div class="pos-card-oos-badge">SOLD OUT</div>' : ''}
					</button>
				`;
			}).join("");
		}

		get_emoji(group) {
			const map = {
				Drinks: "🥤", Beverages: "🥤", Snacks: "🍿", Food: "🍕",
				Water: "💧", Alcohol: "🍺", Beer: "🍺", Wine: "🍷",
				Juice: "🧃", Coffee: "☕", Ice: "🧊", Candy: "🍬", Chips: "🍟",
			};
			return map[group] || "📦";
		}

		// ─── Cart Logic ──────────────────────────────────────────
		add_to_cart(code, name, rate, uom) {
			const existing = this.cart.find((c) => c.item_code === code);
			if (existing) {
				existing.qty += 1;
				existing.amount = existing.qty * existing.rate;
			} else {
				this.cart.push({
					item_code: code,
					item_name: name,
					qty: 1,
					rate: parseFloat(rate),
					amount: parseFloat(rate),
					uom: uom,
				});
			}
			this.render_cart();
			this.pulse_card(code);
		}

		pulse_card(code) {
			const card = this.root.querySelector(`.pos-card[data-code="${code}"]`);
			if (card) {
				card.classList.add("pos-card-pulse");
				setTimeout(() => card.classList.remove("pos-card-pulse"), 250);
			}
		}

		render_cart() {
			const total_qty = this.cart.reduce((s, i) => s + i.qty, 0);
			const grand_total = this.cart.reduce((s, i) => s + i.amount, 0);

			this.root.querySelector("#pos-cart-count").textContent = total_qty;
			this.root.querySelector("#pos-total-items").textContent = total_qty;
			this.root.querySelector("#pos-grand-total").textContent = format_currency(grand_total);
			this.root.querySelector("#pos-submit-btn").disabled = this.cart.length === 0;

			const container = this.root.querySelector("#pos-cart-items");

			if (this.cart.length === 0) {
				container.innerHTML = `
					<div class="pos-cart-empty">
						<div class="pos-cart-empty-icon">🛒</div>
						<div class="pos-cart-empty-text">Tap products to add</div>
					</div>
				`;
				return;
			}

			container.innerHTML = this.cart.map((item, idx) => `
				<div class="pos-cart-row" data-idx="${idx}">
					<div class="pos-cart-row-info">
						<div class="pos-cart-row-name">${escape_html(item.item_name)}</div>
						<div class="pos-cart-row-meta">${format_currency(item.rate)} each</div>
					</div>
					<div class="pos-cart-row-qty">
						<button class="pos-qty-btn" data-action="minus" data-idx="${idx}">−</button>
						<span class="pos-qty-val">${item.qty}</span>
						<button class="pos-qty-btn" data-action="plus" data-idx="${idx}">+</button>
					</div>
					<div class="pos-cart-row-total">${format_currency(item.amount)}</div>
					<button class="pos-cart-row-del" data-idx="${idx}">
						<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
							<line x1="18" y1="6" x2="6" y2="18"></line>
							<line x1="6" y1="6" x2="18" y2="18"></line>
						</svg>
					</button>
				</div>
			`).join("");
		}

		// ─── Events ──────────────────────────────────────────────
		bind_events() {
			const root = this.root;

			// Item cards
			root.addEventListener("click", (e) => {
				const card = e.target.closest(".pos-card:not(.pos-card-oos)");
				if (card) {
					this.add_to_cart(card.dataset.code, card.dataset.name, card.dataset.rate, card.dataset.uom);
					return;
				}

				// Category buttons
				const cat = e.target.closest(".pos-cat-btn");
				if (cat) {
					root.querySelectorAll(".pos-cat-btn").forEach((b) => b.classList.remove("active"));
					cat.classList.add("active");
					this.active_category = cat.dataset.group || null;
					this.render_items();
					return;
				}

				// Qty buttons
				const qtyBtn = e.target.closest(".pos-qty-btn");
				if (qtyBtn) {
					const idx = parseInt(qtyBtn.dataset.idx);
					const action = qtyBtn.dataset.action;
					if (action === "plus") {
						this.cart[idx].qty += 1;
						this.cart[idx].amount = this.cart[idx].qty * this.cart[idx].rate;
					} else {
						if (this.cart[idx].qty > 1) {
							this.cart[idx].qty -= 1;
							this.cart[idx].amount = this.cart[idx].qty * this.cart[idx].rate;
						} else {
							this.cart.splice(idx, 1);
						}
					}
					this.render_cart();
					return;
				}

				// Remove button
				const del = e.target.closest(".pos-cart-row-del");
				if (del) {
					const idx = parseInt(del.dataset.idx);
					this.cart.splice(idx, 1);
					this.render_cart();
					return;
				}
			});

			// Submit sale
			root.querySelector("#pos-submit-btn").addEventListener("click", () => this.submit_sale());

			// Clear cart
			root.querySelector("#pos-clear-btn").addEventListener("click", () => {
				if (this.cart.length === 0) return;
				if (confirm("Clear all items from the order?")) {
					this.cart = [];
					this.render_cart();
				}
			});

			// Search
			let debounce;
			root.querySelector("#pos-search").addEventListener("input", (e) => {
				clearTimeout(debounce);
				debounce = setTimeout(() => {
					this.search_query = e.target.value.trim();
					this.render_items();
				}, 150);
			});

			// Refresh
			root.querySelector("#pos-btn-refresh").addEventListener("click", async () => {
				await this.load_data();
				this.show_toast("Products refreshed", "success");
			});

			// Change location
			root.querySelector("#pos-btn-location").addEventListener("click", () => {
				if (this.clock_interval) clearInterval(this.clock_interval);
				this.render_location_picker();
			});

			// Logout
			root.querySelector("#pos-btn-logout").addEventListener("click", async () => {
				if (this.cart.length > 0) {
					if (!confirm("You have items in your cart. Are you sure you want to sign out?")) return;
				}
				try {
					await logout_user();
				} catch (e) {
					this.show_toast("Sign out failed. Please try again.", "error");
				}
			});

			// Admin/Manager actions
			if (this.is_manager_or_admin()) {
				root.querySelector("#pos-btn-add-product").addEventListener("click", () => this.show_add_product_modal());
				root.querySelector("#pos-btn-receive-stock").addEventListener("click", () => this.show_receive_stock_modal());
			}
		}

		// ─── Role Check ──────────────────────────────────────────
		is_manager_or_admin() {
			return CTX.pos_role === "Admin" || CTX.pos_role === "Manager";
		}

		// ─── Add Product Modal ───────────────────────────────────
		async show_add_product_modal() {
			// Fetch all item groups from dedicated endpoint
			let item_groups = [];
			try {
				item_groups = await api_call("get_item_group");
			} catch (e) {
				item_groups = this.categories; // fallback
			}

			const modal = document.createElement("div");
			modal.className = "pos-modal-overlay";
			modal.innerHTML = `
				<div class="pos-modal">
					<div class="pos-modal-header">
						<h3 class="pos-modal-title">Add New Product</h3>
						<button class="pos-modal-close">&times;</button>
					</div>
					<div class="pos-modal-body">
						<div class="pos-form-group">
							<label class="pos-form-label">Item Code *</label>
							<input type="text" class="pos-form-input" id="modal-item-code" placeholder="e.g., COKE-330" autocomplete="off" />
						</div>
						<div class="pos-form-group">
							<label class="pos-form-label">Product Name *</label>
							<input type="text" class="pos-form-input" id="modal-item-name" placeholder="e.g., Coca Cola 330ml" autocomplete="off" />
						</div>
						<div class="pos-form-row">
							<div class="pos-form-group">
								<label class="pos-form-label">Category *</label>
								<select class="pos-form-input" id="modal-item-group">
									<option value="">Select category...</option>
									${item_groups.map(g => `<option value="${escape_html(g.name)}">${escape_html(g.label || g.name)}</option>`).join("")}
								</select>
							</div>
							<div class="pos-form-group">
								<label class="pos-form-label">Price (€) *</label>
								<input type="number" class="pos-form-input" id="modal-item-rate" placeholder="0.00" min="0" step="0.05" />
							</div>
						</div>
						<div class="pos-form-group">
							<label class="pos-form-label">Unit of Measure</label>
							<input type="text" class="pos-form-input" id="modal-item-uom" value="Nos" placeholder="Nos" />
						</div>
					</div>
					<div class="pos-modal-footer">
						<button class="pos-modal-btn pos-modal-btn-cancel" id="modal-cancel">Cancel</button>
						<button class="pos-modal-btn pos-modal-btn-primary" id="modal-save-product">Create Product</button>
					</div>
				</div>
			`;
			document.body.appendChild(modal);

			// Focus first field
			setTimeout(() => modal.querySelector("#modal-item-code").focus(), 100);

			// Events
			modal.querySelector(".pos-modal-close").addEventListener("click", () => modal.remove());
			modal.querySelector("#modal-cancel").addEventListener("click", () => modal.remove());
			modal.addEventListener("click", (e) => { if (e.target === modal) modal.remove(); });

			modal.querySelector("#modal-save-product").addEventListener("click", async () => {
				const item_code = modal.querySelector("#modal-item-code").value.trim();
				const name = modal.querySelector("#modal-item-name").value.trim();
				const group = modal.querySelector("#modal-item-group").value.trim();
				const rate = modal.querySelector("#modal-item-rate").value;
				const uom = modal.querySelector("#modal-item-uom").value.trim() || "Nos";

				if (!item_code || !name || !group || !rate) {
					this.show_toast("Please fill in all required fields", "error");
					return;
				}

				const btn = modal.querySelector("#modal-save-product");
				btn.disabled = true;
				btn.textContent = "Creating...";

				try {
					const result = await api_call("create_item", {
						item_code: item_code,
						item_name: name,
						item_group: group,
						rate: parseFloat(rate),
						uom: uom,
					});

					modal.remove();
					this.show_toast(`Product "${result.item_name}" created!`, "success");
					await this.load_data();
				} catch (e) {
					this.show_toast("Failed to create product: " + (e.message || "Unknown error"), "error");
					btn.disabled = false;
					btn.textContent = "Create Product";
				}
			});
		}

		// ─── Receive Stock Modal ─────────────────────────────────
		async show_receive_stock_modal() {
			// Load all items for the dropdown
			let all_items;
			try {
				all_items = await api_call("get_all_items");
			} catch (e) {
				this.show_toast("Failed to load items", "error");
				return;
			}

			const modal = document.createElement("div");
			modal.className = "pos-modal-overlay";
			modal.innerHTML = `
				<div class="pos-modal pos-modal-lg">
					<div class="pos-modal-header">
						<h3 class="pos-modal-title">Receive Stock — ${escape_html(this.warehouse_name)}</h3>
						<button class="pos-modal-close">&times;</button>
					</div>
					<div class="pos-modal-body">
						<p class="pos-modal-desc">Add quantities and optional prices received at this location. This will increase the stock.</p>
						<div class="pos-stock-receive-list" id="stock-receive-list">
							<div class="pos-stock-row-header">
								<span>Product</span>
								<span>Quantity</span>
								<span></span>
							</div>
						</div>
						<button class="pos-add-row-btn" id="add-stock-row">
							<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
								<line x1="12" y1="5" x2="12" y2="19"></line>
								<line x1="5" y1="12" x2="19" y2="12"></line>
							</svg>
							Add Item
						</button>
					</div>
					<div class="pos-modal-footer">
						<button class="pos-modal-btn pos-modal-btn-cancel" id="modal-cancel">Cancel</button>
						<button class="pos-modal-btn pos-modal-btn-primary" id="modal-receive-stock">Receive Stock</button>
					</div>
				</div>
			`;
			document.body.appendChild(modal);

			let row_count = 0;
			const add_row = () => {
				row_count++;
				const row = document.createElement("div");
				row.className = "pos-stock-row";
				row.dataset.idx = row_count;
				row.innerHTML = `
					<select class="pos-form-input pos-stock-item-select">
						<option value="">Select product...</option>
						${all_items.map(i => `<option value="${escape_html(i.name)}">${escape_html(i.item_name)} (${escape_html(i.item_group)})</option>`).join("")}
					</select>
					<input type="number" class="pos-form-input pos-stock-qty-input" placeholder="Qty" min="1" step="1" value="1" />
					
					<button class="pos-stock-row-remove">&times;</button>
				`;
				modal.querySelector("#stock-receive-list").appendChild(row);

				row.querySelector(".pos-stock-row-remove").addEventListener("click", () => row.remove());
			};

			// Add first row
			add_row();

			// Events
			modal.querySelector("#add-stock-row").addEventListener("click", add_row);
			modal.querySelector(".pos-modal-close").addEventListener("click", () => modal.remove());
			modal.querySelector("#modal-cancel").addEventListener("click", () => modal.remove());
			modal.addEventListener("click", (e) => { if (e.target === modal) modal.remove(); });

			modal.querySelector("#modal-receive-stock").addEventListener("click", async () => {
				const rows = modal.querySelectorAll(".pos-stock-row");
				const items = [];

				rows.forEach((row) => {
					const item_code = row.querySelector(".pos-stock-item-select").value;
					const qty = parseInt(row.querySelector(".pos-stock-qty-input").value) || 0;
					const price = parseFloat(row.querySelector(".pos-stock-price-input").value) || 0;
					if (item_code && qty > 0) {
						items.push({ item_code, qty, price });
					}
				});

				if (items.length === 0) {
					this.show_toast("Please add at least one item with quantity", "error");
					return;
				}

				const btn = modal.querySelector("#modal-receive-stock");
				btn.disabled = true;
				btn.textContent = "Processing...";

				try {
					const result = await api_call("receive_stock", {
						warehouse: this.warehouse,
						items: items,
					});

					modal.remove();
					this.show_toast(`Stock received! Entry: ${result.stock_entry} (${result.items_count} items)`, "success");
					await this.load_data();
				} catch (e) {
					this.show_toast("Failed to receive stock: " + (e.message || "Unknown error"), "error");
					btn.disabled = false;
					btn.textContent = "Receive Stock";
				}
			});
		}

		// ─── Submit Sale ─────────────────────────────────────────
		async submit_sale() {
			if (this.cart.length === 0 || this.is_submitting) return;
			this.is_submitting = true;

			const btn = this.root.querySelector("#pos-submit-btn");
			btn.disabled = true;
			btn.classList.add("processing");
			btn.querySelector("span").textContent = "Processing...";

			try {
				const result = await api_call("quick_sale", {
					warehouse: this.warehouse,
					items: this.cart,
				});

				this.show_success_screen(result.grand_total, result.sale);
				this.cart = [];
				this.render_cart();

				// Refresh stock after delay
				setTimeout(() => this.load_data(), 2000);
			} catch (e) {
				this.show_toast("Failed to record sale. Please try again.", "error");
			} finally {
				this.is_submitting = false;
				btn.disabled = false;
				btn.classList.remove("processing");
				btn.querySelector("span").textContent = "Complete Sale";
			}
		}

		// ─── Success Screen ──────────────────────────────────────
		show_success_screen(amount, sale_id) {
			const overlay = document.createElement("div");
			overlay.className = "pos-success-overlay";
			overlay.innerHTML = `
				<div class="pos-success-content">
					<div class="pos-success-check">
						<svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
							<polyline points="20 6 9 17 4 12"></polyline>
						</svg>
					</div>
					<div class="pos-success-title">Sale Complete!</div>
					<div class="pos-success-amount">${format_currency(amount)}</div>
					<div class="pos-success-id">${escape_html(sale_id)}</div>
				</div>
			`;
			document.body.appendChild(overlay);

			setTimeout(() => {
				overlay.classList.add("pos-success-fade");
				setTimeout(() => overlay.remove(), 300);
			}, 2000);
		}

		// ─── Toast Notification ──────────────────────────────────
		show_toast(message, type = "info") {
			const toast = document.createElement("div");
			toast.className = `pos-toast pos-toast-${type}`;
			toast.textContent = message;
			document.body.appendChild(toast);

			requestAnimationFrame(() => toast.classList.add("pos-toast-show"));
			setTimeout(() => {
				toast.classList.remove("pos-toast-show");
				setTimeout(() => toast.remove(), 300);
			}, 3000);
		}
	}

	// Boot
	document.addEventListener("DOMContentLoaded", () => new POSApp());
})();
