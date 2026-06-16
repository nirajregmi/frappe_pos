# Copyright (c) 2026, Neeraj and contributors
# For license information, please see license.txt

"""
POS API - Whitelisted methods for the iPad POS interface.
These endpoints are designed for speed and simplicity.
"""

import frappe
from frappe.utils import flt, nowtime, today


@frappe.whitelist()
def get_pos_items(warehouse=None, item_group=None):
	"""Get items available for sale with current stock at the given warehouse.

	Args:
		warehouse: Warehouse to check stock for
		item_group: Optional filter by item group (Drinks, Snacks, etc.)

	Returns:
		List of items with stock info
	"""
	filters = {"disabled": 0, "is_stock_item": 1}
	if item_group:
		filters["item_group"] = item_group

	items = frappe.get_all(
		"Item",
		filters=filters,
		fields=["name", "item_name", "item_group", "standard_rate", "image", "stock_uom"],
		order_by="item_group, item_name",
	)

	if warehouse:
		from erpnext.stock.utils import get_stock_balance

		for item in items:
			item["stock_qty"] = get_stock_balance(item["name"], warehouse)
	else:
		for item in items:
			item["stock_qty"] = 0

	return items


@frappe.whitelist()
def get_item_groups():
	"""Get item groups that have stock items."""
	groups = frappe.db.sql(
		"""
		SELECT DISTINCT ig.name, ig.name as label
		FROM `tabItem Group` ig
		INNER JOIN `tabItem` i ON i.item_group = ig.name
		WHERE i.disabled = 0 AND i.is_stock_item = 1
		ORDER BY ig.name
		""",
		as_dict=True,
	)
	return groups


@frappe.whitelist()
def get_user_warehouses(user=None):
	"""Get warehouses assigned to the current user."""
	if not user:
		user = frappe.session.user

	assignments = frappe.get_all(
		"POS Location Assignment",
		filters={"user": user, "enabled": 1},
		fields=["warehouse", "pos_role", "company"],
	)

	# Admin sees all warehouses
	if frappe.session.user == "Administrator" or "System Manager" in frappe.get_roles():
		warehouses = frappe.get_all(
			"Warehouse",
			filters={"is_group": 0, "disabled": 0},
			fields=["name", "warehouse_name", "company"],
		)
		return {"warehouses": warehouses, "role": "Admin"}

	if not assignments:
		frappe.throw("No location assigned. Please contact your administrator.")

	warehouses = []
	for a in assignments:
		wh = frappe.db.get_value(
			"Warehouse", a["warehouse"], ["name", "warehouse_name", "company"], as_dict=True
		)
		if wh:
			warehouses.append(wh)

	return {"warehouses": warehouses, "role": assignments[0].get("pos_role", "Employee")}


@frappe.whitelist()
def quick_sale(warehouse, items, company=None):
	"""Record a quick sale - the main endpoint for the iPad POS.

	Args:
		warehouse: Location warehouse
		items: JSON list of {item_code, qty, rate}
		company: Company (auto-detected from warehouse if not provided)

	Returns:
		dict with sale name and stock entry name
	"""
	import json

	if isinstance(items, str):
		items = json.loads(items)

	if not items:
		frappe.throw("No items to sell")

	if not company:
		company = frappe.db.get_value("Warehouse", warehouse, "company")
		if not company:
			frappe.throw(f"Could not determine company for warehouse {warehouse}")

	sale = frappe.new_doc("POS Quick Sale")
	sale.posting_date = today()
	sale.posting_time = nowtime()
	sale.warehouse = warehouse
	sale.company = company
	sale.sold_by = frappe.session.user

	for item in items:
		sale.append(
			"items",
			{
				"item_code": item.get("item_code"),
				"qty": flt(item.get("qty", 1)),
				"rate": flt(item.get("rate")),
				"uom": item.get("uom") or frappe.db.get_value("Item", item.get("item_code"), "stock_uom"),
			},
		)

	sale.insert()
	sale.submit()

	return {
		"sale": sale.name,
		"stock_entry": sale.stock_entry,
		"grand_total": sale.grand_total,
		"total_qty": sale.total_qty,
	}


@frappe.whitelist()
def get_stock_balance(warehouse, item_code=None):
	"""Get stock balance for a warehouse or specific item.

	Args:
		warehouse: Warehouse name
		item_code: Optional - specific item to check

	Returns:
		Stock balance dict or list
	"""
	from erpnext.stock.utils import get_stock_balance as _get_stock_balance

	if item_code:
		return {"item_code": item_code, "qty": _get_stock_balance(item_code, warehouse)}

	# Get all items with stock at this warehouse
	stock_data = frappe.db.sql(
		"""
		SELECT
			sle.item_code,
			i.item_name,
			i.item_group,
			SUM(sle.actual_qty) as qty
		FROM `tabStock Ledger Entry` sle
		INNER JOIN `tabItem` i ON i.name = sle.item_code
		WHERE sle.warehouse = %s AND sle.is_cancelled = 0
		GROUP BY sle.item_code
		HAVING qty > 0
		ORDER BY i.item_group, i.item_name
		""",
		warehouse,
		as_dict=True,
	)
	return stock_data


@frappe.whitelist()
def get_sales_summary(warehouse=None, from_date=None, to_date=None):
	"""Get sales summary for dashboard.

	Args:
		warehouse: Optional warehouse filter
		from_date: Start date (defaults to today)
		to_date: End date (defaults to today)

	Returns:
		Sales summary with totals and item breakdown
	"""
	if not from_date:
		from_date = today()
	if not to_date:
		to_date = today()

	filters = {
		"posting_date": ["between", [from_date, to_date]],
		"docstatus": 1,
	}
	if warehouse:
		filters["warehouse"] = warehouse

	# Check permission - managers see their locations, admin sees all
	user = frappe.session.user
	if user != "Administrator" and "System Manager" not in frappe.get_roles():
		user_warehouses = frappe.get_all(
			"POS Location Assignment",
			filters={"user": user, "enabled": 1},
			pluck="warehouse",
		)
		if user_warehouses:
			if warehouse and warehouse not in user_warehouses:
				frappe.throw("You don't have access to this location")
			if not warehouse:
				filters["warehouse"] = ["in", user_warehouses]

	sales = frappe.get_all(
		"POS Quick Sale",
		filters=filters,
		fields=["name", "warehouse", "grand_total", "total_qty", "posting_date", "sold_by_name"],
	)

	total_revenue = sum(flt(s.grand_total) for s in sales)
	total_transactions = len(sales)

	# Item-level breakdown
	item_summary = frappe.db.sql(
		"""
		SELECT
			si.item_code,
			si.item_name,
			SUM(si.qty) as total_qty,
			SUM(si.amount) as total_amount
		FROM `tabPOS Quick Sale Item` si
		INNER JOIN `tabPOS Quick Sale` s ON s.name = si.parent
		WHERE s.posting_date BETWEEN %s AND %s
			AND s.docstatus = 1
			{warehouse_filter}
		GROUP BY si.item_code
		ORDER BY total_qty DESC
		""".format(
			warehouse_filter=f"AND s.warehouse = '{warehouse}'" if warehouse else ""
		),
		(from_date, to_date),
		as_dict=True,
	)

	return {
		"total_revenue": total_revenue,
		"total_transactions": total_transactions,
		"sales": sales,
		"item_summary": item_summary,
	}

@frappe.whitelist()
def get_item_group():
	"""Get all item groups for the POS interface."""
	groups = frappe.get_all(
		"Item Group",
		filters={"is_group": 0},
		fields=["name", "name as label"],
		order_by="name",
	)
	return groups

@frappe.whitelist()
def create_item(item_name, item_group, rate, item_code=None, uom="Nos", image=None):
	"""Create a new stock item from the POS interface.

	Only Admin and Manager roles can use this.

	Args:
		item_name: Product name (e.g., Coke, Chips)
		item_group: Category (e.g., Drinks, Snacks)
		rate: Standard selling rate
		item_code: Optional explicit item code
		uom: Unit of measure (default: Nos)
		image: Optional image URL

	Returns:
		dict with item_code and item_name
	"""
	_check_manager_permission()

	# Ensure the item group exists, create if not
	if not frappe.db.exists("Item Group", item_group):
		ig = frappe.new_doc("Item Group")
		ig.item_group_name = item_group
		ig.parent_item_group = "All Item Groups"
		ig.flags.ignore_permissions = True
		ig.insert()

	# Ensure UOM exists
	if not frappe.db.exists("UOM", uom):
		uom_doc = frappe.new_doc("UOM")
		uom_doc.uom_name = uom
		uom_doc.flags.ignore_permissions = True
		uom_doc.insert()

	# Create the item
	item = frappe.new_doc("Item")
	if item_code:
		item.item_code = item_code
	item.item_name = item_name
	item.item_group = item_group
	item.stock_uom = uom
	item.standard_rate = flt(rate)
	item.is_stock_item = 1
	item.include_item_in_manufacturing = 0

	if image:
		item.image = image

	item.flags.ignore_permissions = True
	item.insert()

	return {
		"item_code": item.name,
		"item_name": item.item_name,
		"item_group": item.item_group,
		"rate": item.standard_rate,
	}


@frappe.whitelist()
def receive_stock(warehouse, items, company=None):
	"""Receive stock at a location (Material Receipt).

	Only Admin and Manager roles can use this.

	Args:
		warehouse: Target warehouse
		items: JSON list of {item_code, qty}
		company: Company (auto-detected from warehouse if not provided)

	Returns:
		dict with stock_entry name
	"""
	import json

	_check_manager_permission()

	if isinstance(items, str):
		items = json.loads(items)

	if not items:
		frappe.throw("No items to receive")

	if not company:
		company = frappe.db.get_value("Warehouse", warehouse, "company")
		if not company:
			frappe.throw(f"Could not determine company for warehouse {warehouse}")

	se = frappe.new_doc("Stock Entry")
	se.stock_entry_type = "Material Receipt"
	se.company = company
	se.posting_date = today()
	se.posting_time = nowtime()
	se.set_posting_time = 1

	for item in items:
		item_code = item.get("item_code")
		qty = flt(item.get("qty"))
		if qty <= 0:
			continue

		item_dict = {
			"item_code": item_code,
			"qty": qty,
			"t_warehouse": warehouse,
			"uom": item.get("uom") or frappe.db.get_value("Item", item_code, "stock_uom"),
		}

		price = flt(item.get("price"))
		if price > 0:
			item_dict["basic_rate"] = price
			item_dict["set_basic_rate_manually"] = 1

		se.append("items", item_dict)

	if not se.items:
		frappe.throw("No valid items with positive quantity")

	se.flags.ignore_permissions = True
	se.insert()
	se.submit()

	return {
		"stock_entry": se.name,
		"items_count": len(se.items),
	}


@frappe.whitelist()
def get_all_items():
	"""Get all stock items (for receive stock dropdown).

	Returns:
		List of items with code and name
	"""
	return frappe.get_all(
		"Item",
		filters={"disabled": 0, "is_stock_item": 1},
		fields=["name", "item_name", "item_group", "stock_uom", "standard_rate", "image"],
		order_by="item_name",
	)


def _check_manager_permission():
	"""Verify current user is Admin or Manager."""
	user = frappe.session.user
	if user == "Administrator":
		return

	roles = frappe.get_roles(user)
	if "System Manager" in roles:
		return

	# Check POS Location Assignment for Manager/Admin role
	has_access = frappe.db.exists(
		"POS Location Assignment",
		{"user": user, "pos_role": ["in", ["Manager", "Admin"]], "enabled": 1},
	)
	if not has_access:
		frappe.throw("Only Admin and Manager can perform this action", frappe.PermissionError)
