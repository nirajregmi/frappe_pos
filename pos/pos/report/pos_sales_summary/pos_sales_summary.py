# Copyright (c) 2026, Neeraj and contributors
# For license information, please see license.txt

import frappe
from frappe.utils import flt


def execute(filters=None):
	columns = get_columns()
	data = get_data(filters)
	return columns, data


def get_columns():
	return [
		{"fieldname": "posting_date", "label": "Date", "fieldtype": "Date", "width": 120},
		{"fieldname": "warehouse", "label": "Location", "fieldtype": "Link", "options": "Warehouse", "width": 180},
		{"fieldname": "item_code", "label": "Item Code", "fieldtype": "Link", "options": "Item", "width": 150},
		{"fieldname": "item_name", "label": "Item Name", "fieldtype": "Data", "width": 180},
		{"fieldname": "qty", "label": "Qty Sold", "fieldtype": "Float", "width": 100},
		{"fieldname": "rate", "label": "Rate", "fieldtype": "Currency", "width": 100},
		{"fieldname": "amount", "label": "Amount", "fieldtype": "Currency", "width": 120},
		{"fieldname": "sold_by_name", "label": "Sold By", "fieldtype": "Data", "width": 150},
	]


def get_data(filters):
	conditions = "s.docstatus = 1"

	if filters.get("from_date"):
		conditions += f" AND s.posting_date >= '{filters['from_date']}'"
	if filters.get("to_date"):
		conditions += f" AND s.posting_date <= '{filters['to_date']}'"
	if filters.get("warehouse"):
		conditions += f" AND s.warehouse = '{filters['warehouse']}'"
	if filters.get("item_group"):
		conditions += f" AND i.item_group = '{filters['item_group']}'"

	data = frappe.db.sql(
		f"""
		SELECT
			s.posting_date,
			s.warehouse,
			si.item_code,
			si.item_name,
			si.qty,
			si.rate,
			si.amount,
			s.sold_by_name
		FROM `tabPOS Quick Sale Item` si
		INNER JOIN `tabPOS Quick Sale` s ON s.name = si.parent
		INNER JOIN `tabItem` i ON i.name = si.item_code
		WHERE {conditions}
		ORDER BY s.posting_date DESC, s.creation DESC
		""",
		as_dict=True,
	)
	return data
