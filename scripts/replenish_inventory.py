"""Select bounded replenishment modes using aggregate D1 demand and stock."""
import argparse
import json
from pathlib import Path
import subprocess
import sys
import tempfile
from analytics_dashboard import query

ROOT = Path(__file__).resolve().parents[1]
MODES = [(size, difficulty) for size in (7,11,15) for difficulty in ("easy","medium","hard")]

def select_modes(stock, minimum=10, repeat_threshold=3):
    rows = {(r["size"],r["difficulty"]):r for r in stock}
    candidates=[]
    for size,difficulty in MODES:
        r=rows.get((size,difficulty),{})
        count=int(r.get("published",0))
        repeats=int(r.get("recent_repeats",0))
        if count<minimum or repeats>=repeat_threshold:
            candidates.append((count,-repeats,size,difficulty))
    # Smallest inventory first. Limit to three modes per run.
    return [f"{s}:{d}" for _,_,s,d in sorted(candidates)[:3]]

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("--minimum",type=int,default=10)
    parser.add_argument("--repeat-threshold",type=int,default=3)
    parser.add_argument("--output",type=Path,default=ROOT/"generator/datasets/batch.json")
    args=parser.parse_args()
    if not 1 <= args.minimum <= 100 or not 1 <= args.repeat_threshold <= 100:
        raise SystemExit("Threshold outside safe limits.")
    sql=(ROOT/"scripts/analytics-report.sql").read_text()
    stock=query([s.strip() for s in sql.split(";") if s.strip()][1])
    selected=select_modes(stock,args.minimum,args.repeat_threshold)
    inventory=[json.loads(row["body_json"]) for row in query("SELECT body_json FROM puzzles")]
    print("Aggregate replenishment modes:", ", ".join(selected) or "none")
    with tempfile.TemporaryDirectory() as folder:
        path=Path(folder)/"inventory.json"
        path.write_text(json.dumps(inventory),encoding="utf-8")
        command=[sys.executable,str(ROOT/"generator/batch.py"),"--count","2" if selected else "0","--allow-empty","--output",str(args.output),"--inventory",str(path)]
        for mode in selected: command.extend(["--mode",mode])
        subprocess.run(command,check=True)

if __name__=="__main__": main()
