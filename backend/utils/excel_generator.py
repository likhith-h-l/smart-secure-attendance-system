import io
import os
from datetime import datetime
import openpyxl
from openpyxl.styles import Font, Alignment, PatternFill, Border, Side, Protection
from openpyxl.worksheet.page import PageMargins
from openpyxl.utils import get_column_letter

class ProfessionalExcelGenerator:
    """
    A highly configurable, component-driven Excel generation engine for institutional reports.
    Provides consistent branding, page setup, conditional formatting, and metadata rendering.
    """
    def __init__(self, config):
        self.config = config
        
        # Report identity
        self.report_title = config.get("title", "REPORT")
        self.worksheet_name = config.get("worksheet_name", "Report")[:30] # Excel limit is 31 chars
        self.columns = config.get("columns", [])
        self.data = config.get("data", [])
        self.metadata = config.get("metadata", [])
        
        # Merge default options
        self.options = {
            "show_logo": True,
            "freeze_panes": True,
            "auto_filter": True,
            "alternate_rows": True,
            "landscape": True,
            "protect_sheet": True,
            **(config.get("options") or {})
        }
        
        # Merge default theme
        self.theme = {
            "primary": "6D5EF5",        # ERP Purple
            "secondary": "F9FAFB",      # Light gray for zebra striping
            "border": "CBD5E1",         # Thin border color
            "header_font_color": "FFFFFF",
            **(config.get("theme") or {})
        }
        
        # Merge default document properties
        self.doc_properties = {
            "title": self.report_title,
            "author": "Attend Track ERP",
            "company": "Alva's Institute of Engineering & Technology",
            "subject": f"{self.report_title} Summary",
            "keywords": "Attend Track ERP, College Report",
            **(config.get("document") or {})
        }
        
        # Conditional formatting rules
        self.conditional_rules = config.get("conditional_rules") or []
        
        # Initialize workbook
        self.wb = openpyxl.Workbook()
        self.ws = self.wb.active
        self.ws.title = self.worksheet_name
        self.max_col = max(len(self.columns), 4) # Minimum 4 columns for metadata layout
        self.max_col_letter = get_column_letter(self.max_col)

    def generate(self):
        """Orchestrate sheet building process in logical sequence."""
        self.ws.views.sheetView[0].showGridLines = True
        
        # Build components
        self.build_headers()
        self.build_metadata()
        self.build_table()
        self.apply_conditional_formatting()
        self.apply_print_formatting()
        self.build_footers()
        
        if self.options.get("protect_sheet"):
            self.apply_sheet_protection()
            
        return self.export()

    def build_headers(self):
        """HeaderBuilder: College logo, branding, and divider line."""
        # 1. Logo area: Column A merged A1:A5
        if self.options.get("show_logo"):
            self.ws.merge_cells("A1:A5")
            
            # Setup row heights for header block
            for r in range(1, 6):
                self.ws.row_dimensions[r].height = 19
                
            # Path to logo in backend assets
            logo_path = os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))), 'frontend', 'assets', 'images', 'alvas-logo.png')
            
            # Fallback path if above doesn't exist
            if not os.path.exists(logo_path):
                logo_path = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), '..', 'frontend', 'assets', 'images', 'alvas-logo.png')

            if os.path.exists(logo_path):
                try:
                    from openpyxl.drawing.image import Image
                    img = Image(logo_path)
                    img.height = 78
                    img.width = 78
                    self.ws.add_image(img, 'A1')
                except Exception as e:
                    print(f"[Warning] Failed to insert logo in Excel: {e}")

        # 2. College info block: Column B to last column
        college_header_lines = [
            ("ALVA'S INSTITUTE OF ENGINEERING & TECHNOLOGY", Font(name="Times New Roman", size=14, bold=True, color="AF2636")),
            ("(A Unit of Alva's Education Foundation, Moodbidri)", Font(name="Times New Roman", size=11, bold=True, color="000000")),
            ("Shobhavana Campus, Mijar-574225, Moodbidri, Karnataka", Font(name="Times New Roman", size=10, color="00509E")),
            ("Affiliated to VTU | Approved by AICTE | NAAC A+ | NBA", Font(name="Times New Roman", size=10, color="00509E"))
        ]
        
        for i, (text, font) in enumerate(college_header_lines, 1):
            self.ws.merge_cells(start_row=i, start_column=2, end_row=i, end_column=self.max_col)
            cell = self.ws.cell(row=i, column=2)
            cell.value = text
            cell.font = font
            cell.alignment = Alignment(horizontal="left", vertical="center", indent=1)

        # 3. Horizontal divider line (Row 6)
        self.ws.merge_cells(start_row=6, start_column=1, end_row=6, end_column=self.max_col)
        self.ws.row_dimensions[6].height = 6
        for c in range(1, self.max_col + 1):
            self.ws.cell(row=6, column=c).border = Border(bottom=Side(style='medium', color='000000'))

        # 4. Department & Title (Rows 7 & 8)
        self.ws.merge_cells(start_row=7, start_column=1, end_row=7, end_column=self.max_col)
        self.ws.cell(row=7, column=1, value="DEPARTMENT OF COMPUTER SCIENCE & ENGINEERING (ICB)").font = Font(
            name="Calibri", size=12, bold=True, color="1E293B"
        )
        self.ws.cell(row=7, column=1).alignment = Alignment(horizontal="center", vertical="center")
        self.ws.row_dimensions[7].height = 22
        
        self.ws.merge_cells(start_row=8, start_column=1, end_row=8, end_column=self.max_col)
        self.ws.cell(row=8, column=1, value=self.report_title).font = Font(
            name="Calibri", size=14, bold=True, color="1E1B4B"
        )
        self.ws.cell(row=8, column=1).alignment = Alignment(horizontal="center", vertical="center")
        self.ws.row_dimensions[8].height = 26

    def build_metadata(self):
        """MetadataBuilder: Renders dynamic key-value pairs in a two-column wrapped layout."""
        # Setup metadata grid on rows 9-11
        for r in range(9, 12):
            self.ws.row_dimensions[r].height = 18

        # Dynamic layout arrangement
        left_fields = []
        right_fields = []
        
        # Split items into left and right sides
        for idx, item in enumerate(self.metadata):
            if idx % 2 == 0:
                left_fields.append((item.get("label", ""), item.get("value", "")))
            else:
                right_fields.append((item.get("label", ""), item.get("value", "")))
                
        # Fill left column (starts at Col B)
        for i, (label, val) in enumerate(left_fields):
            row_num = 9 + i
            if row_num > 11:
                break # Cap to row 11 space
            
            c_lbl = self.ws.cell(row=row_num, column=2, value=f"{label} :")
            c_lbl.font = Font(name="Calibri", size=10, bold=True, color="475569")
            c_lbl.alignment = Alignment(horizontal="left", vertical="center")
            
            c_val = self.ws.cell(row=row_num, column=3, value=val)
            c_val.font = Font(name="Calibri", size=10, color="0F172A")
            c_val.alignment = Alignment(horizontal="left", vertical="center")

        # Fill right column (starts at Col E or D depending on max column size)
        col_lbl = min(5, self.max_col - 1) if self.max_col > 4 else 3
        col_val = col_lbl + 1
        
        for i, (label, val) in enumerate(right_fields):
            row_num = 9 + i
            if row_num > 11:
                break
            
            c_lbl = self.ws.cell(row=row_num, column=col_lbl, value=f"{label} :")
            c_lbl.font = Font(name="Calibri", size=10, bold=True, color="475569")
            c_lbl.alignment = Alignment(horizontal="left", vertical="center")
            
            c_val = self.ws.cell(row=row_num, column=col_val, value=val)
            c_val.font = Font(name="Calibri", size=10, color="0F172A")
            c_val.alignment = Alignment(horizontal="left", vertical="center")

        # Set row 12 as empty spacing row
        self.ws.row_dimensions[12].height = 10

    def build_table(self):
        """TableBuilder: Writes headers and rows with borders and alternating fills."""
        thin_border = Border(
            left=Side(style='thin', color=self.theme["border"]),
            right=Side(style='thin', color=self.theme["border"]),
            top=Side(style='thin', color=self.theme["border"]),
            bottom=Side(style='thin', color=self.theme["border"])
        )
        
        header_font = Font(name="Calibri", size=10, bold=True, color=self.theme["header_font_color"])
        header_fill = PatternFill(start_color=self.theme["primary"], end_color=self.theme["primary"], fill_type="solid")
        
        # 1. Write Headers (Row 13)
        self.ws.row_dimensions[13].height = 26
        for col_idx, h in enumerate(self.columns, 1):
            cell = self.ws.cell(row=13, column=col_idx, value=h)
            cell.font = header_font
            cell.fill = header_fill
            cell.alignment = Alignment(horizontal="center", vertical="center")
            cell.border = thin_border
            
        # 2. Write Data Rows (Row 14 onwards)
        row_num = 14
        for row_idx, row_values in enumerate(self.data):
            self.ws.row_dimensions[row_num].height = 22
            is_even = (row_idx % 2 == 0)
            
            # Alternate fill configuration
            row_bg = self.theme["secondary"] if (is_even and self.options.get("alternate_rows")) else "FFFFFF"
            row_fill = PatternFill(start_color=row_bg, end_color=row_bg, fill_type="solid")
            
            for col_idx, val in enumerate(row_values, 1):
                cell = self.ws.cell(row=row_num, column=col_idx, value=val)
                cell.font = Font(name="Calibri", size=10, color="1E293B")
                cell.fill = row_fill
                cell.border = thin_border
                
                # Determine align from header name
                h_name = self.columns[col_idx - 1].lower() if col_idx <= len(self.columns) else ""
                
                # Treat mobile / phone as text to preserve leading zeros
                if "mobile" in h_name or "phone" in h_name:
                    cell.number_format = '@'
                    
                # Alignments and text wrapping
                if "assigned subjects" in h_name:
                    cell.alignment = Alignment(horizontal="left", vertical="center", wrap_text=True)
                    # Dynamic row height based on content length
                    val_str = str(val or "")
                    lines_count = max(1, len(val_str) // 35 + 1)
                    if lines_count > 1:
                        self.ws.row_dimensions[row_num].height = max(self.ws.row_dimensions[row_num].height or 22, lines_count * 15 + 8)
                elif any(x in h_name for x in ["usn", "code", "id", "semester", "type", "credits", "present", "absent", "%", "percentage", "status", "mobile", "phone"]):
                    cell.alignment = Alignment(horizontal="center", vertical="center")
                else:
                    cell.alignment = Alignment(horizontal="left", vertical="center")
                    
            row_num += 1

        # Enable auto filters if option set
        if self.options.get("auto_filter") and len(self.data) > 0:
            self.ws.auto_filter.ref = f"A13:{get_column_letter(len(self.columns))}{row_num - 1}"
            
        # Freeze panes below headers
        if self.options.get("freeze_panes"):
            self.ws.freeze_panes = "A14"

    def apply_conditional_formatting(self):
        """ConditionalFormatter: Highlights columns according to custom business rules."""
        if not self.options.get("conditional_formatting") or len(self.data) == 0:
            return
            
        for rule in self.conditional_rules:
            col_name = rule.get("column")
            rule_type = rule.get("type")
            
            # Find column index
            col_idx = None
            for idx, h in enumerate(self.columns, 1):
                if h.lower() == col_name.lower():
                    col_idx = idx
                    break
                    
            if col_idx is None:
                continue
                
            # Scan values in column
            for r in range(14, 14 + len(self.data)):
                cell = self.ws.cell(row=r, column=col_idx)
                val = cell.value
                
                if rule_type == "percentage":
                    try:
                        # Strip percent symbol if present
                        num_val = float(str(val).replace('%', '').strip())
                        if num_val >= 90.0:
                            cell.font = Font(name="Calibri", size=10, bold=True, color="16A34A") # Green
                        elif num_val >= 75.0:
                            cell.font = Font(name="Calibri", size=10, bold=True, color="EA580C") # Orange
                        else:
                            cell.font = Font(name="Calibri", size=10, bold=True, color="DC2626") # Red
                    except ValueError:
                        pass
                elif rule_type == "status":
                    status_str = str(val).strip().lower()
                    if "on track" in status_str or "present" in status_str:
                        cell.font = Font(name="Calibri", size=10, bold=True, color="16A34A") # Green
                    elif "shortage" in status_str or "absent" in status_str:
                        cell.font = Font(name="Calibri", size=10, bold=True, color="DC2626") # Red

    def apply_print_formatting(self):
        """PrintFormatter: Setup landscape orientation, repeat header, and set print bounds."""
        self.ws.page_setup.paperSize = self.ws.PAPERSIZE_A4
        
        if self.options.get("landscape"):
            self.ws.page_setup.orientation = self.ws.ORIENTATION_LANDSCAPE
        else:
            self.ws.page_setup.orientation = self.ws.ORIENTATION_PORTRAIT
            
        self.ws.page_setup.fitToWidth = 1
        self.ws.page_setup.fitToHeight = 0
        self.ws.page_margins = PageMargins(left=0.25, right=0.25, top=0.5, bottom=0.5, header=0.3, footer=0.3)
        self.ws.page_margins.horizontalCentered = True
        
        # Repeat header rows 1 to 13 on every printed page
        self.ws.print_title_rows = '1:13'

    def build_footers(self):
        """FooterBuilder: Configures institutional footers for printing."""
        self.ws.oddFooter.left.text = "Confidential Document"
        self.ws.oddFooter.center.text = "Smart Secure Attendance Management System - Generated by Attend Track ERP"
        self.ws.oddFooter.right.text = "Page &P of &N"

    def apply_sheet_protection(self):
        """Protects metadata and table header rows, while allowing data cells to be editable."""
        self.ws.protection.sheet = True
        self.ws.protection.enable()
        
        # Keep auto filters and sorting usable
        self.ws.protection.autoFilter = True
        self.ws.protection.sort = True
        
        # Unlock data cells from row 14 onwards so users can adjust details if needed
        for r in range(14, self.ws.max_row + 1):
            for c in range(1, len(self.columns) + 1):
                self.ws.cell(row=r, column=c).protection = Protection(locked=False)

    def export(self):
        """WorkbookExporter: Configures document properties, auto-fits columns, and returns byte buffer."""
        # 1. Set document properties
        self.wb.properties.title = self.doc_properties.get("title")
        self.wb.properties.creator = self.doc_properties.get("author")
        self.wb.properties.subject = self.doc_properties.get("subject")
        self.wb.properties.category = "Report"
        self.wb.properties.keywords = self.doc_properties.get("keywords")
        
        # Set custom company property using custom properties if available, or in keywords
        
        # 2. Auto-fit column widths
        col_count = len(self.columns)
        for col_idx in range(1, col_count + 1):
            col_letter = get_column_letter(col_idx)
            max_len = 0
            # Scan header and data rows to find max text length
            for r in range(13, self.ws.max_row + 1):
                val = self.ws.cell(row=r, column=col_idx).value
                if val is not None:
                    max_len = max(max_len, len(str(val)))
            self.ws.column_dimensions[col_letter].width = max(max_len + 4, 12)
            
        # Ensure logo column is wide enough
        self.ws.column_dimensions['A'].width = max(self.ws.column_dimensions['A'].width, 15)
        
        # 3. Save to byte buffer
        buffer = io.BytesIO()
        self.wb.save(buffer)
        buffer.seek(0)
        return buffer
