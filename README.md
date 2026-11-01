# Azerbaijan Banking Intelligence

Problem. Credit analysts must assess default risk, explain the drivers behind a score, and check applications against regulatory requirements, often across disconnected tools and long legal documents. Black-box models are hard to justify in a regulated bank.

Solution. A regulation-aware credit decision-support prototype: an ML model estimates default risk from applicant data, SHAP explains the drivers, a deterministic rules layer checks illustrative policy and regulatory conditions, and a RAG assistant explains the relevant Azerbaijani regulations with article-level citations. The system supports the analyst; it does not make lending decisions.

Limitations. The model is trained on public non-Azerbaijani data and is for educational use; thresholds are illustrative; it is not a legal opinion