import json, sys
# python scripts\analyze_read_ramp.py <summary.json> <RATES> <STEP>
d = json.load(open(sys.argv[1], encoding="utf-8"))
rates = [float(x) for x in sys.argv[2].split(",")]
step = float(sys.argv[3])
m = d["metrics"]
v = lambda k: m.get(k, {}).get("values", m.get(k, {}))
print("bậc  it/s  req/s  p95_ms  tỷ_lệ_lỗi%  req_thực/s")
for i, r in enumerate(rates):
    dur, fl, rq = v(f"http_req_duration{{step:{i}}}"), v(f"http_req_failed{{step:{i}}}"), v(f"http_reqs{{step:{i}}}")
    err = fl.get("rate", fl.get("value", 0)) * 100
    print(f"{i:>3} {r:>6.0f} {4*r:>6.0f} {dur.get('p(95)', float('nan')):>7.0f} {err:>10.2f} {rq.get('count', 0)/step:>10.1f}")
print("dropped_iterations:", v("dropped_iterations").get("count", 0), "| vus_max:", v("vus_max").get("max", v("vus_max").get("value")))
