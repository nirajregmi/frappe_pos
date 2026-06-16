# Copyright (c) 2026, Neeraj and contributors
# For license information, please see license.txt

"""
Permission logic for POS app.
Employees can only see sales from their assigned warehouses.
Managers can see sales from warehouses they manage.
Admin/System Manager sees everything.
"""

import frappe


def pos_quick_sale_query(user):
	"""Permission query condition for POS Quick Sale list view."""
	if not user:
		user = frappe.session.user

	if user == "Administrator" or "System Manager" in frappe.get_roles(user):
		return ""

	# Get warehouses assigned to this user
	warehouses = frappe.get_all(
		"POS Location Assignment",
		filters={"user": user, "enabled": 1},
		pluck="warehouse",
	)

	if not warehouses:
		return "1=0"  # No access

	warehouse_list = ", ".join(f"'{w}'" for w in warehouses)
	return f"`tabPOS Quick Sale`.warehouse IN ({warehouse_list})"


def has_pos_quick_sale_permission(doc, ptype, user):
	"""Check if user has permission to access a specific POS Quick Sale."""
	if not user:
		user = frappe.session.user

	if user == "Administrator" or "System Manager" in frappe.get_roles(user):
		return True

	# Check if user is assigned to the warehouse of this sale
	exists = frappe.db.exists(
		"POS Location Assignment",
		{"user": user, "warehouse": doc.warehouse, "enabled": 1},
	)
	return bool(exists)
