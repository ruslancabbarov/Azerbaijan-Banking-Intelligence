# Azerbaijan Banking Intelligence

A regulation-aware credit risk decision-support prototype: calibrated PD model, SHAP explanations, a versioned policy-rules engine, and a document-grounded RAG assistant over Central Bank, legal and international risk-standard documents, served through a role-based web app.

> **Educational prototype.** Trained on public US consumer-loan data (Lending Club). It is not a lending decision system, not legal advice, and does not represent any bank's actual policy or Azerbaijani borrowers.

**Live demo:** https://azerbaijan-banking-intelligence-sta.vercel.app/ *(free-tier hosting, first request after idle can take ~30-60 s)*

---

## 1. Summary

| Aspect | Details |
| :--- | :--- |
| **Business problem** | A credit analyst needs three answers per application: how risky is it, why, and what policy or regulatory conditions need attention. These live in separate places and black-box models are hard to justify in a regulated bank. |
| **Approach** | LightGBM PD model with post-hoc Platt recalibration, native TreeSHAP explanations grouped into business themes, a YAML rules engine that can only escalate (never auto-decline), and a RAG assistant that answers only from a curated document corpus (Central Bank of Azerbaijan norms, legal acts from e-qanun.az, international risk standards) and abstains otherwise. |
| **Data** | Lending Club accepted loans: 36-month, individual applications issued 2013–2015 (545,607 loans, 14.06% default). |
| **Out-of-time result** | AUC **0.699**, Gini **0.399**, KS **0.288** (LightGBM); AUC **0.686** for the logistic baseline. Modest by design: no bureau score, no lender-assigned grade or rate. |
| **What I would stress in an interview** | Out-of-time split, leakage control, recalibration after observed default-rate drift, train-serve parity test, strict-grounding RAG, and explicit limitations. |

---

## 2. The problem

**Business side**
Banks decide on credit under three simultaneous constraints: expected loss, regulatory requirements, and the obligation to explain decisions. In practice:
- the model score lives in one system, policy conditions in another, and regulation in PDFs;
- analysts cannot defend a decision from a probability alone;
- "approve/decline" automation is not acceptable when the model's discrimination is moderate;
- regulatory texts are long, change over time (Central Bank credit-risk rules were amended in 2026), and are hard to search under time pressure.

**Technical side**
- **Leakage.** Lending Club exposes 145 columns; many are only known after origination (payments, recoveries, settlement, hardship) or are the lender's own model output (`grade`, `int_rate`).
- **Censoring.** Loans issued after 2015 are mostly unresolved; naive labelling biases the default rate.
- **Drift.** Default rate rises from 13.2% (2013–14) to 14.7–15.1% (2015). A model trained on the early window under-predicts.
- **Missingness has meaning.** `mths_since_last_delinq` missing usually means "never happened", not "unknown".
- **Serving consistency.** Features engineered in a notebook must be reproduced exactly at inference time.
- **Hallucination risk.** A chatbot on regulation must not invent requirements, thresholds or article numbers.

---

## 3. System overview

```mermaid
flowchart LR
    A["Application form<br/>(analyst or customer)"] --> B["Input validation<br/>(Pydantic)"]
    B --> C["build_features<br/>63 model inputs"]
    C --> D["LightGBM<br/>raw PD"]
    D --> E["Platt recalibration<br/>calibrated PD"]
    E --> F["PD zone<br/>Approve / Review / Decline"]
    C --> G["TreeSHAP<br/>themed drivers"]
    B --> H["Rules engine<br/>YAML policy"]
    F --> I["Final zone<br/>(rules can only escalate)"]
    H --> I
    G --> J["Assessment response"]
    I --> J
    J --> K["Audit log"]
    J --> L["UI: analyst view / customer view"]
    M["Regulatory, legal and<br/>international standard documents"] --> N["RAG assistant<br/>strict grounding"]
    N --> L
```

### Decision logic

```mermaid
flowchart TD
    S["Calibrated PD"] --> Z{"PD zone"}
    Z -- "< 0.10" --> AP["Approve (recommendation)"]
    Z -- "0.10 - 0.20" --> RV["Review"]
    Z -- ">= 0.20" --> DC["Decline (recommendation)"]
    R["Rule flags"] --> Q{"Any flag with action REVIEW?"}
    AP --> Q
    Q -- "yes" --> RV2["Raise to Review"]
    Q -- "no" --> KEEP["Keep model zone"]
    DC --> KEEP
```

**Design principles:** ML predicts, deterministic rules check policy, RAG explains. They are never mixed. A final human decision is always required. Missing mandatory data does not crash the system; it returns no PD and routes the case to Review.

---

## 4. Data and target

- **Source:** Lending Club accepted loans 2007–2018Q4 (2,260,668 rows, 145 columns, public Kaggle mirror).
- **Target:** `default = 1` for Charged Off / Default (including "does not meet credit policy: Charged Off"); `0` for Fully Paid. Current, Late, Grace Period are excluded because the outcome is unknown.
- **Scope:** `term = 36 months`, `application_type = Individual`, issue date `2013-01` to `2015-12`. 2012 was dropped because extended bureau fields only become populated from late 2012. 36-month loans issued by 2015 have matured by the end of 2018, which limits censoring. 60-month loans were excluded because most 2014+ loans are unresolved.

**Split (by time, not random):**

| Split | Period | Loans | Default rate |
| :--- | :--- | :--- | :--- |
| **Train** | 2013–2014 | 262,992 | 13.19% |
| **Validation** | 2015 H1 | 120,790 | 15.12% |
| **Out-of-time** | 2015 H2 | 161,825 | 14.67% |

**Feature policy**
- **Whitelist, not blacklist:** only fields available at application time.
- **Excluded:** post-origination fields, lender output (`grade`, `sub_grade`, `int_rate`, `installment`, `funded_amnt*`), joint/secondary-applicant fields, and `zip_code` / `addr_state` (geographic proxies for protected characteristics).
- Boolean "never happened" flags for six `mths_since_*` fields plus employment length, created before any imputation.
- **Derived:** credit history length, loan-to-income, total-debt-to-limit.
- Correlation pruning on train only (e.g. `open_acc`/`num_sats` $r = 0.999$): keeps SHAP attributions interpretable.
- **Final input:** 63 columns (53 numeric, 7 flags, 3 categorical), of which 46 are credit-bureau fields.

---

## 5. Modelling

Preprocessing for the logistic baseline (winsorising at train 1/99 percentiles, median imputation, scaling, one-hot) lives inside a scikit-learn `Pipeline`, so all statistics are fitted on train only. LightGBM receives raw numerics (native NaN handling) and one-hot categoricals; the tree count (714) is chosen by early stopping on validation.

Class weighting and resampling were deliberately not used: they distort probabilities and the goal is a usable PD, not only a ranking.

**Out-of-time comparison:**

| Model | AUC | Gini | KS | PR-AUC | Brier |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Logistic regression** | 0.6861 | 0.3723 | 0.2716 | 0.2677 | 0.1183 |
| **LightGBM** | 0.6993 | 0.3986 | 0.2884 | 0.2776 | 0.1172 |

- **Overfitting check:** LightGBM AUC is 0.753 on train, 0.691 on validation, 0.699 out-of-time. The gap (about 0.05) is moderate; OOT performance still exceeds the baseline. The logistic model shows no gap.
- **Why the ceiling is modest:** no bureau score (FICO is not in the data used) and no lender grade. The two models differ by about 0.013 AUC, so LightGBM is the champion and the logistic model remains as a transparent benchmark.

### Calibration

Default rate rose between train and later windows, so the raw model under-predicts out-of-time:

| Out-of-time | Mean PD | Actual | Brier | AUC |
| :--- | :--- | :--- | :--- | :--- |
| **Raw LightGBM** | 13.43% | 14.67% | 0.1172 | 0.6993 |
| **Platt (fitted on validation)** | 14.59% | 14.67% | 0.1170 | 0.6993 |
| **Isotonic (fitted on validation)** | 14.58% | 14.67% | 0.1171 | 0.6992 |

Platt was chosen: smooth, monotonic (ranking unchanged), easy to document. Decile-level mean absolute calibration error dropped from about 1.28 to 0.45 percentage points. Residual error is slightly conservative in the lowest deciles and slightly optimistic in the middle.

Rank ordering out-of-time (decile 1 → 10): actual default rate **2.9% → 33.1%** (about 11x), with no inversion.

### Decision thresholds (illustrative)

Chosen on validation, confirmed out-of-time. They are demo parameters, not a risk appetite:

| Zone | Share of OOT applications | Default rate | Share of all defaults |
| :--- | :--- | :--- | :--- |
| **Approve (`PD < 10%`)** | 36.5% | 6.0% | 15.0% |
| **Review (`10–20%`)** | 40.0% | 14.9% | 40.7% |
| **Decline (`PD >= 20%`)** | 23.6% | 27.6% | 44.3% |

About 72% of loans in the Decline zone would have been repaid, which is why "Decline" is only a recommendation and the large middle band goes to a human.

---

## 6. Explainability

SHAP values come from LightGBM's native TreeSHAP (`pred_contrib=True`), so the explanation is exactly consistent with the model output. Features are grouped into business themes (debt burden, income, new credit activity, card utilisation, credit history, purpose, housing) before display, because individual features are correlated and SHAP splits credit between them. Contributions are in log-odds; the UI converts them to odds multipliers and qualitative strength (weak / moderate / strong).

![Global SHAP Feature Importance](reports/shap_importance.png)

**Top global drivers (mean |SHAP|, OOT sample):** `acc_open_past_24mths`, `dti`, `loan_to_income`, `annual_inc`, `bc_open_to_buy`, `percent_bc_gt_75`. No single feature dominates, consistent with a moderate AUC.

SHAP describes model behaviour, not causality. Example: `verification_status = Verified` is associated with higher default in this data because the lender verifies riskier applicants more often (selection effect).

---

## 7. Policy rules engine

Rules live in `policy/bank_policy.yaml` (versioned, each with `id`, `condition`, `action`, `reason`, `source grade`, and an illustrative flag). The engine is deterministic and independent of the ML model.

| Rule | Purpose | Source grade |
| :--- | :--- | :--- |
| **R-INC-01** | Income not verified (informational) | A |
| **R-REL-01** | Related-party borrower | A |
| **R-MISS-01** | Mandatory data missing | A |
| **R-DEL-01** | Current delinquency elsewhere | E (illustrative) |
| **R-DTI-01** | DTI above illustrative threshold | E (illustrative) |
| **R-LTI-01** | Loan-to-income above illustrative threshold | E (illustrative) |

**Source grades:** `A` = Central Bank text, `E` = own assumption. Grade A rules reference the 2008 CBAR lending rules (article numbers in the YAML); their current legal status must be verified before any real use.

Rules can only move a case towards Review. Finding from out-of-sample testing (5,000 OOT applications): `R-INC-01` flagged 26.7% of cases whose default rate (11.5%) was below average, so it is informational rather than escalating. `R-DTI-01` flagged 3.5% with 27.7% default, in line with the model.

---

## 8. RAG assistant

The assistant answers questions about credit-risk regulation and risk principles using only a curated corpus of PDFs and text documents. Every document is listed in `docs/manifest.csv` (title, issuer, document number, publication date, effective date, status, source URL, date loaded), so the answer can be traced to a specific document version.

| Corpus group | Content | Language |
| :--- | :--- | :--- |
| **Central Bank of Azerbaijan normative acts & legal acts (via e-qanun.az)** | • Credit Risk Management Rule (`№ 46/4`, 21.09.2023)<br>• Prudential Norms on Credit & Large Credit Risks (`№ 29/1-2`, 22.07.2022)<br>• Asset Classification & Special Reserves Rule (`№ 29/1-1`, 22.07.2022)<br>• Corporate Governance Standards in Banks (`№ 41/1`, 28.08.2023)<br>• Stress Testing Rule & Amendments to `41/1`, `46/4`, `49/1` (`№ 06/05`, 16.02.2026)<br>• Related-Party Transactions Rule (`№ 06/6`, 31.01.2024)<br>• Centralized Credit Registry Reporting Rule (`№ 32/1`, 12.11.2021)<br>• Consumer Credit Standard Information Form (`№ 38/2`, 26.07.2023) | AZ |
| **International risk standards and principles** | • European Banking Authority (EBA): *Guidelines on PD estimation, LGD estimation and the treatment of defaulted exposures* (`EBA/GL/2017/16`, 20.11.2017) | EN |
| **Project policy** | `policy/bank_policy.yaml` (illustrative demo rules, not an official requirement) | AZ |

```mermaid
flowchart LR
    D["PDF / text documents<br/>+ manifest"] --> X["Page-level text extraction<br/>and chunking"]
    Q["Question"] --> RET["Lexical retrieval<br/>over chunks"]
    X --> RET
    RET --> G{"Relevance gate passed?"}
    G -- "no" --> NO["Abstain: no information<br/>in loaded documents"]
    G -- "yes" --> LLM["LLM with retrieved<br/>context only"]
    LLM --> ANS["Answer + source list"]
```

- **Retrieval:** text is extracted per page, chunked, and scored lexically against the question. A relevance gate decides whether anything in the corpus supports it.
- **Strict grounding:** if the gate is not passed, the assistant states that the loaded documents contain no information and does not call the LLM. Otherwise an LLM (NVIDIA NIM API, key via environment variable) is instructed to answer only from the retrieved passages and to say it does not know when they are insufficient. Without an API key the retrieved passage is returned. Sources are attached only to grounded answers, and refusals carry none.
- **Audience:** the same corpus serves both roles. Analysts get technical answers; customers get plain-language answers without internal rule codes.
- **Scope of claims:** the assistant explains what the loaded documents say. It does not give legal advice and does not state whether a rule is currently in force; that is tracked in the manifest.

**Known limitations**
- Retrieval is lexical, so a question in one language will not retrieve passages written in another (for example an Azerbaijani question against an English standard). Multilingual retrieval is on the roadmap.
- Document versions are tracked manually in the manifest. A newer amendment is only reflected after it is added.
- No formal evaluation yet (retrieval recall, citation correctness, abstention rate).
- Distribution of some third-party standards may be restricted by their publisher's terms; where that applies, the repository links to the source instead of storing the document.

---

## 9. Application

- **Backend:** FastAPI. Endpoints: assessment, samples, analyst customer table, RAG chat and sources, authentication.
- **Frontend:** vanilla HTML/JS/CSS, dark fintech theme, AZ/EN switch.
- **Roles:** **Worker** (risk analyst) sees PD, zone, SHAP themes, rule flags, bureau completeness, and the customer table. **Customer** sees a plain-language outcome with reasons.
- **Auth:** email + password (scrypt hashing), JWT, role stored on the account; analyst registration requires an invite code; basic login throttling.
- **Audit:** every assessment records input, output, model version, and policy version.
- **Customer mode:** bureau data cannot be typed by a customer, so a simulated bureau profile is selected (clearly labelled as simulation).

---

## 10. Validation checks performed

| Check | Result |
| :--- | :--- |
| **Time-based split, no random split** | Done |
| **Preprocessing fitted on train only (pipeline)** | Done |
| **Leakage review (post-origination, lender outputs removed)** | Done |
| **Feature stability (PSI, train vs OOT)** | 52 of 53 numeric features `< 0.10`; `mths_since_last_record = 0.304` (age-type feature, investigation pending) |
| **Recalibration, evaluated out-of-time** | Done |
| **Train-serve parity: inference feature builder vs training features** | 0 of 63 columns mismatched on 2,000 OOT rows |
| **Input validation and failure modes** | Unknown categories rejected; missing mandatory data routed to Review |
| **Formal fairness testing** | Not done (proxies removed, no disparity metrics) |
| **RAG evaluation set** | Not done |

---

## 11. Limitations

- **Data:** US consumer lending, not Azerbaijani borrowers. Amounts are in USD; no currency conversion is implied.
- **Selection bias:** only loans the lender approved are present, so approval and default rates describe this population, not a bank's full applicant pool. No reject inference.
- **Discrimination is moderate** (OOT AUC about 0.70) because bureau score and lender grade were deliberately not used.
- **Drift:** default rate rises over time; the model is recalibrated once, not monitored in production.
- **Thresholds and several rules** are illustrative.
- **Regulation:** document statuses change. Central Bank rules were amended in 2026 (Decisions `18/11` and `39/3`). The manifest records the version loaded, not the current legal status; check the official sources before reuse.
- **RAG:** lexical retrieval is language-bound; corpus completeness depends on what has been loaded.
- **Operational:** free-tier hosting sleeps when idle; application logs and uploaded documents are not persistent. Do not enter real personal data.

---

## 12. Regulatory sources to verify

- **CBAR Decision No. 46/4** (21 Sep 2023), Regulation on credit risk management in banks, with later amendments.
- **CBAR Decisions 18/11** (28 Apr 2026) and **39/3** (15 Sep 2026), amendments announced on the CBAR website. Always check the consolidated text on [e-qanun.az](https://e-qanun.az).
- **CBAR Rules on lending by banks** (2008, as amended 2010): used for rule references; current status to be confirmed.

---

## 13. Repository layout

```text
├── Notebooks/        data cleaning, modelling, rules, assessment
├── src/              assess.py (feature builder, PD, SHAP, rules), rag_engine.py, auth.py
├── app/              main.py (FastAPI), static/ (HTML, JS, CSS), samples.json
├── policy/           bank_policy.yaml
├── models/           pd_lgbm_v1.joblib (bundle: model, calibrator, columns, thresholds, library versions)
├── docs/             RAG corpus + manifest.csv
├── reports/          model comparison, PSI, SHAP importance
└── requirements.txt  pinned versions
```

Data is not committed (`Data/` is ignored). The model file stores library versions; load it with the same `scikit-learn` and `LightGBM` versions.

---

## 14. Run locally

```bash
pip install -r requirements.txt
uvicorn app.main:app --reload     # http://127.0.0.1:8000
```

**Environment variables:** `SECRET_KEY`, `DATABASE_URL` (defaults to local SQLite), `WORKER_INVITE_CODE`, `NVIDIA_API_KEY` (optional, enables LLM answers), `CORS_ORIGINS` (if the front end is hosted separately).

**Reproduce the model:** run the notebooks in order (data cleaning, PD model, rules, assessment) with the Lending Club file in `Data/`.

---

## 15. Roadmap

1. **RAG evaluation set** (20–30 Azerbaijani and English questions plus out-of-corpus questions): retrieval recall, citation correctness, abstention.
2. **Multilingual retrieval** (query expansion with a bilingual term list, or multilingual embeddings within the hosting memory limit).
3. **Fairness analysis** and disparity metrics; investigate `mths_since_last_record` drift.
4. **Simplified IFRS 9 ECL layer** (`PD x LGD x EAD`) and scenario stress test.
5. **Model card** and a one-page validation report.
6. **Production-style monitoring** (score PSI, calibration over time).

---

## 16. Disclaimer

Demonstration only. Outputs are model estimates, illustrative rule checks, and summaries of loaded documents; they are not credit decisions, legal opinions, or regulatory compliance statements.