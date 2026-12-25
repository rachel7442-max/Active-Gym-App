# Makes tests/import_test.xlsx (3 rows) for test-csp-import.js
import zipfile,os
rows=[["Name","Phone","Group"],["Shira Levi","050-1112233","Beginners"],["Tamar Cohen","052-9998877","Advanced"]]
strings=[];idx={}
def si(v):
    if v not in idx: idx[v]=len(strings);strings.append(v)
    return idx[v]
cells="".join(f'<row r="{r}">'+"".join(f'<c r="{chr(65+c)}{r}" t="s"><v>{si(v)}</v></c>' for c,v in enumerate(row))+'</row>' for r,row in enumerate(rows,1))
z=zipfile.ZipFile(os.path.join(os.path.dirname(os.path.abspath(__file__)),'import_test.xlsx'),'w',zipfile.ZIP_DEFLATED)
R='http://schemas.openxmlformats.org/'
z.writestr('[Content_Types].xml',f'<?xml version="1.0"?><Types xmlns="{R}package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/></Types>')
z.writestr('_rels/.rels',f'<?xml version="1.0"?><Relationships xmlns="{R}package/2006/relationships"><Relationship Id="rId1" Type="{R}officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>')
z.writestr('xl/workbook.xml',f'<?xml version="1.0"?><workbook xmlns="{R}spreadsheetml/2006/main" xmlns:r="{R}officeDocument/2006/relationships"><sheets><sheet name="Girls" sheetId="1" r:id="rId1"/></sheets></workbook>')
z.writestr('xl/_rels/workbook.xml.rels',f'<?xml version="1.0"?><Relationships xmlns="{R}package/2006/relationships"><Relationship Id="rId1" Type="{R}officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="{R}officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/></Relationships>')
z.writestr('xl/worksheets/sheet1.xml',f'<?xml version="1.0"?><worksheet xmlns="{R}spreadsheetml/2006/main"><sheetData>{cells}</sheetData></worksheet>')
z.writestr('xl/sharedStrings.xml',f'<?xml version="1.0"?><sst xmlns="{R}spreadsheetml/2006/main">'+"".join(f'<si><t>{s}</t></si>' for s in strings)+'</sst>')
z.close()
