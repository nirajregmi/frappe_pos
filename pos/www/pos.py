# Copyright (c) 2026, Neeraj and contributors
# For license information, please see license.txt

import frappe


def get_context(context):
	"""Controller for the /pos web page."""
	# Require login - redirect to login page for guests
	if frappe.session.user == "Guest":
		frappe.local.flags.redirect_location = "/login?redirect-to=/pos"
		raise frappe.Redirect

	# Get user info
	user = frappe.session.user
	user_full_name = frappe.db.get_value("User", user, "full_name") or user

	# Get user's POS role and warehouses
	assignments = frappe.get_all(
		"POS Location Assignment",
		filters={"user": user, "enabled": 1},
		fields=["warehouse", "pos_role", "company"],
	)

	# Determine POS role
	pos_role = "Employee"
	if user == "Administrator" or "System Manager" in frappe.get_roles(user):
		pos_role = "Admin"
	elif assignments:
		pos_role = assignments[0].get("pos_role", "Employee")

	# Get warehouses
	warehouses = []
	if pos_role == "Admin":
		warehouses = frappe.get_all(
			"Warehouse",
			filters={"is_group": 0, "disabled": 0},
			fields=["name", "warehouse_name", "company"],
			order_by="warehouse_name",
		)
	else:
		for a in assignments:
			wh = frappe.db.get_value(
				"Warehouse",
				a["warehouse"],
				["name", "warehouse_name", "company"],
				as_dict=True,
			)
			if wh:
				warehouses.append(wh)

	context.no_cache = 1
	context.show_sidebar = False
	context.user = user
	context.user_full_name = user_full_name
	context.pos_role = pos_role
	context.warehouses = warehouses
	context.csrf_token = frappe.sessions.get_csrf_token()
	context.cache_bust = frappe.utils.now()
