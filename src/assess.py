"""assess.py: müraciətin qiymətləndirilməsi (build_features + PD + zona + SHAP izahı + qaydalar)."""
import operator
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
import yaml

ROOT = Path(__file__).resolve().parent.parent
bundle = joblib.load(ROOT / "models" / "pd_lgbm_v1.joblib")
policy = yaml.safe_load((ROOT / "policy" / "bank_policy.yaml").read_text(encoding="utf-8"))

num_cols, flag_cols, cat_cols = bundle["num_cols"], bundle["flag_cols"], bundle["cat_cols"]
names, THEME = bundle["feature_names"], bundle["theme"]
T1, T2 = bundle["t1"], bundle["t2"]
pre, clf = bundle["model"].named_steps["pre"], bundle["model"].named_steps["clf"]
calibrator = bundle["calibrator"]


class MissingInput(ValueError):
    """Məcburi sahə çatışmır."""


ALLOWED = {
    "home_ownership": {"MORTGAGE", "OTHER", "OWN", "RENT"},
    "verification_status": {"Not Verified", "Source Verified", "Verified"},
    "purpose": {"car", "credit_card", "debt_consolidation", "home_improvement", "house",
                "major_purchase", "medical", "moving", "other", "renewable_energy",
                "small_business", "vacation", "wedding"},
}
APP_REQUIRED = ["loan_amnt", "annual_inc", "home_ownership", "verification_status",
                "purpose", "dti", "earliest_cr_line", "application_date"]
FLAG_SRC = {
    "has_last_delinq": "mths_since_last_delinq",
    "has_last_record": "mths_since_last_record",
    "has_last_major_derog": "mths_since_last_major_derog",
    "has_recent_bc_dlq": "mths_since_recent_bc_dlq",
    "has_recent_revol_delinq": "mths_since_recent_revol_delinq",
    "has_recent_inq": "mths_since_recent_inq",
}
BASE = {"loan_amnt", "annual_inc", "emp_length", "dti", "credit_history_months",
        "loan_to_income", "total_debt_to_limit"}
BUREAU = [c for c in num_cols if c not in BASE and not c.startswith("mths_since_")]


def _num(v):
    return np.nan if v is None else float(v)


def _months(d):
    try:
        y, m = d.split("-")
        return int(y) * 12 + int(m)
    except Exception:
        raise ValueError(f"Tarix formatı YYYY-MM olmalıdır, verilən: {d!r}")


def build_features(raw):
    miss = [k for k in APP_REQUIRED if raw.get(k) is None]
    if miss:
        raise MissingInput(f"Məcburi sahə çatışmır: {miss}")
    r = dict(raw)
    if r["home_ownership"] in ("NONE", "ANY"):
        r["home_ownership"] = "OTHER"
    for k, ok in ALLOWED.items():
        if r[k] not in ok:
            raise ValueError(f"{k}: icazəsiz dəyər {r[k]!r}")

    row = {c: _num(r.get(c)) for c in num_cols}
    row["credit_history_months"] = _months(r["application_date"]) - _months(r["earliest_cr_line"])
    row["loan_to_income"] = r["loan_amnt"] / r["annual_inc"] if r["annual_inc"] > 0 else np.nan
    lim = _num(r.get("tot_hi_cred_lim"))
    row["total_debt_to_limit"] = _num(r.get("tot_cur_bal")) / lim if lim > 0 else np.nan

    has = lambda k: int(not np.isnan(_num(r.get(k))))
    for f, src in FLAG_SRC.items():
        row[f] = has(src)
    row["has_emp_length"] = has("emp_length")
    for c in cat_cols:
        row[c] = r[c]
    return pd.DataFrame([row])[num_cols + flag_cols + cat_cols]


# ---------- qayda mühərriki ----------
OPS = {"eq": operator.eq, "ne": operator.ne, "gt": operator.gt,
       "ge": operator.ge, "lt": operator.lt, "le": operator.le}
ORDER = {"Approve": 0, "Review": 1, "Decline": 2}


def _null(v):
    return v is None or (isinstance(v, float) and np.isnan(v))


def _test(cond, a):
    v = a.get(cond["field"])
    if cond["op"] == "is_null":
        return _null(v)
    if _null(v):
        return False
    return OPS[cond["op"]](v, cond["value"])


def run_rules(applicant):
    a = dict(applicant)
    if not _null(a.get("annual_inc")) and not _null(a.get("loan_amnt")) and a["annual_inc"] > 0:
        a["loan_to_income"] = a["loan_amnt"] / a["annual_inc"]
    out = []
    for r in policy["rules"]:
        w = r["when"]
        hit = all(_test(c, a) for c in w["all"]) if "all" in w else any(_test(c, a) for c in w["any"])
        out.append({"rule_id": r["id"], "name": r["name"],
                    "status": "FLAG" if hit else "PASS",
                    "action": r["action"] if hit else None,
                    "reason": r["reason"] if hit else None,
                    "source_grade": r["source"]["grade"],
                    "illustrative": r["illustrative"]})
    return out


def decide(zone, results):
    flags = [r for r in results if r["status"] == "FLAG"]
    escalate = [r for r in flags if r["action"] == "REVIEW"]
    final = zone
    if escalate and ORDER[final] < ORDER["Review"]:
        final = "Review"
    return final, flags


# ---------- PD və izah ----------
def _logit(p):
    p = np.clip(p, 1e-6, 1 - 1e-6)
    return np.log(p / (1 - p)).reshape(-1, 1)


def _guc(v):
    a = abs(v)
    return "güclü" if a >= 0.5 else "orta" if a >= 0.2 else "zəif" if a >= 0.05 else "cüzi"


def _pack(s):
    return {k: {"shap": round(float(v), 2), "odds_x": round(float(np.exp(v)), 2), "guc": _guc(v)}
            for k, v in s.items()}


def assess(raw, top=3):
    warnings = []
    rule_input = dict(raw)
    rule_input.setdefault("related_party", False)
    rules = run_rules(rule_input)

    got = sum(1 for c in BUREAU if not _null(raw.get(c)))
    completeness = round(got / len(BUREAU), 2)

    try:
        X1 = build_features(raw)
    except MissingInput as e:
        final, flags = decide("Review", rules)
        return {"model_version": bundle["version"], "policy_version": policy["policy_version"],
                "pd": None, "zone_model": None, "zone_final": "Review",
                "warnings": [str(e), "PD hesablanmadı: məcburi məlumat çatışmır"],
                "bureau_completeness": completeness,
                "drivers_up": {}, "drivers_down": {},
                "rule_checks": rules, "flags": flags}

    p_raw = float(clf.predict_proba(pre.transform(X1))[0, 1])
    p = float(calibrator.predict_proba(_logit(np.array([p_raw])))[0, 1])
    zone = "Approve" if p < T1 else ("Review" if p < T2 else "Decline")

    c = clf.predict(pre.transform(X1), pred_contrib=True)[0]
    phi, b = c[:-1], c[-1]
    g = pd.Series(phi, index=names).groupby(lambda f: THEME.get(f, "Digər")).sum().sort_values()

    final, flags = decide(zone, rules)
    if completeness < 0.5:
        warnings.append(f"Bürö məlumatı qismən ({completeness:.0%}), PD etibarsız ola bilər")
        if ORDER[final] < ORDER["Review"]:
            final = "Review"

    return {"model_version": bundle["version"], "policy_version": policy["policy_version"],
            "pd": round(p, 4), "pd_raw": round(p_raw, 4),
            "zone_model": zone, "zone_final": final,
            "baza_pd": round(float(1 / (1 + np.exp(-b))), 3),
            "umumi_odds_x": round(float(np.exp(phi.sum())), 2),
            "bureau_completeness": completeness, "warnings": warnings,
            "drivers_up": _pack(g[g > 0].tail(top)[::-1]),
            "drivers_down": _pack(g[g < 0].head(top)),
            "rule_checks": rules, "flags": flags}