# Copyright (c) 2026, Neeraj and contributors
# For license information, please see license.txt

"""
Post-install setup for POS app.
Creates custom roles and default settings.
"""

import frappe


def after_install():
	create_custom_roles()
	create_default_settings()


def create_custom_roles():
	"""Create POS-specific roles if they don't exist."""
	roles = [
		{"role_name": "POS Employee", "desk_access": 1},
		{"role_name": "POS Manager", "desk_access": 1},
		{"role_name": "POS Admin", "desk_access": 1},
	]

	for role_data in roles:
		if not frappe.db.exists("Role", role_data["role_name"]):
			role = frappe.new_doc("Role")
			role.role_name = role_data["role_name"]
			role.desk_access = role_data["desk_access"]
			role.flags.ignore_permissions = True
			role.insert()

	frappe.db.commit()


def create_default_settings():
	"""Set default POS Settings."""
	settings = frappe.get_single("POS Settings")
	settings.enable_stock_alerts = 1
	settings.alert_check_frequency = "Daily"
	settings.auto_submit_sales = 1
	settings.flags.ignore_permissions = True
	settings.save()
