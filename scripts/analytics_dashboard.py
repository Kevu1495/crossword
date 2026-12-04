"""Generate a private, local HTML inventory/aggregate report from D1."""
import argparse
import html
import json
import os
from pathlib import Path
import urllib.request

def query(sql):
    account=os.environ["CLOUDFLARE_ACCOUNT_ID"]
    database=os.environ["CLOUDFLARE_DATABASE_ID"]
    token=os.environ["CLOUDFLARE_API_TOKEN"]
    req=urllib.request.Request(
        f"https://api.cloudflare.com/client/v4/accounts/{account}/d1/database/{database}/query",
        data=json.dumps({"sql":sql}).encode(),
        headers={"Authorization":f"Bearer {token}","Content-Type":"application/json"})
    with urllib.request.urlopen(req,timeout=30) as response:
        data=json.load(response)
    if not data.get("success") or not all(r.get("success") for r in data["result"]):
        raise RuntimeError("D1 read failed")
    return data["result"][0]["results"]

def table(rows):
    if not rows: return "<p>No data recorded.</p>"
    keys=list(rows[0])
    return "<table><thead><tr>"+"".join(f"<th>{html.escape(k)}</th>" for k in keys)+"</tr></thead><tbody>"+"".join(
        "<tr>"+"".join(f"<td>{html.escape(str(row.get(k,'')))}</td>" for k in keys)+"</tr>" for row in rows
    )+"</tbody></table>"

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("--output",type=Path,required=True)
    args=parser.parse_args()
    root=Path(__file__).resolve().parents[1]
    output=args.output.resolve()
    if output==root or root in output.parents: raise SystemExit("Choose a private path outside the repository.")
    sql=(root/"scripts/analytics-report.sql").read_text()
    statements=[s.strip() for s in sql.split(";") if s.strip()]
    daily=query(statements[0])
    inventory=query(statements[1])
    totals={}
    for row in daily:
        totals[row["event"]]=totals.get(row["event"],0)+row["count"]
    metrics=[{"metric":k,"total":v} for k,v in sorted(totals.items())]
    page='<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Private crossword analytics</title><style>body{max-width:1050px;margin:40px auto;padding:0 18px;font:16px system-ui;color:#243040}h1{font-size:28px}table{border-collapse:collapse;width:100%;margin:20px 0}th,td{text-align:left;padding:10px;border-bottom:1px solid #ddd}th{background:#eff3f6}section{overflow:auto}small{color:#596575}</style><h1>Crossword analytics · UTC</h1><p>Private aggregate report. Counts are events, not people. Legacy daily buckets are displayed as UTC ranges and counted whole. No exact visitor or device identity.</p><h2>Inventory &amp; demand</h2><section>'+table(inventory)+'</section><h2>All recorded event totals</h2><section>'+table(metrics)+'</section><h2>Daily activity</h2><section>'+table(daily)+'</section></html>'
    # Exclusive creation avoids silently replacing an existing private report.
    fd=os.open(output,os.O_CREAT|os.O_EXCL|os.O_WRONLY,0o600)
    with os.fdopen(fd,"w",encoding="utf-8") as f: f.write(page)
    print("Private report created:",output)

if __name__=="__main__": main()
