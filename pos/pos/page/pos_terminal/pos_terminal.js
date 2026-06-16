frappe.pages["pos-terminal"].on_page_load = function (wrapper) {
	const page = frappe.ui.make_app_page({
		parent: wrapper,
		title: "POS Terminal",
		single_column: true,
	});

	// Load CSS dynamically
	if (!document.getElementById("pos-terminal-css")) {
		const link = document.createElement("link");
		link.id = "pos-terminal-css";
		link.rel = "stylesheet";
		link.href = "/assets/pos/css/pos-terminal.css";
		document.head.appendChild(link);
	}

	page.main.html('<div id="pos-terminal-app"></div>');
	new POSTerminal(page);
};

class POSTerminal {
	constructor(page) {
		this.page = page;
		this.wrapper = page.main.find("#pos-terminal-app");
		this.cart = [];
		this.warehouse = null;
		this.warehouse_name = null;
		this.items = [];
		this.all_items = [];
		this.categories = [];
		this.active_category = null;
		this.search_query = "";
		this.clock_interval = null;

		this.init();
	}

	async init() {
		this.show_loading();
		await this.load_warehouses();
	}

	show_loading() {
		this.wrapper.html(`
			<div class="pos-terminal-wrapper">
				<div class="pos-loading">
					<div class="pos-spinner"></div>
					<div class="pos-loading-text">Loading POS Terminal...</div>
				</div>
			</div>
		`);
	}

	async load_warehouses() {
		const res = await frappe.call({
			method: "pos.api.pos.get_user_warehouses",
		});

		const data = res.message;
		if (data.warehouses.length === 1) {
			this.warehouse = data.warehouses[0].name;
			this.warehouse_name = data.warehouses[0].warehouse_name || data.warehouses[0].name;
			this.render_pos();
		} else {
			this.render_location_selector(data.warehouses);
		}
	}

	render_location_selector(warehouses) {
		document.body.classList.add("pos-fullscreen");

		const icons = ["🏪", "🏬", "🏢", "🛒", "🏭", "📍", "🎯", "⭐", "🌟", "💫"];

		this.wrapper.html(`
			<div class="pos-terminal-wrapper">
				<div class="pos-location-screen">
					<div class="pos-location-title">Select Your Location</div>
					<div class="pos-location-subtitle">Choose the store you're working at today</div>
					<div class="pos-location-grid">
						${warehouses.map((wh, i) => `
							<div class="pos-location-card" data-warehouse="${this.escape_html(wh.name)}" data-name="${this.escape_html(wh.warehouse_name || wh.name)}">
								<div class="pos-location-card-icon">${icons[i % icons.length]}</div>
								<div class="pos-location-card-name">${this.escape_html(wh.warehouse_name || wh.name)}</div>
								${wh.company ? `<div class="pos-location-card-company">${this.escape_html(wh.company)}</div>` : ""}
							</div>
						`).join("")}
					</div>
				</div>
			</div>
		`);

		this.wrapper.find(".pos-location-card").on("click", (e) => {
			const $card = $(e.currentTarget);
			this.warehouse = $card.data("warehouse");
			this.warehouse_name = $card.data("name");
			this.render_pos();
		});
	}

	async render_pos() {
		document.body.classList.add("pos-fullscreen");

		this.wrapper.html(`
			<div class="pos-terminal-wrapper">
				<!-- Header -->
				<div class="pos-header">
					<div class="pos-header-left">
						<button class="pos-btn-icon pos-exit-btn" title="Exit POS">
							<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
								<line x1="18" y1="6" x2="6" y2="18"></line>
								<line x1="6" y1="6" x2="18" y2="18"></line>
							</svg>
						</button>
						<div class="pos-header-title">POS Terminal</div>
						<div class="pos-header-location">
							<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
								<path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"></path>
								<circle cx="12" cy="10" r="3"></circle>
							</svg>
							${this.escape_html(this.warehouse_name)}
						</div>
					</div>
					<div class="pos-header-right">
						<div class="pos-header-time"></div>
						<button class="pos-btn-icon pos-refresh-btn" title="Refresh items">
							<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
								<polyline points="23 4 23 10 17 10"></polyline>
								<polyline points="1 20 1 14 7 14"></polyline>
								<path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"></path>
							</svg>
						</button>
						<button class="pos-btn-icon pos-change-location-btn" title="Change location">
							<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
								<rect x="3" y="3" width="7" height="7"></rect>
								<rect x="14" y="3" width="7" height="7"></rect>
								<rect x="14" y="14" width="7" height="7"></rect>
								<rect x="3" y="14" width="7" height="7"></rect>
							</svg>
						</button>
					</div>
				</div>

				<!-- Body -->
				<div class="pos-body">
					<!-- Left: Items Panel -->
					<div class="pos-items-panel">
						<div class="pos-search">
							<svg class="pos-search-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
								<circle cx="11" cy="11" r="8"></circle>
								<line x1="21" y1="21" x2="16.65" y2="16.65"></line>
							</svg>
							<input type="text" class="pos-search-input" placeholder="Search items..." autocomplete="off" />
						</div>
						<div class="pos-categories"></div>
						<div class="pos-items-scroll">
							<div class="pos-items-grid">
								<div class="pos-loading">
									<div class="pos-spinner"></div>
								</div>
							</div>
						</div>
					</div>

					<!-- Right: Cart Panel -->
					<div class="pos-cart-panel">
						<div class="pos-cart-header">
							<div class="pos-cart-title">Current Order</div>
							<div class="pos-cart-count">0</div>
						</div>
						<div class="pos-cart-items">
							<div class="pos-cart-empty">
								<div class="pos-cart-empty-icon">🛒</div>
								<div class="pos-cart-empty-text">Tap items to start a sale</div>
							</div>
						</div>
						<div class="pos-cart-footer">
							<div class="pos-cart-summary">
								<span class="pos-cart-summary-label">Items</span>
								<span class="pos-cart-summary-value pos-cart-qty-total">0</span>
							</div>
							<div class="pos-cart-total">
								<span class="pos-cart-total-label">Total</span>
								<span class="pos-cart-total-value">0.00</span>
							</div>
							<button class="pos-submit-btn" disabled>
								Complete Sale
							</button>
							<button class="pos-clear-btn">
								Clear Order
							</button>
						</div>
					</div>
				</div>
			</div>
		`);

		this.start_clock();
		await this.load_items();
		await this.load_categories();
		this.bind_events();
	}

	start_clock() {
		const update_time = () => {
			const now = new Date();
			const time_str = now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
			this.wrapper.find(".pos-header-time").text(time_str);
		};
		update_time();
		this.clock_interval = setInterval(update_time, 30000);
	}

	async load_items(item_group = null) {
		const res = await frappe.call({
			method: "pos.api.pos.get_pos_items",
			args: { warehouse: this.warehouse, item_group: item_group },
		});

		this.items = res.message || [];
		if (!item_group) {
			this.all_items = [...this.items];
		}
		this.render_items();
	}

	async load_categories() {
		const res = await frappe.call({
			method: "pos.api.pos.get_item_groups",
		});

		this.categories = res.message || [];
		this.render_categories();
	}

	render_categories() {
		let html = `<button class="pos-category-btn active" data-group="">All Items</button>`;
		this.categories.forEach((g) => {
			html += `<button class="pos-category-btn" data-group="${this.escape_html(g.name)}">${this.escape_html(g.label)}</button>`;
		});

		this.wrapper.find(".pos-categories").html(html);
	}

	render_items() {
		let items_to_show = this.items;

		// Apply search filter
		if (this.search_query) {
			const query = this.search_query.toLowerCase();
			items_to_show = items_to_show.filter(
				(item) =>
					item.item_name.toLowerCase().includes(query) ||
					item.name.toLowerCase().includes(query)
			);
		}

		if (items_to_show.length === 0) {
			this.wrapper.find(".pos-items-grid").html(`
				<div class="pos-no-items">
					<div class="pos-no-items-icon">📦</div>
					<div>No items found</div>
				</div>
			`);
			return;
		}

		const html = items_to_show
			.map((item) => {
				const stock_class =
					item.stock_qty <= 0
						? "out-of-stock"
						: "";
				const stock_badge_class =
					item.stock_qty <= 3
						? "stock-critical"
						: item.stock_qty <= 10
						? "stock-low"
						: "stock-ok";

				const img_html = item.image
					? `<img class="pos-item-img" src="${item.image}" alt="${this.escape_html(item.item_name)}" loading="lazy" />`
					: `<div class="pos-item-emoji">${this.get_item_emoji(item.item_group)}</div>`;

				return `
					<div class="pos-item-card ${stock_class}" data-item-code="${this.escape_html(item.name)}" data-rate="${item.standard_rate}" data-name="${this.escape_html(item.item_name)}" data-uom="${this.escape_html(item.stock_uom || '')}">
						${img_html}
						<div class="pos-item-name">${this.escape_html(item.item_name)}</div>
						<div class="pos-item-price">${format_currency(item.standard_rate)}</div>
						<div class="pos-item-stock ${stock_badge_class}">${item.stock_qty > 0 ? item.stock_qty + " in stock" : "No stock"}</div>
					</div>
				`;
			})
			.join("");

		this.wrapper.find(".pos-items-grid").html(html);
	}

	get_item_emoji(item_group) {
		const emoji_map = {
			Drinks: "🥤",
			Beverages: "🥤",
			Snacks: "🍿",
			Food: "🍕",
			Water: "💧",
			Alcohol: "🍺",
			Beer: "🍺",
			Wine: "🍷",
			Juice: "🧃",
			Coffee: "☕",
			Ice: "🧊",
			Candy: "🍬",
			Chips: "🍟",
		};
		return emoji_map[item_group] || "📦";
	}

	add_to_cart(item_code, item_name, rate, uom) {
		const existing = this.cart.find((c) => c.item_code === item_code);
		if (existing) {
			existing.qty += 1;
			existing.amount = existing.qty * existing.rate;
		} else {
			this.cart.push({
				item_code,
				item_name,
				qty: 1,
				rate: parseFloat(rate),
				amount: parseFloat(rate),
				uom: uom,
			});
		}
		this.render_cart();
		this.animate_add(item_code);
	}

	animate_add(item_code) {
		const $card = this.wrapper.find(`.pos-item-card[data-item-code="${item_code}"]`);
		$card.addClass("pos-item-tapped");
		setTimeout(() => $card.removeClass("pos-item-tapped"), 200);
	}

	render_cart() {
		const total_qty = this.cart.reduce((sum, item) => sum + item.qty, 0);
		const grand_total = this.cart.reduce((sum, item) => sum + item.amount, 0);

		// Update count badge
		this.wrapper.find(".pos-cart-count").text(total_qty);

		// Update footer
		this.wrapper.find(".pos-cart-qty-total").text(total_qty);
		this.wrapper.find(".pos-cart-total-value").text(format_currency(grand_total));
		this.wrapper.find(".pos-submit-btn").prop("disabled", this.cart.length === 0);

		if (this.cart.length === 0) {
			this.wrapper.find(".pos-cart-items").html(`
				<div class="pos-cart-empty">
					<div class="pos-cart-empty-icon">🛒</div>
					<div class="pos-cart-empty-text">Tap items to start a sale</div>
				</div>
			`);
			return;
		}

		const html = this.cart
			.map(
				(item, idx) => `
				<div class="pos-cart-item" data-idx="${idx}">
					<div class="pos-cart-item-info">
						<div class="pos-cart-item-name">${this.escape_html(item.item_name)}</div>
						<div class="pos-cart-item-price">${format_currency(item.rate)} each</div>
					</div>
					<div class="pos-cart-item-controls">
						<button class="pos-qty-btn pos-qty-minus" data-idx="${idx}">−</button>
						<span class="pos-cart-item-qty">${item.qty}</span>
						<button class="pos-qty-btn pos-qty-plus" data-idx="${idx}">+</button>
					</div>
					<div class="pos-cart-item-amount">${format_currency(item.amount)}</div>
					<button class="pos-cart-item-remove" data-idx="${idx}">
						<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
							<line x1="18" y1="6" x2="6" y2="18"></line>
							<line x1="6" y1="6" x2="18" y2="18"></line>
						</svg>
					</button>
				</div>
			`
			)
			.join("");

		this.wrapper.find(".pos-cart-items").html(html);
	}

	bind_events() {
		const $wrapper = this.wrapper;

		// Item click → add to cart
		$wrapper.on("click", ".pos-item-card:not(.out-of-stock)", (e) => {
			const $card = $(e.currentTarget);
			this.add_to_cart(
				$card.data("item-code"),
				$card.data("name"),
				$card.data("rate"),
				$card.data("uom")
			);
		});

		// Category click
		$wrapper.on("click", ".pos-category-btn", (e) => {
			$wrapper.find(".pos-category-btn").removeClass("active");
			$(e.currentTarget).addClass("active");
			const group = $(e.currentTarget).data("group");
			this.active_category = group || null;
			this.load_items(this.active_category);
		});

		// Search input
		let search_timeout;
		$wrapper.on("input", ".pos-search-input", (e) => {
			clearTimeout(search_timeout);
			search_timeout = setTimeout(() => {
				this.search_query = $(e.target).val().trim();
				this.render_items();
			}, 150);
		});

		// Cart quantity controls
		$wrapper.on("click", ".pos-qty-plus", (e) => {
			e.stopPropagation();
			const idx = $(e.currentTarget).data("idx");
			this.cart[idx].qty += 1;
			this.cart[idx].amount = this.cart[idx].qty * this.cart[idx].rate;
			this.render_cart();
		});

		$wrapper.on("click", ".pos-qty-minus", (e) => {
			e.stopPropagation();
			const idx = $(e.currentTarget).data("idx");
			if (this.cart[idx].qty > 1) {
				this.cart[idx].qty -= 1;
				this.cart[idx].amount = this.cart[idx].qty * this.cart[idx].rate;
			} else {
				this.cart.splice(idx, 1);
			}
			this.render_cart();
		});

		$wrapper.on("click", ".pos-cart-item-remove", (e) => {
			e.stopPropagation();
			const idx = $(e.currentTarget).data("idx");
			this.cart.splice(idx, 1);
			this.render_cart();
		});

		// Submit sale
		$wrapper.find(".pos-submit-btn").on("click", () => this.submit_sale());

		// Clear cart
		$wrapper.find(".pos-clear-btn").on("click", () => {
			if (this.cart.length === 0) return;
			frappe.confirm("Clear all items from the order?", () => {
				this.cart = [];
				this.render_cart();
			});
		});

		// Refresh items
		$wrapper.on("click", ".pos-refresh-btn", () => {
			this.load_items(this.active_category);
			frappe.show_alert({ message: "Items refreshed", indicator: "blue" });
		});

		// Change location
		$wrapper.on("click", ".pos-change-location-btn", () => {
			this.destroy();
			this.init();
		});

		// Exit POS
		$wrapper.on("click", ".pos-exit-btn", () => {
			this.destroy();
			document.body.classList.remove("pos-fullscreen");
			frappe.set_route("/app");
		});
	}

	async submit_sale() {
		if (this.cart.length === 0) return;

		const $btn = this.wrapper.find(".pos-submit-btn");
		$btn.prop("disabled", true).addClass("processing").text("Processing...");

		try {
			const res = await frappe.call({
				method: "pos.api.pos.quick_sale",
				args: {
					warehouse: this.warehouse,
					items: this.cart,
				},
			});

			const data = res.message;
			this.show_success(data.grand_total, data.sale);

			// Reset cart
			this.cart = [];
			this.render_cart();

			// Refresh stock numbers after short delay
			setTimeout(() => this.load_items(this.active_category), 1500);
		} catch (e) {
			frappe.show_alert({
				message: "Failed to record sale. Please try again.",
				indicator: "red",
			});
		} finally {
			$btn.prop("disabled", false).removeClass("processing").text("Complete Sale");
		}
	}

	show_success(amount, sale_id) {
		const overlay = $(`
			<div class="pos-success-overlay">
				<div class="pos-success-check">
					<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">
						<polyline points="20 6 9 17 4 12"></polyline>
					</svg>
				</div>
				<div class="pos-success-text">Sale Recorded!</div>
				<div class="pos-success-amount">${format_currency(amount)}</div>
				<div style="color: rgba(255,255,255,0.7); margin-top: 8px; font-size: 13px;">${sale_id}</div>
			</div>
		`);

		$("body").append(overlay);
		setTimeout(() => {
			overlay.fadeOut(300, () => overlay.remove());
		}, 1800);
	}

	escape_html(str) {
		if (!str) return "";
		const div = document.createElement("div");
		div.textContent = str;
		return div.innerHTML;
	}

	destroy() {
		if (this.clock_interval) {
			clearInterval(this.clock_interval);
			this.clock_interval = null;
		}
		this.wrapper.off();
		this.wrapper.html("");
	}
}
