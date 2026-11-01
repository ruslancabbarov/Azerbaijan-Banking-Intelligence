# Azerbaijan Banking Intelligence

Bank və kredit məlumatlarının təhlili, vizuallaşdırılması və modelləşdirilməsi üçün layihə mühiti.

## Mühitin qurulması

Layihənin Python mühiti `.venv` qovluğundadır. Python 3.12 və `pip` tələb olunur.

Windows PowerShell-də:

```powershell
py -3.12 -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install --upgrade pip
python -m pip install -r requirements.txt
```

VS Code-da layihə qovluğunu açdıqdan sonra Python interpreter olaraq `.venv\Scripts\python.exe` seçin. Tövsiyə olunan Python, Pylance, Jupyter, Rainbow CSV və Excel Viewer extension-ları `.vscode/extensions.json` faylında göstərilib.

## Əhatə olunan alətlər

- Məlumatların emalı: NumPy, pandas, SciPy, PyArrow və DuckDB
- Qrafiklər: Matplotlib, Seaborn, Plotly və missingno
- Statistika və ML: statsmodels, scikit-learn, imbalanced-learn və XGBoost
- Fayllar və verilənlər bazası: openpyxl, XlsxWriter və SQLAlchemy
- Notebook-lar: JupyterLab və IPython kernel

Quraşdırılmış paketlərin siyahısını `requirements.txt`-də saxlayın.
